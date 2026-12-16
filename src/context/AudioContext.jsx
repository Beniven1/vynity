import React, { createContext, useContext, useState, useRef, useEffect, useCallback } from 'react';
import { INITIAL_TRACKS } from '../data/initialTracks';
import { fetchLyrics, preCacheLyrics } from '../services/lyricsService';
import { fetchDeezer } from '../services/deezerApi';
import { getOfflineAudioBlob } from '../services/downloadService';
import { transcribeLocalAudio } from '../services/mlService.js';
import { resolveYouTubeVideoId, resolveYouTubeDetails } from '../services/searchService';
import { fetchContextTracksForSong, recordSongPlay } from '../services/artistService';
import {
  nudgeSonicDNAVector,
  processBehavioralTelemetry,
  recordTasteSignal,
  fetchDnaStationTracks,
  getInstantDnaSeedTrack,
  getNextAdaptiveDnaTrack,
} from '../services/curatorEngine';
import { emitAudioProgress, subscribeAudioProgress, getAudioProgress } from './audioBus';

export { subscribeAudioProgress, getAudioProgress };

const AudioContext = createContext(null);

export const AudioProvider = ({ children }) => {
  const [tracks] = useState(INITIAL_TRACKS);
  const [currentTrack, setCurrentTrack] = useState(() => {
    try {
      const saved = localStorage.getItem('vynity_last_track');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(() => {
    try {
      const saved = localStorage.getItem('vynity_last_track');
      const parsed = saved ? JSON.parse(saved) : null;
      return parsed?.duration || 0;
    } catch {
      return 0;
    }
  });
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [prevVolume, setPrevVolume] = useState(0.8);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState('off'); // 'off' | 'all' | 'one'
  const [playbackContext, setPlaybackContext] = useState(() => {
    try {
      const saved = localStorage.getItem('vynity_last_context');
      return saved ? JSON.parse(saved) : { name: 'Vynity Tracks', tracks: INITIAL_TRACKS };
    } catch {
      return { name: 'Vynity Tracks', tracks: INITIAL_TRACKS };
    }
  });
  const [queue, setQueue] = useState(() => {
    try {
      const saved = localStorage.getItem('vynity_last_queue');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [queueHistory, setQueueHistory] = useState(() => {
    try {
      const saved = localStorage.getItem('vynity_queue_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isStationMode, setIsStationMode] = useState(false);
  const [isDJMode, setIsDJMode] = useState(false);
  const consecutiveSkipsRef = useRef(0);

  // Deduplicate and record to queue history (Recently Played) - ensures zero duplicate songs
  const recordHistory = useCallback((track) => {
    if (!track) return;
    recordSongPlay(track);
    try {
      const isJam = typeof localStorage !== 'undefined' && (!!localStorage.getItem('vynity_active_jam_id') || localStorage.getItem('vynity_active_jam_is_host') === 'true');
      if (isJam) return; // 100% ignore Jams

      // Casual listening isolation: only train Sonic DNA if in DJ or Station mode
      if (isDJMode || isStationMode || playbackContext?.name?.includes('DJ') || playbackContext?.name?.includes('Station') || playbackContext?.name?.includes('Radio')) {
        recordTasteSignal(track, 'play', { isDJ: isDJMode || playbackContext?.name?.includes('DJ') });
      }
    } catch {}

    // Track play on Vynity server (respecting Privacy & Private Session)
    try {
      const isPrivateSession = typeof localStorage !== 'undefined' && localStorage.getItem('vynity_private_session') === 'true';
      if (isPrivateSession) return;

      const personalizeHistory = typeof localStorage !== 'undefined' && localStorage.getItem('vynity_personalize_history') === 'true';
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;

      fetch('/api/platform/play', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          cover: track.cover,
          duration: track.duration || 0,
          personalizeHistory,
        }),
      })
        .then(() => {
          window.dispatchEvent(new Event('vynity_platform_play_event'));
        })
        .catch(() => {});
    } catch {}

    setQueueHistory((prev) => {
      const filtered = prev.filter(
        (t) =>
          t.id !== track.id &&
          !(
            t.title?.trim().toLowerCase() === track.title?.trim().toLowerCase() &&
            t.artist?.trim().toLowerCase() === track.artist?.trim().toLowerCase()
          )
      );
      return [track, ...filtered].slice(0, 50);
    });
  }, []);
  const [currentLyrics, setCurrentLyrics] = useState({
    isSynced: false,
    syncedLines: [],
    plainLyrics: null,
    isLoading: false,
  });

  // Playback engines: HTML5 Audio for local files & Hidden YouTube Player for full-length streams
  const audioRef = useRef(new Audio());
  const ytPlayerRef = useRef(null);
  const isYtReadyRef = useRef(false);
  const pendingYtActionRef = useRef(null);
  const playSeqRef = useRef(0);
  const activeEngineRef = useRef('audio'); // 'audio' | 'youtube'
  const ytProgressIntervalRef = useRef(null);
  const isSeekingRef = useRef(false);
  const isAdvancingRef = useRef(false);
  const pendingSeekTimeRef = useRef(0);
  const currentTrackRef = useRef(currentTrack);
  const durationRef = useRef(duration);
  const repeatModeRef = useRef(repeatMode);
  const togglePlayRef = useRef(null);
  const nextTrackRef = useRef(null);
  const prewarmNextTrackRef = useRef(null);
  const prevTrackRef = useRef(null);
  const seekAudioRef = useRef(null);

  // Behavioral Neuro-Acoustic Telemetry Ref
  const currentTelemetryRef = useRef({
    viewedLyrics: false,
    scrubbedBackwards: false,
    startTime: Date.now(),
  });

  // Track lyrics opening telemetry in real-time
  useEffect(() => {
    const handleLyricsOpened = () => {
      currentTelemetryRef.current.viewedLyrics = true;
      if (currentTrackRef.current && (isStationMode || playbackContext?.name?.includes('Station') || playbackContext?.name?.includes('Radio'))) {
        try {
          recordTasteSignal(currentTrackRef.current, 'lyrics_inspected');
        } catch {}
      }
    };
    window.addEventListener('vynity_lyrics_opened', handleLyricsOpened);
    return () => {
      window.removeEventListener('vynity_lyrics_opened', handleLyricsOpened);
    };
  }, []);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  useEffect(() => {
    repeatModeRef.current = repeatMode;
    if (audioRef.current) {
      audioRef.current.loop = (repeatMode === 'one');
    }
  }, [repeatMode]);

  // Persist playback state across page reloads
  useEffect(() => {
    if (currentTrack) {
      try {
        localStorage.setItem('vynity_last_track', JSON.stringify(currentTrack));
      } catch {}
    }
  }, [currentTrack]);

  useEffect(() => {
    try {
      localStorage.setItem('vynity_last_queue', JSON.stringify(queue));
    } catch {}
  }, [queue]);

  useEffect(() => {
    try {
      localStorage.setItem('vynity_last_context', JSON.stringify(playbackContext));
    } catch {}
  }, [playbackContext]);

  useEffect(() => {
    try {
      localStorage.setItem('vynity_queue_history', JSON.stringify(queueHistory));
    } catch {}
  }, [queueHistory]);

  // Restore audio position from previous session on cold start
  useEffect(() => {
    const saved = currentTrack;
    if (saved) {
      try {
        const savedTime = parseFloat(localStorage.getItem('vynity_last_time') || '0');
        if (savedTime > 0) {
          emitAudioProgress(savedTime, saved.duration || 0, false);
        }
      } catch {}
    }
  }, []);

  // Initialize Hidden YouTube Player Engine (off-screen container, no 30s preview limit)
  useEffect(() => {
    // 1. Ensure DOM container exists with active dimensions so browser allows media playback
    let container = document.getElementById('vynity-yt-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'vynity-yt-container';
      container.style.position = 'fixed';
      container.style.bottom = '0px';
      container.style.right = '0px';
      container.style.width = '240px';
      container.style.height = '80px';
      container.style.opacity = '0';
      container.style.zIndex = '-1';
      container.style.pointerEvents = 'none';
      document.body.appendChild(container);
    }

    let ytDiv = document.getElementById('vynity-yt-player');
    if (!ytDiv) {
      ytDiv = document.createElement('div');
      ytDiv.id = 'vynity-yt-player';
      container.appendChild(ytDiv);
    }

    // 2. YouTube state change handler
    const handleYTStateChange = (event) => {
      const state = event.data;
      if (window.YT) {
        if (state === window.YT.PlayerState.PLAYING) {
          setIsPlaying(true);
          setIsLoading(false);
          startYTProgressTracking();
        } else if (state === window.YT.PlayerState.PAUSED) {
          setIsPlaying(false);
          stopYTProgressTracking();
        } else if (state === window.YT.PlayerState.BUFFERING) {
          setIsLoading(true);
        } else if (state === window.YT.PlayerState.ENDED) {
          stopYTProgressTracking();
          if (isAdvancingRef.current) return;
          isAdvancingRef.current = true;
          if (repeatModeRef.current === 'one') {
            ytPlayerRef.current?.seekTo?.(0, true);
            ytPlayerRef.current?.playVideo?.();
            isAdvancingRef.current = false;
          } else {
            nextTrackRef.current?.(true);
          }
        }
      }
    };

    const handleYTError = (e) => {
      console.warn('[YouTubeEngine] Playback error code:', e.data);
      const cur = currentTrackRef.current;

      // Resilient Auto-Fallback: If code 101/150 (embed restricted) or code 2, 5, 100, try next candidate
      if (cur && cur._allIds && cur._allIds.length > 0) {
        const nextId = cur._allIds.shift();
        if (nextId && nextId !== cur.videoId) {
          console.log('[YouTubeEngine] Switching to alternate candidate videoId:', nextId);
          cur.videoId = nextId;
          const yt = ytPlayerRef.current;
          if (yt && typeof yt.loadVideoById === 'function') {
            try {
              yt.loadVideoById({
                videoId: nextId,
                startSeconds: 0,
              });
              yt.unMute();
              yt.setVolume(isMuted ? 0 : volume * 100);
              return;
            } catch (err) {}
          }
        }
      }

      // If all YouTube options are exhausted, stop cleanly (never play 30s preview snippet)
      setIsLoading(false);
      setIsPlaying(false);
    };

    // 3. Initialize YouTube IFrame Player
    const setupYTPlayer = () => {
      if (window.YT && window.YT.Player && !ytPlayerRef.current) {
        try {
          ytPlayerRef.current = new window.YT.Player('vynity-yt-player', {
            height: '80',
            width: '240',
            host: 'https://www.youtube.com',
            playerVars: {
              autoplay: 1,
              controls: 0,
              disablekb: 1,
              enablejsapi: 1,
              fs: 0,
              playsinline: 1,
              rel: 0,
              origin: typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173',
            },
            events: {
              onReady: (e) => {
                isYtReadyRef.current = true;
                ytPlayerRef.current = e.target;
                e.target.setVolume(volume * 100);
                if (isMuted) e.target.mute();
                else e.target.unMute();
                if (pendingYtActionRef.current) {
                  const act = pendingYtActionRef.current;
                  pendingYtActionRef.current = null;
                  try {
                    act(e.target);
                  } catch (err) {
                    console.warn('[YouTubeEngine] Pending action failed:', err);
                  }
                }
              },
              onStateChange: handleYTStateChange,
              onError: handleYTError,
            },
          });
        } catch (err) {
          console.warn('[YouTubeEngine] Initialization failed:', err);
        }
      }
    };

    if (!window.YT) {
      window.onYouTubeIframeAPIReady = setupYTPlayer;
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      const firstScriptTag = document.getElementsByTagName('script')[0];
      firstScriptTag?.parentNode?.insertBefore(tag, firstScriptTag);
    } else {
      setupYTPlayer();
    }

    return () => {
      stopYTProgressTracking();
    };
  }, []);

  // Poll YouTube playback time without React re-renders
  const startYTProgressTracking = () => {
    stopYTProgressTracking();
    ytProgressIntervalRef.current = setInterval(() => {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function') {
        const cur = ytPlayerRef.current.getCurrentTime() || 0;
        const dur = ytPlayerRef.current.getDuration() || currentTrackRef.current?.duration || 0;

        const roundedDur = Math.round(dur);
        if (roundedDur > 0 && Math.abs(roundedDur - (durationRef.current || 0)) > 1) {
          durationRef.current = roundedDur;
          setDuration(roundedDur);
        }

        // Auto-advance safeguard when reaching end of track
        if (dur > 5 && cur >= dur - 0.5 && !isSeekingRef.current && !isAdvancingRef.current) {
          isAdvancingRef.current = true;
          stopYTProgressTracking();
          if (repeatModeRef.current === 'one') {
            ytPlayerRef.current?.seekTo?.(0, true);
            ytPlayerRef.current?.playVideo?.();
            isAdvancingRef.current = false;
          } else {
            nextTrackRef.current?.(true);
          }
          return;
        }

        if (!isSeekingRef.current) {
          emitAudioProgress(cur, dur, false);
        }
      }
    }, 100);
  };

  const stopYTProgressTracking = () => {
    if (ytProgressIntervalRef.current) {
      clearInterval(ytProgressIntervalRef.current);
      ytProgressIntervalRef.current = null;
    }
  };

  // Background fetch lyrics whenever currentTrack changes
  useEffect(() => {
    if (!currentTrack) {
      setCurrentLyrics({ isSynced: false, syncedLines: [], plainLyrics: null, isLoading: false });
      return;
    }

    // Instant custom lyrics for artist uploads
    if (currentTrack.lyrics) {
      if (/\[\d{1,2}:\d{2}/.test(currentTrack.lyrics)) {
        const parsed = parseLrcLyrics(currentTrack.lyrics, currentTrack.duration || 180);
        setCurrentLyrics({
          isSynced: parsed.isSynced,
          syncedLines: parsed.syncedLines,
          plainLyrics: parsed.plainLyrics,
          isLoading: false,
        });
        return;
      } else {
        setCurrentLyrics({
          isSynced: false,
          syncedLines: [],
          plainLyrics: currentTrack.lyrics,
          isLoading: false,
        });
        return;
      }
    }

    let isCancelled = false;
    setCurrentLyrics((prev) => ({ ...prev, isLoading: true }));

    // 0. If user uploaded a local file (e.g. MP3), run local Machine Learning Whisper transcription!
    if (currentTrack.file) {
      transcribeLocalAudio(currentTrack.file)
        .then((lyrics) => {
          if (!isCancelled) {
            if (lyrics && lyrics.isSynced) {
              setCurrentLyrics({ ...lyrics, isLoading: false });
            } else {
              setCurrentLyrics({ isSynced: false, syncedLines: [], plainLyrics: null, isLoading: false });
            }
          }
        })
        .catch((err) => {
          console.warn('[AudioContext] ML Transcribe error:', err);
          if (!isCancelled) {
            setCurrentLyrics({ isSynced: false, syncedLines: [], plainLyrics: null, isLoading: false });
          }
        });
      return () => {
        isCancelled = true;
      };
    }

    fetchLyrics(
      currentTrack.artist,
      currentTrack.title,
      currentTrack.duration,
      currentTrack.videoId,
      (upgradedLyrics) => {
        // Seamless background hot-swap when vocal stem alignment completes
        if (!isCancelled && upgradedLyrics && upgradedLyrics.isWordSynced) {
          setCurrentLyrics({
            ...upgradedLyrics,
            isLoading: false,
          });
        }
      }
    )
      .then((lyrics) => {
        if (isCancelled) return;

        if (lyrics && (lyrics.isSynced || lyrics.plainLyrics)) {
          setCurrentLyrics({
            ...lyrics,
            isLoading: false,
          });
          return;
        }

        // Demo fallback for initial tracks
        if (currentTrack.lyricsPreview && Array.isArray(currentTrack.lyricsPreview)) {
          const dur = currentTrack.duration || 40;
          const step = dur / currentTrack.lyricsPreview.length;
          setCurrentLyrics({
            isSynced: true,
            syncedLines: currentTrack.lyricsPreview.map((line, idx) => ({
              time: Math.round(idx * step * 10) / 10,
              text: line,
            })),
            plainLyrics: currentTrack.lyricsPreview.join('\n'),
            isLoading: false,
          });
          return;
        }

        setCurrentLyrics({
          isSynced: false,
          syncedLines: [],
          plainLyrics: null,
          isLoading: false,
        });
      })
      .catch((err) => {
        console.warn('[AudioContext] Lyrics prefetch error:', err);
        if (!isCancelled) {
          setCurrentLyrics({
            isSynced: false,
            syncedLines: [],
            plainLyrics: null,
            isLoading: false,
          });
        }
      });

    // Background pre-cache next upcoming tracks in queue or context for 0ms instant lyrics loading
    // Seamless Audio & Lyric Pre-Caching for upcoming songs in queue & context
    const upcoming = [];
    if (queue && queue.length > 0) {
      upcoming.push(...queue.slice(0, 4));
    }
    if (playbackContext?.tracks) {
      const idx = playbackContext.tracks.findIndex((t) => t.id === currentTrack.id);
      if (idx !== -1) {
        upcoming.push(...playbackContext.tracks.slice(idx + 1, idx + 5));
      }
    }

    upcoming.forEach((t) => {
      if (!t?.artist || !t?.title) return;

      // 1. Pre-cache lyrics for instant display on skip
      preCacheLyrics(t.artist, t.title, t.duration);

      // 2. Pre-resolve video ID and pre-warm audio stream for zero-latency seamless skipping
      if (!t.videoId && !t.isLocalFile && !t.url?.startsWith('blob:')) {
        resolveYouTubeVideoId(t.artist, t.title, t.duration)
          .then((vid) => {
            if (vid) {
              t.videoId = vid;
              if (typeof window !== 'undefined') {
                const streamUrl = `/api/stream-audio?videoId=${vid}`;
                // Pre-buffer first audio chunk so skip is instant
                fetch(streamUrl, {
                  headers: { Range: 'bytes=0-131072' },
                  priority: 'low',
                }).catch(() => {});
              }
            }
          })
          .catch(() => {});
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [currentTrack]);

  // Volume sync for both engines
  useEffect(() => {
    const audio = audioRef.current;
    audio.volume = isMuted ? 0 : volume;

    if (ytPlayerRef.current && typeof ytPlayerRef.current.setVolume === 'function') {
      ytPlayerRef.current.setVolume(isMuted ? 0 : volume * 100);
      if (isMuted) {
        ytPlayerRef.current.mute?.();
      } else {
        ytPlayerRef.current.unMute?.();
      }
    }
  }, [volume, isMuted]);

  // Direct seek method without triggering global React re-renders
  const seekAudio = useCallback((time, fromJam = false) => {
    const dur = duration || currentTrackRef.current?.duration || 0;
    const clamped = Math.max(0, Math.min(time, dur));
    isSeekingRef.current = false;

    // Detect backwards seeking (the #1 dopamine indicator in audio cognition)
    const curTime = getAudioProgress().currentTime || audioRef.current?.currentTime || 0;
    if (clamped < curTime - 3.0) {
      currentTelemetryRef.current.scrubbedBackwards = true;
      if (currentTrackRef.current && (isStationMode || playbackContext?.name?.includes('Station') || playbackContext?.name?.includes('Radio'))) {
        try {
          recordTasteSignal(currentTrackRef.current, 'scrub_back');
        } catch {}
      }
    }

    if (activeEngineRef.current === 'youtube' && ytPlayerRef.current) {
      ytPlayerRef.current.seekTo?.(clamped, true);
    } else {
      audioRef.current.currentTime = clamped;
    }

    emitAudioProgress(clamped, dur, false);

    const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
    if (jamId && !fromJam) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: { action: 'seek', payload: { currentTime: clamped } },
        })
      );
    }
  }, [duration]);

  useEffect(() => {
    seekAudioRef.current = seekAudio;
  }, [seekAudio]);

  // Relative seek (e.g. forward/backward 5s)
  const seekRelative = useCallback((deltaSeconds) => {
    let current = 0;
    if (activeEngineRef.current === 'youtube' && ytPlayerRef.current) {
      current = ytPlayerRef.current.getCurrentTime?.() || 0;
    } else if (audioRef.current) {
      current = audioRef.current.currentTime || 0;
    }
    const dur = duration || currentTrackRef.current?.duration || 0;
    const target = Math.max(0, Math.min(current + deltaSeconds, dur));
    seekAudio(target);
  }, [duration, seekAudio]);

  const setScrubbing = useCallback((seeking, previewTime) => {
    isSeekingRef.current = seeking;
    const dur = duration || currentTrackRef.current?.duration || 0;
    emitAudioProgress(previewTime, dur, seeking);
  }, [duration]);

  // HTML5 Audio event listeners for local files & high-performance streaming
  useEffect(() => {
    const audio = audioRef.current;
    audio.preload = 'auto';
    audio.playsInline = true;
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.setAttribute('x5-playsinline', 'true');

    const applyPendingSeek = () => {
      if (pendingSeekTimeRef.current > 0) {
        try {
          const seekTo = pendingSeekTimeRef.current;
          pendingSeekTimeRef.current = 0;
          if (seekTo < (audio.duration || 9999)) {
            audio.currentTime = seekTo;
          }
        } catch {}
      }
    };

    const handleLoadedMetadata = () => {
      if (activeEngineRef.current === 'audio') {
        const dur = audio.duration || currentTrackRef.current?.duration || 0;
        setDuration(dur);
        setIsLoading(false);
        applyPendingSeek();
        emitAudioProgress(audio.currentTime, dur, false);
      }
    };

    const handleCanPlay = () => {
      if (activeEngineRef.current === 'audio') {
        setIsLoading(false);
        applyPendingSeek();
      }
    };

    const handlePlaying = () => {
      if (activeEngineRef.current === 'audio') {
        setIsLoading(false);
        setIsPlaying(true);
      }
    };

    const handlePause = () => {
      if (activeEngineRef.current === 'audio' && !audio.seeking) {
        setIsPlaying(false);
      }
    };

    let lastSavedTime = 0;
    const handleTimeUpdate = () => {
      if (activeEngineRef.current === 'audio' && !isSeekingRef.current) {
        const dur = audio.duration || currentTrackRef.current?.duration || 0;
        emitAudioProgress(audio.currentTime, dur, false);
        if (Math.abs(audio.currentTime - lastSavedTime) > 1.5) {
          lastSavedTime = audio.currentTime;
          try {
            localStorage.setItem('vynity_last_time', String(audio.currentTime));
          } catch {}
        }

        // Proactive background pre-warming: 25s before track ends, resolve next track's videoId & audio stream
        // so when the song ends on mobile, the next song starts instantly with 0ms delay, avoiding Android background audio sleep!
        if (dur > 20 && audio.currentTime >= dur - 25) {
          prewarmNextTrackRef.current?.();
        }

        // Crossfade advance as track approaches end (disabled if user is repeating this song)
        const isCrossfade = typeof localStorage !== 'undefined' && localStorage.getItem('vynity_crossfade_enabled') === 'true';
        const crossSecs = Number((typeof localStorage !== 'undefined' && localStorage.getItem('vynity_crossfade_secs')) || '3');
        if (
          repeatModeRef.current !== 'one' &&
          isCrossfade &&
          crossSecs > 0 &&
          dur > 15 &&
          audio.currentTime >= dur - crossSecs &&
          !isAdvancingRef.current
        ) {
          isAdvancingRef.current = true;
          fadeVolume(audio.volume, 0, crossSecs * 600).then(() => {
            nextTrackRef.current?.(true);
          });
        }
      }
    };

    const handleWaiting = () => {
      if (activeEngineRef.current === 'audio') setIsLoading(true);
    };

    const handleEnded = () => {
      if (activeEngineRef.current === 'audio') {
        if (repeatModeRef.current === 'one') {
          isAdvancingRef.current = false;
          audio.currentTime = 0;
          audio.play().catch(console.error);
        } else {
          nextTrackRef.current?.(true);
        }
      }
    };

    const handleAudioError = () => {
      if (activeEngineRef.current === 'audio') {
        const cur = currentTrackRef.current;
        console.warn('[AudioContext] HTML5 audio stream error, falling back:', audio.error?.message || 'Media error');

        // Resilient candidate rotation: If this stream failed, try next candidate video ID from _allIds in <audio>
        if (cur && Array.isArray(cur._allIds) && cur._allIds.length > 0) {
          const nextId = cur._allIds.shift();
          if (nextId && nextId !== cur.videoId) {
            console.log('[AudioContext] Retrying with candidate videoId in <audio>:', nextId);
            cur.videoId = nextId;
            const audio = audioRef.current;
            const sp = new URLSearchParams();
            sp.set('videoId', nextId);
            if (cur.artist) sp.set('artist', cur.artist);
            if (cur.title) sp.set('title', cur.title);
            audio.src = `/api/stream-audio?${sp.toString()}`;
            audio.play().catch((err) => {
              console.warn('[AudioContext] Candidate retry play failed:', err);
            });
            return;
          }
        }

        if (cur?.videoId) {
          activeEngineRef.current = 'youtube';
          const yt = ytPlayerRef.current;
          if (yt && typeof yt.loadVideoById === 'function') {
            try {
              yt.loadVideoById(cur.videoId);
              setIsPlaying(true);
              setIsLoading(false);
              startYTProgressTracking();
            } catch (err) {
              setIsLoading(false);
            }
          } else {
            pendingYtActionRef.current = (player) => {
              player.loadVideoById(cur.videoId);
              setIsPlaying(true);
              setIsLoading(false);
              startYTProgressTracking();
            };
          }
        } else if (cur) {
          activeEngineRef.current = 'youtube';
          const yt = ytPlayerRef.current;
          const searchParam = `${cur.artist} - ${cur.title} official audio`;
          if (yt && typeof yt.loadPlaylist === 'function') {
            try {
              yt.loadPlaylist({ listType: 'search', list: searchParam });
              setIsPlaying(true);
              setIsLoading(false);
              startYTProgressTracking();
            } catch (err) {
              setIsLoading(false);
            }
          } else {
            pendingYtActionRef.current = (player) => {
              player.loadPlaylist({ listType: 'search', list: searchParam });
              setIsPlaying(true);
              setIsLoading(false);
              startYTProgressTracking();
            };
          }
        } else {
          setIsLoading(false);
          setIsPlaying(false);
        }
      }
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleAudioError);

    return () => {
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleAudioError);
    };
  }, []);

  // Volume fade helper for smooth crossfade transitions
  const fadeVolume = useCallback((from, to, durationMs) => {
    return new Promise((resolve) => {
      const audio = audioRef.current;
      if (!audio || durationMs <= 0) {
        if (audio) audio.volume = to;
        resolve();
        return;
      }
      const steps = 10;
      const stepTime = durationMs / steps;
      let step = 0;
      const timer = setInterval(() => {
        step++;
        const cur = from + (to - from) * (step / steps);
        if (audio) audio.volume = Math.max(0, Math.min(1, cur));
        if (step >= steps) {
          clearInterval(timer);
          resolve();
        }
      }, stepTime);
    });
  }, []);

  // Seamless Queue Pre-Caching Engine: pre-resolves upcoming tracks and preloads audio buffers
  useEffect(() => {
    const isEnabled =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('vynity_precache_enabled') !== 'false'
        : true;
    if (!isEnabled || !currentTrack) return;

    const upcoming = [];
    if (queue && queue.length > 0) {
      upcoming.push(...queue.slice(0, 3));
    }
    const ctx = playbackContext?.tracks || [];
    if (upcoming.length < 3 && ctx.length > 0) {
      const curIdx = ctx.findIndex(
        (t) =>
          t.id === currentTrack.id ||
          (t.title === currentTrack.title && t.artist === currentTrack.artist)
      );
      if (curIdx >= 0) {
        upcoming.push(...ctx.slice(curIdx + 1, curIdx + 4 - upcoming.length));
      }
    }

    upcoming.forEach((t) => {
      if (!t || !t.artist || !t.title) return;
      if (!t.videoId) {
        resolveYouTubeVideoId(t.artist, t.title, t.duration)
          .then((vid) => {
            if (vid) {
              t.videoId = vid;
              try {
                fetch(`/api/stream-audio?videoId=${vid}`, {
                  headers: { Range: 'bytes=0-262144' },
                }).catch(() => {});
              } catch {}
            }
          })
          .catch(() => {});
      } else {
        try {
          fetch(`/api/stream-audio?videoId=${t.videoId}`, {
            headers: { Range: 'bytes=0-262144' },
          }).catch(() => {});
        } catch {}
      }
      preCacheLyrics(t.artist, t.title, t.duration);
    });
  }, [currentTrack, queue, playbackContext]);

  // Play a specific track (routes to YouTube engine for full-length songs or HTML5 audio for local files)
  const playTrack = useCallback(
    async (trackToPlay = null, contextTracks = null, contextName = null, startAtTime = null, fromJam = false) => {
      isAdvancingRef.current = false;
      playSeqRef.current += 1;
      const thisSeq = playSeqRef.current;

      let target = trackToPlay || currentTrack;
      if (!target && tracks.length > 0) {
        target = tracks[0];
      }
      if (!target) return;

      // Reset behavioral telemetry for the new track
      currentTelemetryRef.current = {
        viewedLyrics: false,
        scrubbedBackwards: false,
        startTime: Date.now(),
      };

      const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
      if (jamId && !fromJam) {
        window.dispatchEvent(
          new CustomEvent('vynity_jam_action', {
            detail: {
              action: 'play-track',
              payload: {
                track: target,
                currentTime: typeof startAtTime === 'number' && startAtTime > 0 ? startAtTime : 0,
                contextTracks: Array.isArray(contextTracks) && contextTracks.length > 0 ? contextTracks : undefined,
                contextName: contextName || undefined,
              },
            },
          })
        );
      }

      if (startAtTime && startAtTime > 0) {
        pendingSeekTimeRef.current = startAtTime;
      }

      const isJamHost = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_is_host') === 'true' : false;
      const jamMode = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_jam_audio_mode') : 'listen';
      const isRemoteGuest = Boolean(jamId && !isJamHost && jamMode === 'remote');

      // Remote-control guest mode: track song metadata & progress but silence local speakers
      if (isRemoteGuest && fromJam) {
        currentTrackRef.current = target;
        setCurrentTrack(target);
        setIsPlaying(true);
        if (typeof startAtTime === 'number' && startAtTime >= 0) {
          directProgressRef.current.currentTime = startAtTime;
        }
        if (target.duration) {
          directProgressRef.current.duration = target.duration;
          setDuration(target.duration);
        }
        if (activeEngineRef.current === 'youtube') {
          ytPlayerRef.current?.pauseVideo?.();
        } else {
          audioRef.current.pause();
        }
        return;
      }

      const isLocalFile =
        Boolean(target.audioUrl) ||
        target.source === 'artist_upload' ||
        (target.url && (target.url.startsWith('/audio/') || target.url.startsWith('blob:') || target.isLocalFile));

      if (target.audioUrl && !target.url) {
        target.url = target.audioUrl;
      }

      if (trackToPlay && trackToPlay.id !== currentTrack?.id) {
        if (currentTrack) {
          recordHistory(currentTrack);
        }
        setCurrentTrack(target);
        setDuration(target.duration || 0);
        emitAudioProgress(startAtTime || 0, target.duration || 0, false);
      } else if (startAtTime && startAtTime > 0) {
        emitAudioProgress(startAtTime, target.duration || 0, false);
      }

      // 1. If explicit context passed (e.g. from AlbumView, PlaylistView, ArtistProfileView), set it
      if (contextTracks && Array.isArray(contextTracks) && contextTracks.length > 0) {
        let resolvedName = contextName;
        if (!resolvedName) {
          const isSingleAlbum = contextTracks.length > 1 && contextTracks.every((t) => t.album && t.album === target.album);
          const isSingleArtist = contextTracks.length > 1 && contextTracks.every((t) => t.artist && t.artist === target.artist);
          resolvedName = isSingleAlbum ? target.album : (isSingleArtist ? target.artist : 'Playing Next');
        }
        setPlaybackContext({
          name: resolvedName,
          tracks: contextTracks,
        });
      } else if (!contextTracks) {
        // 2. Automatically resolve authentic album / artist tracks in background so "Next from: <Album>" works!
        fetchContextTracksForSong(target).then((ctx) => {
          if (thisSeq !== playSeqRef.current) return;
          if (ctx && ctx.tracks && ctx.tracks.length > 0) {
            setPlaybackContext({
              name: ctx.name || target.album || target.artist || 'Album',
              tracks: ctx.tracks,
            });
          }
        });
      }

      setIsLoading(true);

      // Watchdog: Clear isLoading after 4.5s if network is slow so UI never gets stuck
      setTimeout(() => {
        if (thisSeq === playSeqRef.current) {
          setIsLoading((loading) => (loading ? false : false));
        }
      }, 4500);

      // 0. Check for offline downloaded audio Blob (100% offline playback)
      const offlineBlob = (await getOfflineAudioBlob(target.id)) || (target.videoId ? await getOfflineAudioBlob(target.videoId) : null);
      if (thisSeq !== playSeqRef.current) return;

      if (offlineBlob) {
        activeEngineRef.current = 'audio';
        stopYTProgressTracking();
        ytPlayerRef.current?.pauseVideo?.();

        const audio = audioRef.current;
        const blobUrl = URL.createObjectURL(offlineBlob);
        audio.src = blobUrl;
        audio.loop = (repeatModeRef.current === 'one');
        if (!startAtTime) audio.currentTime = 0;
        audio
          .play()
          .then(() => {
            if (thisSeq !== playSeqRef.current) return;
            setIsPlaying(true);
            setIsLoading(false);
          })
          .catch((err) => {
            if (err?.name === 'AbortError') return;
            console.error('Offline audio play failed:', err);
            if (thisSeq === playSeqRef.current) {
              setIsPlaying(false);
              setIsLoading(false);
            }
          });
        return;
      }

      if (isLocalFile) {
        // Local audio file playback
        activeEngineRef.current = 'audio';
        stopYTProgressTracking();
        ytPlayerRef.current?.pauseVideo?.();

        const audio = audioRef.current;
        if (!audio.src.includes(target.url)) {
          audio.src = target.url;
        }
        audio.loop = (repeatModeRef.current === 'one');
        if (!startAtTime) audio.currentTime = 0;
        audio
          .play()
          .then(() => {
            if (thisSeq !== playSeqRef.current) return;
            setIsPlaying(true);
            setIsLoading(false);
          })
          .catch((err) => {
            if (err?.name === 'AbortError') return;
            console.error('HTML5 audio play failed:', err);
            if (thisSeq === playSeqRef.current) {
              setIsPlaying(false);
              setIsLoading(false);
            }
          });
      } else {
        // Full-length high-fidelity audio stream with fallback to YouTube iframe engine or SoundCloud
        try {
          if (
            target.source === 'audiomack' ||
            (target.id && String(target.id).startsWith('audiomack-'))
          ) {
            activeEngineRef.current = 'audio';
            stopYTProgressTracking();
            try { ytPlayerRef.current?.pauseVideo?.(); } catch {}

            const audio = audioRef.current;
            const songId = String(target.id).replace('audiomack-', '');
            audio.src = target.streamUrl || `/api/search/audiomack-play?id=${songId}`;
            if (!startAtTime) audio.currentTime = 0;
            else audio.currentTime = startAtTime;
            audio
              .play()
              .then(() => {
                setIsPlaying(true);
                setIsLoading(false);
              })
              .catch(() => {
                setIsPlaying(false);
                setIsLoading(false);
              });
            return;
          }

          if (target.source === 'audius' || (target.id && String(target.id).startsWith('audius-'))) {
            activeEngineRef.current = 'audio';
            stopYTProgressTracking();
            try { ytPlayerRef.current?.pauseVideo?.(); } catch {}

            const audio = audioRef.current;
            const trackId = String(target.id).replace('audius-', '');
            audio.src = target.streamUrl || `https://discoveryprovider.audius.co/v1/tracks/${trackId}/stream?app_name=vynity`;
            if (!startAtTime) audio.currentTime = 0;
            else audio.currentTime = startAtTime;
            audio
              .play()
              .then(() => {
                setIsPlaying(true);
                setIsLoading(false);
              })
              .catch(() => {
                setIsPlaying(false);
                setIsLoading(false);
              });
            return;
          }

          if (target.scUrl || target.source === 'soundcloud') {
            activeEngineRef.current = 'audio';
            stopYTProgressTracking();
            try { ytPlayerRef.current?.pauseVideo?.(); } catch {}

            const audio = audioRef.current;
            const scParam = encodeURIComponent(target.scUrl || target.videoId || '');
            audio.src = `/api/stream-audio?scUrl=${scParam}`;
            if (!startAtTime) audio.currentTime = 0;
            else audio.currentTime = startAtTime;
            audio
              .play()
              .then(() => {
                setIsPlaying(true);
                setIsLoading(false);
              })
              .catch(() => {
                setIsPlaying(false);
                setIsLoading(false);
              });
            return;
          }

          let vid = target.videoId;
          let allIds = target._allIds || [];
          if (!vid) {
            const details = await resolveYouTubeDetails(target.artist, target.title, target.duration);
            if (details) {
              vid = details.videoId;
              allIds = details.allIds ? [...details.allIds] : [vid];
            }
          }
          if (thisSeq !== playSeqRef.current) return;

          if (vid) {
            target.videoId = vid;
            target._allIds = allIds.filter((id) => id !== vid);

            // Warm word-level vocal alignment with the resolved videoId
            fetchLyrics(target.artist, target.title, target.duration, vid, (upgraded) => {
              if (thisSeq !== playSeqRef.current) return;
              if (upgraded && upgraded.isWordSynced) {
                setCurrentLyrics({ ...upgraded, isLoading: false });
              }
            }).then((lyrics) => {
              if (thisSeq !== playSeqRef.current) return;
              if (lyrics && lyrics.isWordSynced) {
                setCurrentLyrics((prev) => (!prev?.isWordSynced ? { ...lyrics, isLoading: false } : prev));
              }
            }).catch(() => {});

            // Determine if device is mobile or if stream engine is requested
            const isMobileDevice = (() => {
              if (typeof window === 'undefined') return false;
              const pref = localStorage.getItem('vynity_engine_preference');
              if (pref === 'stream') return true;
              if (pref === 'youtube') return false;
              const ua = navigator.userAgent || '';
              const isMob = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
              const isCoarse = Boolean(
                window.matchMedia &&
                  (window.matchMedia('(pointer:coarse)').matches || window.matchMedia('(hover:none)').matches)
              );
              return isMob || (isCoarse && window.innerWidth <= 840);
            })();

            if (isMobileDevice) {
              // ── MOBILE PHONES: Native HTML5 Audio Stream Engine ──
              // Mobile OSes (iOS Safari, Android Chrome, WebView) kill/pause YouTube iframes on screen lock.
              // HTML5 <audio> delivers uninterrupted background playback, lockscreen controls, and rich cover art.
              activeEngineRef.current = 'audio';
              stopYTProgressTracking();
              try { ytPlayerRef.current?.pauseVideo?.(); } catch {}

              const audio = audioRef.current;
              audio.playsInline = true;
              audio.setAttribute('playsinline', 'true');
              audio.setAttribute('webkit-playsinline', 'true');
              audio.setAttribute('x5-playsinline', 'true');
              audio.preload = 'auto';
              audio.loop = (repeatModeRef.current === 'one');

              const sp = new URLSearchParams();
              if (vid) sp.set('videoId', vid);
              if (target.artist) sp.set('artist', target.artist);
              if (target.title) sp.set('title', target.title);

              audio.src = `/api/stream-audio?${sp.toString()}`;
              if (!startAtTime) audio.currentTime = 0;
              else audio.currentTime = startAtTime;
              audio.volume = isMuted ? 0 : volume;

              audio
                .play()
                .then(() => {
                  if (thisSeq !== playSeqRef.current) return;
                  setIsPlaying(true);
                  setIsLoading(false);
                })
                .catch((err) => {
                  if (err?.name === 'AbortError') return;
                  console.warn('[AudioContext] Background stream play failed, falling back to YouTube iframe:', err);
                  activeEngineRef.current = 'youtube';
                  const yt = ytPlayerRef.current;
                  if (yt && typeof yt.loadVideoById === 'function') {
                    try {
                      yt.loadVideoById({ videoId: vid, startSeconds: startAtTime || 0 });
                      yt.unMute();
                      yt.setVolume(isMuted ? 0 : volume * 100);
                      setIsPlaying(true);
                      setIsLoading(false);
                      startYTProgressTracking();
                    } catch (e) {
                      setIsLoading(false);
                      setIsPlaying(false);
                    }
                  }
                });
              return;
            }

            // Desktop client-side YouTube engine playback (Instant client-side, zero server lag)
            activeEngineRef.current = 'youtube';
            try {
              audioRef.current.pause();
            } catch {}

            const yt = ytPlayerRef.current;
            if (yt && typeof yt.loadVideoById === 'function') {
              try {
                yt.loadVideoById({ videoId: vid, startSeconds: startAtTime || 0 });
                yt.unMute();
                yt.setVolume(isMuted ? 0 : volume * 100);
                setIsPlaying(true);
                setIsLoading(false);
                startYTProgressTracking();
              } catch (e) {
                console.warn('[AudioContext] Direct YT load failed:', e);
                setIsLoading(false);
                setIsPlaying(false);
              }
            } else {
              pendingYtActionRef.current = (player) => {
                player.loadVideoById({ videoId: vid, startSeconds: startAtTime || 0 });
                player.unMute();
                player.setVolume(isMuted ? 0 : volume * 100);
                setIsPlaying(true);
                setIsLoading(false);
                startYTProgressTracking();
              };
            }
          } else {
            // Track stream unavailable (no 30-second preview fallback)
            setIsLoading(false);
            setIsPlaying(false);
          }
        } catch (err) {
          if (thisSeq === playSeqRef.current) {
            console.warn('[AudioContext] Play error:', err);
            setIsLoading(false);
          }
        }
      }
    },
    [currentTrack, tracks, isPlaying, volume, fadeVolume, recordHistory]
  );

  // Explicit Pause
  const pauseTrack = useCallback((fromJam = false, atTime = null) => {
    if (typeof atTime === 'number' && atTime >= 0) {
      seekAudio(atTime, true);
    }

    const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
    const isJamHost = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_is_host') === 'true' : false;
    const jamMode = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_jam_audio_mode') : 'listen';
    const isRemoteGuest = Boolean(jamId && !isJamHost && jamMode === 'remote');

    if (activeEngineRef.current === 'youtube') {
      ytPlayerRef.current?.pauseVideo?.();
      stopYTProgressTracking();
    } else {
      audioRef.current.pause();
    }
    setIsPlaying(false);

    if (isRemoteGuest && fromJam) return;

    if (jamId && !fromJam) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: {
            action: 'pause',
            payload: { currentTime: typeof atTime === 'number' ? atTime : (getAudioProgress().currentTime || 0) },
          },
        })
      );
    }
  }, [seekAudio]);

  // Explicit Resume / Play
  const resumeTrack = useCallback((fromJam = false, startAtTime = null) => {
    if (typeof startAtTime === 'number' && startAtTime >= 0) {
      seekAudio(startAtTime, true);
    }

    const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
    const isJamHost = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_is_host') === 'true' : false;
    const jamMode = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_jam_audio_mode') : 'listen';
    const isRemoteGuest = Boolean(jamId && !isJamHost && jamMode === 'remote');

    if (jamId && !fromJam) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: {
            action: 'play',
            payload: { currentTime: typeof startAtTime === 'number' ? startAtTime : (getAudioProgress().currentTime || 0) },
          },
        })
      );
    }

    if (isRemoteGuest && fromJam) {
      setIsPlaying(true);
      return;
    }

    if (!currentTrack) {
      if (tracks.length > 0) {
        playTrack(tracks[0]);
      }
      return;
    }

    if (activeEngineRef.current === 'youtube' && ytPlayerRef.current?.playVideo) {
      try {
        ytPlayerRef.current.playVideo();
        startYTProgressTracking();
        setIsPlaying(true);
        return;
      } catch (e) {
        console.warn('[AudioContext] YT resume error:', e);
      }
    }

    const audio = audioRef.current;
    const currentSrc = audio?.currentSrc || audio?.src || '';
    const hasValidAudioSrc = Boolean(currentSrc && currentSrc !== '' && currentSrc !== window.location.href);

    if (hasValidAudioSrc) {
      setIsLoading(true);
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsLoading(false);
        })
        .catch((err) => {
          console.warn('[AudioContext] audio.play() failed on current src, re-triggering playTrack:', err);
          const savedTime = typeof startAtTime === 'number' ? startAtTime : parseFloat(localStorage.getItem('vynity_last_time') || '0');
          playTrack(currentTrack, null, null, savedTime > 0 ? savedTime : null, fromJam);
        });
    } else {
      const savedTime = typeof startAtTime === 'number' ? startAtTime : parseFloat(localStorage.getItem('vynity_last_time') || '0');
      playTrack(currentTrack, null, null, savedTime > 0 ? savedTime : null, fromJam);
    }
  }, [currentTrack, tracks, playTrack, seekAudio]);

  // Toggle play/pause (bound to Spacebar & UI buttons)
  const togglePlay = useCallback((fromJam = false) => {
    if (isPlaying) {
      pauseTrack(fromJam);
    } else {
      resumeTrack(fromJam);
    }
  }, [isPlaying, pauseTrack, resumeTrack]);

  useEffect(() => {
    togglePlayRef.current = togglePlay;
  }, [togglePlay]);

  // Next Track
  const nextTrack = useCallback(
    (isAutoAdvance = false, fromJam = false) => {
      // Sonic DNA Real-Time Behavioral Telemetry Engine:
      // Learns user's taste manifolds across all tracks smoothly without jarring jumps
      if (currentTrack) {
        try {
          const curSeconds = getAudioProgress().currentTime || audioRef.current?.currentTime || 0;
          const dur = duration || currentTrack.duration || 180;
          const completed = isAutoAdvance || (curSeconds >= dur * 0.70);
          const isSkippedEarly = !isAutoAdvance && curSeconds < 20;

          const isJam = typeof localStorage !== 'undefined' && (!!localStorage.getItem('vynity_active_jam_id') || localStorage.getItem('vynity_active_jam_is_host') === 'true');
          const inDJOrStation = !isJam && (isDJMode || isStationMode || playbackContext?.name?.includes('DJ') || playbackContext?.name?.includes('Station') || playbackContext?.name?.includes('Radio'));

          if (isSkippedEarly) {
            consecutiveSkipsRef.current += 1;
            if (inDJOrStation) {
              recordTasteSignal(currentTrack, 'skip', {
                isDJ: isDJMode || playbackContext?.name?.includes('DNA') || playbackContext?.name?.includes('DJ'),
                secondsPlayed: curSeconds,
              });
            }

            // In Sonic DNA: adapt the upcoming queue dynamically!
            if (inDJOrStation) {
              const skippedArtist = (currentTrack.artist || '').toLowerCase();
              setPlaybackContext((prev) => {
                if (!prev || !Array.isArray(prev.tracks)) return prev;
                const curIdx = prev.tracks.findIndex((t) => t.id === currentTrack.id);
                const filtered = prev.tracks.filter(
                  (t, idx) => idx <= curIdx || (t.artist || '').toLowerCase() !== skippedArtist
                );
                // Dynamically fetch and queue next adaptive vector track
                const nextAdaptive = getNextAdaptiveDnaTrack(currentTrack, [currentTrack.id]);
                if (nextAdaptive && !filtered.some((x) => x.id === nextAdaptive.id)) {
                  filtered.splice(curIdx + 1, 0, nextAdaptive);
                }
                return { ...prev, tracks: filtered };
              });
            }
          } else {
            consecutiveSkipsRef.current = 0;
            if (completed && inDJOrStation) {
              recordTasteSignal(currentTrack, 'complete', {
                isDJ: isDJMode || playbackContext?.name?.includes('DNA') || playbackContext?.name?.includes('DJ'),
                secondsPlayed: curSeconds,
              });
            }
          }
        } catch {}
      }

      const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
      const isJamHost = typeof localStorage !== 'undefined' && localStorage.getItem('vynity_active_jam_is_host') === 'true';

      // 1. In Jam: If natural auto-advance ends on a guest device, wait for the host/server to advance!
      if (jamId && isAutoAdvance && !isJamHost) {
        setIsPlaying(false);
        return;
      }

      // 2. In Jam: Resolve candidate next track and broadcast action to room
      if (jamId && !fromJam) {
        let candidateNext = null;
        if (queue.length > 0) {
          candidateNext = isShuffle ? queue[Math.floor(Math.random() * queue.length)] : queue[0];
        } else {
          const ctxTracks = playbackContext?.tracks;
          if (ctxTracks && ctxTracks.length > 0) {
            const curIdx = ctxTracks.findIndex((t) => t.id === currentTrack?.id);
            if (isShuffle) {
              const pool = ctxTracks.filter((t) => t.id !== currentTrack?.id);
              if (pool.length > 0) {
                candidateNext = pool[Math.floor(Math.random() * pool.length)];
              }
            } else if (curIdx >= 0 && curIdx < ctxTracks.length - 1) {
              candidateNext = ctxTracks[curIdx + 1];
            } else if (curIdx === -1 || repeatModeRef.current === 'all' || repeatMode === 'all') {
              candidateNext = ctxTracks[0];
            }
          }
        }

        window.dispatchEvent(
          new CustomEvent('vynity_jam_action', {
            detail: {
              action: 'next',
              payload: { track: candidateNext },
            },
          })
        );
        return;
      }

      // 1. First priority: Check user-queued songs (added explicitly with "Add to queue")
      if (queue.length > 0) {
        let next;
        let remainingQueue;

        if (isShuffle) {
          const randomIndex = Math.floor(Math.random() * queue.length);
          next = queue[randomIndex];
          remainingQueue = queue.filter((_, idx) => idx !== randomIndex);
        } else {
          next = queue[0];
          remainingQueue = queue.slice(1);
        }

        if (currentTrack) {
          recordHistory(currentTrack);
        }

        setQueue(remainingQueue);
        playTrack(next);
        return;
      }

      // 2. Second priority: Advance through playbackContext (album, artist, playlist)
      const ctxTracks = playbackContext?.tracks;
      if (ctxTracks && ctxTracks.length > 0) {
        const cur = currentTrackRef.current || currentTrack;
        const currentIdx = ctxTracks.findIndex(
          (t) =>
            t.id === cur?.id ||
            (t.title &&
              cur?.title &&
              t.title.trim().toLowerCase() === cur.title.trim().toLowerCase() &&
              t.artist &&
              cur?.artist &&
              t.artist.trim().toLowerCase() === cur.artist.trim().toLowerCase())
        );
        let nextIdx = -1;

        if (isShuffle) {
          const pool = ctxTracks.filter((t) => t.id !== cur?.id);
          if (pool.length > 0) {
            const randomTrack = pool[Math.floor(Math.random() * pool.length)];
            if (cur) {
              recordHistory(cur);
            }
            playTrack(randomTrack, ctxTracks, playbackContext?.name);
            return;
          }
        } else if (currentIdx >= 0 && currentIdx < ctxTracks.length - 1) {
          nextIdx = currentIdx + 1;
        } else if (currentIdx === -1 && ctxTracks.length > 0) {
          nextIdx = 0;
        } else if (repeatModeRef.current === 'all' || repeatMode === 'all') {
          nextIdx = 0;
        }

        if (nextIdx >= 0 && nextIdx < ctxTracks.length) {
          const next = ctxTracks[nextIdx];
          if (cur) {
            recordHistory(cur);
          }
          playTrack(next, ctxTracks, playbackContext?.name);

          // Replenish buffer in DJ / Station Mode if remaining tracks < 6
          if ((isDJMode || isStationMode || playbackContext?.name?.includes('DJ') || playbackContext?.name?.includes('Station') || playbackContext?.name?.includes('Radio')) && ctxTracks.length - nextIdx < 6) {
            fetchDnaStationTracks(null, next).then((fresh) => {
              if (fresh && fresh.length > 0) {
                setPlaybackContext((prev) => {
                  if (!prev) return prev;
                  const seen = new Set((prev.tracks || []).map((t) => t.id));
                  const additions = fresh.filter((t) => !seen.has(t.id));
                  return { ...prev, tracks: [...(prev.tracks || []), ...additions] };
                });
              }
            });
          }
          return;
        }

        // Auto-Queue (Endless Autoplay continuity - Never goes silent):
        if (cur) {
          recordHistory(cur);
          const autoQuery = (cur.artist || cur.title || '').replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
          fetchDeezer(`/search?q=${encodeURIComponent(autoQuery)}&limit=30`)
            .then((dz) => {
              if (dz && Array.isArray(dz.data) && dz.data.length > 0) {
                const curTitle = (cur.title || '').toLowerCase().trim();
                const fresh = dz.data
                  .filter((t) => (t.title_short || t.title).toLowerCase().trim() !== curTitle)
                  .map((t) => {
                    const durSec = t.duration || 180;
                    return {
                      id: `dz-${t.id}`,
                      title: t.title_short || t.title,
                      artist: t.artist?.name || cur.artist,
                      artistId: t.artist?.id || null,
                      album: t.album?.title || 'Single',
                      cover: t.album?.cover_xl || t.album?.cover_big || cur.cover,
                      duration: durSec,
                      formattedDuration: `${Math.floor(durSec / 60)}:${String(Math.floor(durSec % 60)).padStart(2, '0')}`,
                      source: 'youtube',
                      isFullLength: true,
                    };
                  });
                if (fresh.length > 0) {
                  playTrack(fresh[0], fresh, `${cur.artist} Radio`);
                  return;
                }
              }
              if (isAutoAdvance) {
                setIsPlaying(false);
              }
            })
            .catch(() => {
              if (isAutoAdvance) {
                setIsPlaying(false);
              }
            });
          return;
        }
      }

      if (isAutoAdvance) {
        setIsPlaying(false);
      }
    },
    [queue, playbackContext, tracks, isShuffle, currentTrack, repeatMode, playTrack, recordHistory]
  );

  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);

  // Proactive background pre-warming for uninterrupted mobile lockscreen playback
  const prewarmNextTrack = useCallback(() => {
    try {
      let candidateNext = null;
      if (queue.length > 0) {
        candidateNext = isShuffle ? queue[Math.floor(Math.random() * queue.length)] : queue[0];
      } else {
        const ctxTracks = playbackContext?.tracks;
        if (ctxTracks && ctxTracks.length > 0) {
          const cur = currentTrackRef.current || currentTrack;
          const curIdx = ctxTracks.findIndex(
            (t) =>
              t.id === cur?.id ||
              (t.title && cur?.title && t.title.trim().toLowerCase() === cur.title.trim().toLowerCase())
          );
          if (curIdx >= 0 && curIdx < ctxTracks.length - 1) {
            candidateNext = ctxTracks[curIdx + 1];
          } else if (repeatModeRef.current === 'all' || repeatMode === 'all') {
            candidateNext = ctxTracks[0];
          }
        }
      }

      if (candidateNext && !candidateNext._prewarmed) {
        candidateNext._prewarmed = true;
        if (!candidateNext.videoId && candidateNext.artist && candidateNext.title) {
          resolveYouTubeDetails(candidateNext.artist, candidateNext.title, candidateNext.duration)
            .then((details) => {
              if (details?.videoId) {
                candidateNext.videoId = details.videoId;
                if (Array.isArray(details.allIds)) candidateNext._allIds = details.allIds;
                fetch(`/api/stream-audio?videoId=${encodeURIComponent(details.videoId)}`, { method: 'HEAD' }).catch(() => {});
              }
            })
            .catch(() => {});
        } else if (candidateNext.videoId) {
          fetch(`/api/stream-audio?videoId=${encodeURIComponent(candidateNext.videoId)}`, { method: 'HEAD' }).catch(() => {});
        }
      }
    } catch {}
  }, [queue, isShuffle, playbackContext, currentTrack, repeatMode]);

  useEffect(() => {
    prewarmNextTrackRef.current = prewarmNextTrack;
  }, [prewarmNextTrack]);

  // Previous Track
  const prevTrack = useCallback((fromJam = false) => {
    let currentSeconds = 0;
    if (activeEngineRef.current === 'youtube' && ytPlayerRef.current) {
      currentSeconds = ytPlayerRef.current.getCurrentTime?.() || 0;
    } else {
      currentSeconds = audioRef.current?.currentTime || 0;
    }

    const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
    if (jamId && !fromJam) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: { action: 'prev', payload: { currentTime: currentSeconds } },
        })
      );
      if (currentSeconds > 3) {
        seekAudio(0);
      }
      return;
    }

    if (currentSeconds > 3) {
      seekAudio(0);
      return;
    }

    // Previous in playbackContext
    const ctxTracks = playbackContext?.tracks || tracks;
    if (ctxTracks && ctxTracks.length > 0) {
      const currentIdx = ctxTracks.findIndex((t) => t.id === currentTrack?.id);
      if (currentIdx > 0) {
        playTrack(ctxTracks[currentIdx - 1], ctxTracks, playbackContext?.name);
        return;
      }
    }

    if (queueHistory.length > 0) {
      const prev = queueHistory[0];
      setQueueHistory((prevList) => prevList.slice(1));
      playTrack(prev);
    } else {
      seekAudio(0);
    }
  }, [playbackContext, tracks, queueHistory, currentTrack, playTrack, seekAudio]);

  useEffect(() => {
    prevTrackRef.current = prevTrack;
  }, [prevTrack]);

  // Update Media Session API for OS lock screen / media keys (Safely placed after all functions are initialized)
  useEffect(() => {
    if ('mediaSession' in navigator && currentTrack) {
      const cover = currentTrack.cover || '';

      const getAbsUrl = (src) => {
        if (!src) return '';
        try {
          return new URL(src, window.location.href).href;
        } catch {
          return src;
        }
      };

      const getSizedCover = (src, size) => {
        if (!src) return '';
        let url = src;
        // Upgrade Deezer CDNs to high-res
        if (url.includes('dzcdn.net')) {
          url = url.replace(/\/\d+x\d+-000000-80-0-0\.jpg/, `/${size}x${size}-000000-80-0-0.jpg`);
        }
        // Upgrade YouTube thumbnails to maximum resolution
        else if (url.includes('ytimg.com') && size >= 512 && url.includes('hqdefault')) {
          url = url.replace('hqdefault.jpg', 'maxresdefault.jpg');
        }
        return getAbsUrl(url);
      };

      const artwork = [
        { src: getSizedCover(cover, 96), sizes: '96x96' },
        { src: getSizedCover(cover, 128), sizes: '128x128' },
        { src: getSizedCover(cover, 192), sizes: '192x192' },
        { src: getSizedCover(cover, 256), sizes: '256x256' },
        { src: getSizedCover(cover, 384), sizes: '384x384' },
        { src: getSizedCover(cover, 512), sizes: '512x512' },
        { src: getSizedCover(cover, 1000), sizes: '1024x1024' },
      ].filter((a) => Boolean(a.src));

      navigator.mediaSession.metadata = new window.MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'Vynity',
        artwork,
      });

      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

      navigator.mediaSession.setActionHandler('play', () => togglePlayRef.current?.());
      navigator.mediaSession.setActionHandler('pause', () => togglePlayRef.current?.());
      try {
        navigator.mediaSession.setActionHandler('stop', () => pauseTrackRef.current?.());
      } catch {}
      navigator.mediaSession.setActionHandler('previoustrack', () => prevTrackRef.current?.());
      navigator.mediaSession.setActionHandler('nexttrack', () => nextTrackRef.current?.());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) {
          seekAudioRef.current?.(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const cur = getAudioProgress().currentTime || audioRef.current?.currentTime || 0;
        seekAudioRef.current?.(Math.max(0, cur - (details.seekOffset || 10)));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const cur = getAudioProgress().currentTime || audioRef.current?.currentTime || 0;
        seekAudioRef.current?.(Math.min(duration || 100, cur + (details.seekOffset || 10)));
      });

      // Update mobile system theme-color meta tag for dynamic lockscreen / system chrome coloring
      try {
        if (typeof document !== 'undefined') {
          let themeMeta = document.querySelector('meta[name="theme-color"]');
          if (!themeMeta) {
            themeMeta = document.createElement('meta');
            themeMeta.name = 'theme-color';
            document.head.appendChild(themeMeta);
          }
        }
      } catch {}
    }
  }, [currentTrack, isPlaying, duration]);

  // Keep OS lock screen progress scrubber updated
  useEffect(() => {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) return;
    let lastUpdate = 0;
    const unsub = subscribeAudioProgress((curTime, dur) => {
      const now = Date.now();
      if (now - lastUpdate < 800) return;
      lastUpdate = now;
      if (dur > 0 && curTime >= 0) {
        try {
          navigator.mediaSession.setPositionState({
            duration: Math.max(dur, 1),
            playbackRate: isPlaying ? 1 : 0,
            position: Math.min(curTime, dur),
          });
        } catch {}
      }
    });
    return unsub;
  }, [isPlaying]);

  // Volume
  const changeVolume = useCallback(
    (newVol) => {
      const clamped = Math.max(0, Math.min(1, newVol));
      setVolume(clamped);
      if (clamped > 0 && isMuted) {
        setIsMuted(false);
      }
    },
    [isMuted]
  );

  const toggleMute = useCallback(() => {
    if (isMuted) {
      setIsMuted(false);
      setVolume(prevVolume > 0 ? prevVolume : 0.8);
    } else {
      setPrevVolume(volume);
      setIsMuted(true);
    }
  }, [isMuted, volume, prevVolume]);

  const toggleShuffle = useCallback(() => {
    setIsShuffle((prev) => !prev);
  }, []);

  const toggleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  // Queue manipulation
  const addToQueue = useCallback((track) => {
    let trackToAdd = track;
    try {
      const storedUser = localStorage.getItem('vynity_user');
      const u = storedUser ? JSON.parse(storedUser) : null;
      if (u && !track.queuedBy) {
        trackToAdd = {
          ...track,
          queuedBy: {
            handle: u.username || 'You',
            avatarUrl: u.avatarUrl || null,
          },
        };
      }
    } catch {}

    setQueue((prev) => [...prev, trackToAdd]);
    const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
    if (jamId) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: { action: 'add-to-queue', payload: { track: trackToAdd } },
        })
      );
    }
  }, []);

  const playNextInQueue = useCallback((track) => {
    setQueue((prev) => {
      const updated = [track, ...prev.filter((t) => t.id !== track.id)];
      const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
      if (jamId) {
        window.dispatchEvent(
          new CustomEvent('vynity_jam_action', {
            detail: { action: 'set-queue', payload: { queue: updated } },
          })
        );
      }
      return updated;
    });
  }, []);

  const removeFromQueue = useCallback((index) => {
    setQueue((prev) => {
      const updated = prev.filter((_, idx) => idx !== index);
      const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
      if (jamId) {
        window.dispatchEvent(
          new CustomEvent('vynity_jam_action', {
            detail: { action: 'set-queue', payload: { queue: updated } },
          })
        );
      }
      return updated;
    });
  }, []);

  const clearQueue = useCallback(() => {
    setQueue([]);
    const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
    if (jamId) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: { action: 'set-queue', payload: { queue: [] } },
        })
      );
    }
  }, []);

  const reorderQueue = useCallback((fromIndex, toIndex) => {
    setQueue((prev) => {
      const updated = [...prev];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      const jamId = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null;
      if (jamId) {
        window.dispatchEvent(
          new CustomEvent('vynity_jam_action', {
            detail: { action: 'set-queue', payload: { queue: updated } },
          })
        );
      }
      return updated;
    });
  }, []);

  const reorderContextTracks = useCallback((fromIndex, toIndex) => {
    setPlaybackContext((prev) => {
      if (!prev || !Array.isArray(prev.tracks)) return prev;
      const updated = [...prev.tracks];
      const [moved] = updated.splice(fromIndex, 1);
      updated.splice(toIndex, 0, moved);
      return { ...prev, tracks: updated };
    });
  }, []);

  const uploadLocalTrack = useCallback(
    (file) => {
      if (!file) return;
      const url = URL.createObjectURL(file);
      const title = file.name.replace(/\.[^/.]+$/, '');
      const track = {
        id: `local-${Date.now()}`,
        title,
        artist: 'Local Upload',
        album: 'My Uploads',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg',
        duration: 180,
        url,
        isLocalFile: true,
        file,
      };
      playTrack(track);
    },
    [playTrack]
  );

  // ── Sonic DNA Engine: Instant 0ms Playback & Continuous Underground Resonance ──
  const startDNA = useCallback(
    async (seedTrack = null, stationName = 'Sonic DNA') => {
      setIsDJMode(true);
      setIsStationMode(true);

      // 1. Instant 0ms launch: Start highest affinity seed track immediately
      const { track: instantTrack, initialQueue } = getInstantDnaSeedTrack(seedTrack);
      if (instantTrack) {
        playTrack(instantTrack, initialQueue, stationName);
      }

      // 2. Expand full 30-track queue asynchronously in the background (zero blocking)
      fetchDnaStationTracks(null, seedTrack || instantTrack)
        .then((fullTracks) => {
          if (fullTracks && fullTracks.length > 0) {
            setPlaybackContext((prev) => {
              if (!prev) return prev;
              const currentId = currentTrackRef.current?.id;
              // Preserve the currently playing track at the start
              const combined = [
                ...(currentTrackRef.current ? [currentTrackRef.current] : []),
                ...fullTracks.filter((t) => t.id !== currentId),
              ];
              return { ...prev, name: stationName, tracks: combined };
            });
          }
        })
        .catch(() => {});
    },
    [playTrack]
  );

  const startSongRadio = useCallback(
    async (seedTrack) => {
      if (!seedTrack) return;
      setIsDJMode(false);
      setIsStationMode(false);

      const radioName = `${seedTrack.title} Radio`;
      playTrack(seedTrack, [seedTrack], radioName);

      try {
        const query = (seedTrack.artist || seedTrack.title || '').replace(/[^a-zA-Z0-9\s]/g, ' ').trim();
        fetchDeezer(`/search?q=${encodeURIComponent(query)}&limit=30`)
          .then((dz) => {
            if (dz && Array.isArray(dz.data) && dz.data.length > 0) {
              const seedTitle = (seedTrack.title || '').toLowerCase().trim();
              const related = dz.data
                .filter((t) => (t.title_short || t.title).toLowerCase().trim() !== seedTitle)
                .map((t) => {
                  const durSec = t.duration || 180;
                  return {
                    id: `dz-${t.id}`,
                    title: t.title_short || t.title,
                    artist: t.artist?.name || seedTrack.artist,
                    artistId: t.artist?.id || null,
                    album: t.album?.title || 'Single',
                    cover: t.album?.cover_xl || t.album?.cover_big || seedTrack.cover,
                    duration: durSec,
                    formattedDuration: `${Math.floor(durSec / 60)}:${String(Math.floor(durSec % 60)).padStart(2, '0')}`,
                    source: 'youtube',
                    isFullLength: true,
                  };
                });

              const queueTracks = [seedTrack, ...related];
              setPlaybackContext((prev) => {
                if (!prev) return prev;
                return { ...prev, name: radioName, tracks: queueTracks };
              });
              setQueue(related);
            }
          })
          .catch(() => {});
      } catch {}
    },
    [playTrack]
  );

  const startDnaStation = startSongRadio;
  const startDJ = startDNA;

  const changeDJVibe = useCallback(async () => {
    // Smoothly shift to next complementary vibe wave in background
    const freshWave = await fetchDnaStationTracks(null, null, true);
    if (freshWave && freshWave.length > 0) {
      setPlaybackContext((prev) => {
        if (!prev) return prev;
        const curIdx = prev.tracks ? prev.tracks.findIndex((t) => t.id === currentTrackRef.current?.id) : -1;
        const copy = [...(prev.tracks || [])];
        copy.splice(curIdx + 1, 0, ...freshWave);
        return { ...prev, name: 'Sonic DNA', tracks: copy };
      });
      if (nextTrackRef.current) {
        nextTrackRef.current(true);
      }
    }
  }, []);

  return (
    <AudioContext.Provider
      value={{
        tracks,
        currentTrack,
        currentLyrics,
        isPlaying,
        isLoading,
        isStationMode,
        setIsStationMode,
        isDJMode,
        startDNA,
        startDJ,
        startSongRadio,
        changeDJVibe,
        startDnaStation,
        duration,
        volume,
        isMuted,
        isShuffle,
        repeatMode,
        playbackContext,
        setPlaybackContext,
        queue,
        setQueue,
        queueHistory,
        playTrack,
        uploadLocalTrack,
        pauseTrack,
        resumeTrack,
        togglePlay,
        nextTrack,
        prevTrack,
        seekAudio,
        seekRelative,
        setScrubbing,
        changeVolume,
        toggleMute,
        toggleShuffle,
        toggleRepeat,
        addToQueue,
        playNextInQueue,
        removeFromQueue,
        clearQueue,
        reorderQueue,
        reorderContextTracks,
      }}
    >
      {children}
    </AudioContext.Provider>
  );
};

export const useAudio = () => {
  const context = useContext(AudioContext);
  if (!context) {
    throw new Error('useAudio must be used within an AudioProvider');
  }
  return context;
};
