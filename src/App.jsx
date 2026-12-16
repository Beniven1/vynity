import React, { useState, useEffect, useRef } from 'react';
import { Home, Search, Library, X } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AudioProvider, useAudio, getAudioProgress } from './context/AudioContext';
import { PlaylistProvider, usePlaylists } from './context/PlaylistContext';
import Sidebar from './components/Sidebar';
import MainHeader from './components/MainHeader';
import HomeView from './components/HomeView';
import SearchView from './components/SearchView';
import LibraryView from './components/LibraryView';
import PlaylistView from './components/PlaylistView';
import ArtistProfileView from './components/ArtistProfileView';
import AlbumView from './components/AlbumView';
import PlayerBar from './components/PlayerBar';
import CreatePlaylistModal from './components/CreatePlaylistModal';
import SpotifyImportModal from './components/SpotifyImportModal';
import ArtistStudioModal from './components/ArtistStudioModal';
import SettingsView from './components/SettingsView';
import CinematicLyricsStage from './components/CinematicLyricsStage';
import MobileNowPlayingModal from './components/MobileNowPlayingModal';
import UserProfileView from './components/UserProfileView';
import QueueDrawer from './components/QueueDrawer';
import Toast from './components/Toast';
import AuthModal from './components/AuthModal';
import ErrorBoundary from './components/ErrorBoundary';
import { getDeviceId } from './utils/deviceId';

function parseLocation(pathname = (typeof window !== 'undefined' ? window.location.pathname : '/')) {
  const p = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  if (p === '' || p === '/' || p === '/home') {
    return { view: 'home', pid: null, artist: null, album: null, artistId: null };
  }
  if (p === '/search') {
    return { view: 'search', pid: null, artist: null, album: null, artistId: null };
  }
  if (p === '/dna' || p === '/curator' || p === '/mutator') {
    return { view: 'dna', pid: null, artist: null, album: null, artistId: null };
  }
  if (p === '/library') {
    return { view: 'library', pid: null, artist: null, album: null, artistId: null, userId: null };
  }
  if (p.startsWith('/user/') && p.length > 6) {
    const rawUser = pathname.slice('/user/'.length);
    return { view: 'user_profile', pid: null, artist: null, album: null, artistId: null, userId: decodeURIComponent(rawUser) };
  }
  if (p === '/settings' || p === '/user' || p === '/profile' || p === '/preferences') {
    return { view: 'settings', pid: null, artist: null, album: null, artistId: null, userId: null };
  }
  if (p === '/studio' || p === '/artist/studio' || p === '/creator') {
    return { view: 'studio', pid: null, artist: null, album: null, artistId: null, userId: null };
  }
  if (p.startsWith('/playlist/')) {
    const id = pathname.slice('/playlist/'.length);
    return { view: 'playlist', pid: decodeURIComponent(id), artist: null, album: null, artistId: null, userId: null };
  }
  if (p.startsWith('/artist/')) {
    const rawArtist = pathname.slice('/artist/'.length);
    return { view: 'artist', pid: null, artist: decodeURIComponent(rawArtist), album: null, artistId: null, userId: null };
  }
  if (p.startsWith('/album/')) {
    const rawAlbum = pathname.slice('/album/'.length);
    return { view: 'album', pid: null, artist: null, album: decodeURIComponent(rawAlbum), artistId: null, userId: null };
  }
  return { view: 'home', pid: null, artist: null, album: null, artistId: null, userId: null };
}

function buildPath(view, pid, artist, album, userId) {
  switch (view) {
    case 'home': return '/';
    case 'search': return '/search';
    case 'dna': return '/dna';
    case 'curator': return '/dna';
    case 'library': return '/library';
    case 'settings': return '/settings';
    case 'user_profile': return `/user/${encodeURIComponent(userId || '')}`;
    case 'playlist': return pid ? `/playlist/${encodeURIComponent(pid)}` : '/library';
    case 'artist': return artist ? `/artist/${encodeURIComponent(artist)}` : '/';
    case 'album': return album ? `/album/${encodeURIComponent(album.name || album.title || album)}` : '/';
    default: return '/';
  }
}

function AppContent() {
  /* ── Navigation state with browser URL sync (e.g. /user, /search, /artist/...) ── */
  const initialLoc = parseLocation();
  const [currentView, setCurrentView] = useState(initialLoc.view);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState(initialLoc.pid);
  const [selectedArtist, setSelectedArtist] = useState(initialLoc.artist);
  const [selectedArtistId, setSelectedArtistId] = useState(initialLoc.artistId);
  const [selectedAlbum, setSelectedAlbum] = useState(initialLoc.album);
  const [selectedUserId, setSelectedUserId] = useState(initialLoc.userId);
  const [selectedUsername, setSelectedUsername] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  /* History for back/forward */
  const [history, setHistory] = useState([initialLoc]);
  const [hIdx, setHIdx] = useState(0);

  /* Panel & Modal Toggles with Refresh Persistence */
  const [isLyricsOpen, setIsLyricsOpen] = useState(() => {
    try {
      return localStorage.getItem('vynity_is_lyrics_open') === 'true';
    } catch {
      return false;
    }
  });
  const [isQueueOpen, setIsQueueOpen] = useState(() => {
    try {
      return localStorage.getItem('vynity_is_queue_open') === 'true';
    } catch {
      return false;
    }
  });
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSpotifyImportOpen, setIsSpotifyImportOpen] = useState(false);
  const [isArtistStudioOpen, setIsArtistStudioOpen] = useState(false);
  const [isJamActive, setIsJamActive] = useState(false);
  const [activeJamRoom, setActiveJamRoom] = useState(null);
  const [discoveredJam, setDiscoveredJam] = useState(null);
  const [isMobilePlayerOpen, setIsMobilePlayerOpen] = useState(false);
  const [openedLyricsFromMobilePlayer, setOpenedLyricsFromMobilePlayer] = useState(false);
  const [trackForPlaylist, setTrackForPlaylist] = useState(null);
  const [isPreviewDismissed, setIsPreviewDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('vynity_preview_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  const {
    currentTrack,
    tracks,
    playTrack,
    pauseTrack,
    resumeTrack,
    togglePlay,
    nextTrack,
    prevTrack,
    toggleMute,
    seekRelative,
    seekAudio,
    isPlaying,
    queue,
    setQueue,
    playbackContext,
  } = useAudio();
  const { isAuthModalOpen, closeAuthModal, authModalMode, openAuthModal, user } = useAuth();
  const playlistCtx = usePlaylists() || {};
  const showToast = typeof playlistCtx.showToast === 'function' ? playlistCtx.showToast : () => {};

  const userName = user ? (user.displayName || user.username || 'Beniven') : 'Guest';
  const initial = userName ? userName[0].toUpperCase() : 'G';
  const deviceId = getDeviceId();

  // Stable references to prevent SSE connection thrashing
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const serverTimeOffsetRef = useRef(0);

  useEffect(() => {
    if (!user) {
      try {
        if (localStorage.getItem('vynity_user_name') === 'Beniven') {
          localStorage.removeItem('vynity_user_name');
        }
      } catch {}
    }
  }, [user]);

  // ── Spotify OAuth Return Notification ──
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const spotifyImported = url.searchParams.get('spotify_imported');
      const count = url.searchParams.get('count');
      const spotifyError = url.searchParams.get('spotify_error');

      if (spotifyImported === 'success') {
        const countNum = parseInt(count, 10);
        showToast(
          countNum > 0
            ? `Transferred ${countNum} playlist${countNum > 1 ? 's' : ''} from Spotify!`
            : 'Signed in with Spotify successfully!'
        );
        url.searchParams.delete('spotify_imported');
        url.searchParams.delete('count');
        url.searchParams.delete('tracks');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
      } else if (spotifyError) {
        showToast(`Spotify notice: ${spotifyError}`);
        url.searchParams.delete('spotify_error');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
      }
    } catch {}
  }, []);

  const isJamHost = Boolean(activeJamRoom && activeJamRoom.hostDeviceId === deviceId);
  const isGuestControlLocked = isJamActive && !isJamHost && activeJamRoom?.allowGuestControls === false;
  const jamHostName = activeJamRoom?.hostName || (isJamHost ? userName : 'Host');

  // ── Jam Session Hash / Query Listener & Initial Join ──
  useEffect(() => {
    const checkHashJam = () => {
      if (typeof window === 'undefined') return;
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      const hashMatch = hash.match(/#jam(?:=([a-zA-Z0-9_-]+))?/);
      const searchMatch = search.match(/[?&]jam=([a-zA-Z0-9_-]+)/);
      const jamId = (hashMatch && hashMatch[1]) || (searchMatch && searchMatch[1]) || localStorage.getItem('vynity_active_jam_id');
      const clientMode = localStorage.getItem('vynity_jam_audio_mode') || 'listen';

      if (jamId) {
        fetch('/api/jam/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jamId,
            deviceId,
            userName,
            mode: clientMode,
            avatarUrl: user?.avatarUrl || null,
          }),
        })
          .then((r) => {
            if (r.status === 404) {
              try {
                localStorage.removeItem('vynity_active_jam_id');
                localStorage.removeItem('vynity_active_jam_is_host');
              } catch {}
              setIsJamActive(false);
              setActiveJamRoom(null);
              return null;
            }
            return r.ok ? r.json() : null;
          })
          .then((data) => {
            if (data?.session) {
              const sess = data.session;
              setActiveJamRoom(sess);
              setIsJamActive(true);
              setDiscoveredJam(null);
              try {
                localStorage.setItem('vynity_active_jam_id', sess.id);
              } catch {}

              if (typeof data.serverTime === 'number') {
                serverTimeOffsetRef.current = data.serverTime - Date.now();
              }

              const isHost = sess.hostDeviceId === deviceId;
              if (!isHost) {
                try {
                  localStorage.removeItem('vynity_active_jam_is_host');
                } catch {}
                if (sess.currentTrack) {
                  const estNow = Date.now() + serverTimeOffsetRef.current;
                  let livePos = 0;
                  if (sess.isPlaying) {
                    const startedAt = typeof sess.startedAt === 'number'
                      ? sess.startedAt
                      : (sess.timestamp ? (sess.timestamp - (sess.position || 0) * 1000) : estNow);
                    livePos = Math.max(0, (estNow - startedAt) / 1000);
                  } else {
                    livePos = typeof sess.position === 'number' ? sess.position : 0;
                  }
                  playTrack(
                    sess.currentTrack,
                    sess.contextTracks || sess.queue || [],
                    sess.contextName || `${sess.hostName || 'Host'}'s Jam`,
                    livePos,
                    true
                  );
                }
              }
            }
          })
          .catch(() => {});
      }
    };

    checkHashJam();
    window.addEventListener('hashchange', checkHashJam);
    return () => window.removeEventListener('hashchange', checkHashJam);
  }, [deviceId, userName, playTrack, user?.avatarUrl]);

  // ── User Profile Hash Listener (#user=username) ──
  useEffect(() => {
    const checkHashUser = () => {
      const hash = window.location.hash || '';
      const match = hash.match(/#user=([^&]+)/);
      if (match && match[1]) {
        const uname = decodeURIComponent(match[1]).trim();
        if (uname) {
          setSelectedUserId(null);
          setSelectedUsername(uname);
          setCurrentView('user_profile');
        }
      }
    };
    checkHashUser();
    window.addEventListener('hashchange', checkHashUser);
    return () => window.removeEventListener('hashchange', checkHashUser);
  }, []);

  // ── Poll for Active Jams on Network (In-App Discovery Banner) ──
  useEffect(() => {
    if (isJamActive) {
      setDiscoveredJam(null);
      return;
    }

    const pollActiveJams = () => {
      fetch('/api/jam/active')
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.sessions) && data.sessions.length > 0) {
            const candidate = data.sessions.find((s) => s.hostDeviceId !== deviceId);
            if (candidate) {
              setDiscoveredJam(candidate);
            } else {
              setDiscoveredJam(null);
            }
          } else {
            setDiscoveredJam(null);
          }
        })
        .catch(() => {});
    };

    pollActiveJams();
    const interval = setInterval(pollActiveJams, 12000);
    return () => clearInterval(interval);
  }, [isJamActive, deviceId]);

  // ── Jam Action Dispatcher (Controls from Guest or Host) ──
  useEffect(() => {
    const handleJamActionEvent = (e) => {
      const { action, payload } = e.detail || {};
      const jamId = activeJamRoom?.id || (typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null);
      if (!jamId) return;
      fetch('/api/jam/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jamId,
          action,
          deviceId,
          userName,
          ...payload,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.session) {
            setActiveJamRoom(data.session);
            if (Array.isArray(data.session.queue)) {
              setQueue(data.session.queue);
            }
          }
        })
        .catch(() => {});
    };

    window.addEventListener('vynity_jam_action', handleJamActionEvent);
    return () => window.removeEventListener('vynity_jam_action', handleJamActionEvent);
  }, [activeJamRoom?.id, deviceId, userName, setQueue]);

  // ── Real-Time Jam SSE Stream Listener (Sub-second cross-device sync) ──
  useEffect(() => {
    const jamId = activeJamRoom?.id || (typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null);
    if (!isJamActive || !jamId) return;

    let es = null;
    let reconnectTimeout = null;

    const connectSSE = () => {
      try {
        es = new EventSource(`/api/jam/events?id=${encodeURIComponent(jamId)}`);

        es.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (!data) return;

            if (data.type === 'end') {
              setIsJamActive(false);
              setActiveJamRoom(null);
              try {
                localStorage.removeItem('vynity_active_jam_id');
                localStorage.removeItem('vynity_active_jam_is_host');
              } catch {}
              showToast('Jam session ended');
              return;
            }

            if (typeof data.serverTime === 'number') {
              serverTimeOffsetRef.current = data.serverTime - Date.now();
            }

            const sess = data.session;
            if (!sess) return;
            setActiveJamRoom(sess);

            // Instant Shared Queue Sync
            if (Array.isArray(sess.queue)) {
              setQueue(sess.queue);
            }

            // Skip updating local playback if this exact device originated the action/sync,
            // UNLESS it was a room track advancement ('next', 'prev') where server picks authoritative next track!
            if (data.senderDeviceId && data.senderDeviceId === deviceId) {
              if (data.action === 'next' || data.action === 'prev') {
                const curTrackId = currentTrackRef.current?.id;
                if (sess.currentTrack && (!curTrackId || curTrackId !== sess.currentTrack.id)) {
                  playTrack(
                    sess.currentTrack,
                    sess.contextTracks || sess.queue || [],
                    sess.contextName || `${sess.hostName}'s Jam`,
                    0,
                    true
                  );
                }
              }
              return;
            }

            // Calculate exact live position using song start timestamp + calibrated clock offset
            const estNow = Date.now() + serverTimeOffsetRef.current;
            let exactLivePos = 0;
            if (sess.isPlaying) {
              const startedAt = typeof sess.startedAt === 'number'
                ? sess.startedAt
                : (sess.timestamp ? (sess.timestamp - (sess.position || 0) * 1000) : estNow);
              exactLivePos = Math.max(0, (estNow - startedAt) / 1000);
              if (sess.currentTrack?.duration && exactLivePos > sess.currentTrack.duration) {
                exactLivePos = sess.currentTrack.duration;
              }
            } else {
              exactLivePos = typeof sess.position === 'number' ? sess.position : 0;
            }

            // 1. Instant Track Sync
            const curTrackId = currentTrackRef.current?.id;
            if (sess.currentTrack && (!curTrackId || curTrackId !== sess.currentTrack.id)) {
              playTrack(
                sess.currentTrack,
                sess.contextTracks || sess.queue || [],
                sess.contextName || `${sess.hostName}'s Jam`,
                exactLivePos,
                true
              );
              return;
            }

            // 2. Instant Play / Pause Sync
            if (sess.isPlaying !== undefined && sess.isPlaying !== isPlayingRef.current) {
              if (sess.isPlaying) {
                resumeTrack(true, exactLivePos);
              } else {
                pauseTrack(true, exactLivePos);
              }
              return;
            }

            // 3. Precise Drift Correction with Virtual StartedAt
            const curTime = getAudioProgress().currentTime || 0;
            const drift = Math.abs(curTime - exactLivePos);

            if (data.type === 'action' && (data.action === 'seek' || data.action === 'prev')) {
              // Immediate snap on explicit seek/prev action
              seekAudio(exactLivePos, true);
            } else if (sess.isPlaying) {
              // Smooth steady playback: ONLY seek if drift is severe (> 1.8s) to eliminate stutter and buffering!
              if (drift > 1.8) {
                seekAudio(exactLivePos, true);
              }
            } else {
              // Paused: align position if drift > 0.4s
              if (drift > 0.4) {
                seekAudio(exactLivePos, true);
              }
            }
          } catch (err) {
            console.warn('[Jam SSE Parse Error]:', err);
          }
        };

        es.onerror = () => {
          if (es) es.close();
          reconnectTimeout = setTimeout(connectSSE, 2000);
        };
      } catch (e) {
        console.warn('[Jam EventSource failed]:', e);
      }
    };

    connectSSE();

    return () => {
      if (es) es.close();
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [
    isJamActive,
    activeJamRoom?.id,
    deviceId,
    playTrack,
    resumeTrack,
    pauseTrack,
    seekAudio,
    setQueue,
    showToast,
  ]);

  // ── Host Heartbeat to keep server timestamp fresh (ONLY Host Device) ──
  useEffect(() => {
    const jamId = activeJamRoom?.id || (typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_active_jam_id') : null);
    if (!isJamActive || !jamId) return;

    // Strict: only host device can run heartbeat sync!
    const isHostDevice = Boolean(activeJamRoom && activeJamRoom.hostDeviceId === deviceId);
    if (!isHostDevice) return;

    const interval = setInterval(() => {
      const curProgress = getAudioProgress();
      const currentTime = curProgress.currentTime || 0;

      fetch('/api/jam/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jamId,
          deviceId,
          currentTrack: currentTrackRef.current,
          isPlaying: isPlayingRef.current,
          currentTime,
          queue,
          contextTracks: playbackContext?.tracks,
          contextName: playbackContext?.name,
          allowGuestControls: activeJamRoom?.allowGuestControls !== false,
          clientVersion: activeJamRoom?.version || 1,
        }),
      }).catch(() => {});
    }, 4000);

    return () => clearInterval(interval);
  }, [
    isJamActive,
    activeJamRoom?.id,
    activeJamRoom?.hostDeviceId,
    activeJamRoom?.allowGuestControls,
    queue,
    playbackContext,
    deviceId,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem('vynity_is_lyrics_open', String(isLyricsOpen));
      if (isLyricsOpen) {
        window.dispatchEvent(new Event('vynity_lyrics_opened'));
      }
    } catch {}
  }, [isLyricsOpen]);

  useEffect(() => {
    try {
      localStorage.setItem('vynity_is_queue_open', String(isQueueOpen));
    } catch {}
  }, [isQueueOpen]);

  const handleToggleLyrics = () => {
    if (!currentTrack && tracks?.length > 0) {
      playTrack(tracks[0], tracks);
      setIsLyricsOpen(true);
    } else {
      setIsLyricsOpen((p) => !p);
    }
  };

  /* ── Sync with browser Back/Forward (popstate) ── */
  useEffect(() => {
    const handlePopState = () => {
      const loc = parseLocation();
      setIsLyricsOpen(false);
      setCurrentView(loc.view);
      setSelectedPlaylistId(loc.pid);
      setSelectedArtist(loc.artist);
      setSelectedAlbum(loc.album);
      setSelectedArtistId(loc.artistId);
      setSelectedUserId(loc.userId);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  /* ── Auto-play shared song link on launch ── */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const trackId = urlParams.get('track') || hashParams.get('track');
      const trackTitle = urlParams.get('title') || hashParams.get('title');
      const trackArtist = urlParams.get('artist') || hashParams.get('artist');
      const trackCover = urlParams.get('cover') || hashParams.get('cover');

      if (trackId && (trackTitle || trackArtist)) {
        const sharedTrack = {
          id: trackId,
          title: trackTitle || 'Shared Song',
          artist: trackArtist || 'Artist',
          cover: trackCover || null,
          source: trackId.startsWith('audiomack-')
            ? 'audiomack'
            : trackId.startsWith('audius-')
            ? 'audius'
            : 'youtube',
          isFullLength: true,
        };
        // Clean up URL without triggering re-render
        window.history.replaceState({}, document.title, window.location.pathname);
        playTrack(sharedTrack);
        showToast(`Playing shared song: "${sharedTrack.title}"`);
      }
    } catch {}
  }, []);

  /* ── Navigation Helper ── */
  const go = (view, pid = null, artist = null, album = null, artistId = null, userId = null) => {
    // When navigating to any main screen (especially settings), close full-screen lyrics
    setIsLyricsOpen(false);
    setCurrentView(view);
    setSelectedPlaylistId(pid);
    setSelectedArtist(artist);
    setSelectedAlbum(album);
    setSelectedArtistId(artistId);
    setSelectedUserId(userId);

    const newPath = buildPath(view, pid, artist, album, userId);
    try {
      if (typeof window !== 'undefined' && window.location.pathname !== newPath) {
        window.history.pushState({}, '', newPath);
      }
    } catch {}

    setHistory((prev) => {
      const cut = prev.slice(0, hIdx + 1);
      return [...cut, { view, pid, artist, album, artistId, userId }];
    });
    setHIdx((i) => i + 1);
  };

  const goBack = () => {
    if (hIdx <= 0) return;
    const t = history[hIdx - 1];
    setHIdx((i) => i - 1);
    setIsLyricsOpen(false);
    setCurrentView(t.view);
    setSelectedPlaylistId(t.pid);
    setSelectedArtist(t.artist);
    setSelectedAlbum(t.album || null);
    setSelectedArtistId(t.artistId || null);
    setSelectedUserId(t.userId || null);
    try {
      window.history.replaceState({}, '', buildPath(t.view, t.pid, t.artist, t.album, t.userId));
    } catch {}
  };

  const goFwd = () => {
    if (hIdx >= history.length - 1) return;
    const t = history[hIdx + 1];
    setHIdx((i) => i + 1);
    setIsLyricsOpen(false);
    setCurrentView(t.view);
    setSelectedPlaylistId(t.pid);
    setSelectedArtist(t.artist);
    setSelectedAlbum(t.album || null);
    setSelectedArtistId(t.artistId || null);
    setSelectedUserId(t.userId || null);
    try {
      window.history.replaceState({}, '', buildPath(t.view, t.pid, t.artist, t.album, t.userId));
    } catch {}
  };

  // Broadcast live listening presence for public profile view
  useEffect(() => {
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;
    if (!token) return;

    fetch('/api/user/presence', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        track: isPlaying && currentTrack ? currentTrack : null,
      }),
    }).catch(() => {});
  }, [currentTrack?.id, isPlaying]);

  /* ── Keyboard Shortcuts ── */
  useEffect(() => {
    const onKey = (e) => {
      // Don't intercept when user is typing in inputs or textareas
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable) return;

      // Space = Play / Pause
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      }
      // L = Toggle Full-Screen Lyrics
      else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleToggleLyrics();
      }
      // Q = Toggle Queue Drawer
      else if (e.key === 'q' || e.key === 'Q') {
        e.preventDefault();
        setIsQueueOpen((p) => !p);
      }
      // Left Arrow = Seek backward 5 seconds
      else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekRelative(-5);
      }
      // Right Arrow = Seek forward 5 seconds
      else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekRelative(5);
      }
      // J = Previous song
      else if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        prevTrack();
      }
      // K = Next song
      else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        nextTrack();
      }
      // M = Mute
      else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, handleToggleLyrics, toggleMute, nextTrack, prevTrack, seekRelative]);

  // ── Dynamic Page Title & Meta Tags for Browser Tabs & Client-Side SEO ──
  useEffect(() => {
    let title = 'Vynity';
    let description = 'Ad-free music streaming and personal library. Build your own home with your favorite artists, playlists, and lyrics on Vynity.';

    if (currentView === 'artist' && selectedArtist) {
      title = `${selectedArtist} — Vynity`;
      description = `Listen to ${selectedArtist} ad-free on Vynity. Explore discography, top tracks, and albums.`;
    } else if (currentView === 'album' && selectedAlbum?.name) {
      title = `${selectedAlbum.name} — Vynity`;
      description = `Listen to ${selectedAlbum.name}${selectedAlbum.artist ? ` by ${selectedAlbum.artist}` : ''} ad-free on Vynity.`;
    } else if (currentView === 'search') {
      title = 'Search — Vynity';
      description = 'Search artists, albums, and tracks ad-free on Vynity.';
    } else if (currentView === 'settings') {
      title = 'Settings — Vynity';
    } else if (currentView === 'library') {
      title = 'Your Library — Vynity';
    } else if (currentTrack?.title && isPlaying) {
      title = `${currentTrack.title} · ${currentTrack.artist} — Vynity`;
    }

    document.title = title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', description);
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', title);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', description);
  }, [currentView, selectedArtist, selectedAlbum, currentTrack, isPlaying]);

  return (
    <div className="relative flex flex-col h-screen w-screen overflow-hidden select-none bg-[#000000] text-white">
      
      {/* ── Main Layout: Clean Floating Islands ── */}
      <div className="relative flex flex-1 gap-2 p-2 pb-[140px] md:pb-[88px] overflow-hidden min-h-0">
        
        {/* Left: Minimal Clean Sidebar */}
        <Sidebar
          currentView={currentView}
          selectedPlaylistId={selectedPlaylistId}
          onNavigate={go}
          onOpenCreate={() => setIsCreateOpen(true)}
          onOpenImport={() => setIsSpotifyImportOpen(true)}
          onOpenArtistStudio={() => setIsArtistStudioOpen(true)}
        />

        {/* Center: Main Content Island */}
        <div className="flex-1 flex flex-col bg-[#0c0d10] rounded-xl overflow-hidden min-w-0 relative border border-white/[0.04]">
          
          {/* Active Jam Discovery Banner */}
          {discoveredJam && !isJamActive && (
            <div className="bg-gradient-to-r from-[#1ed760]/20 via-[#1ed760]/10 to-transparent border-b border-[#1ed760]/30 px-3.5 py-2 flex items-center justify-between text-xs text-white flex-shrink-0 animate-fade-in select-none">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#1ed760] animate-pulse flex-shrink-0" />
                <span className="truncate">
                  Live Jam in progress: <strong className="text-white">@{discoveredJam.hostName}'s Jam</strong>
                  <span className="text-neutral-400 ml-1.5 hidden sm:inline">({discoveredJam.members?.length || 1} listening)</span>
                </span>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                <button
                  type="button"
                  onClick={() => {
                    window.location.hash = `#jam=${discoveredJam.id}`;
                    setDiscoveredJam(null);
                  }}
                  className="px-3 py-1 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black font-bold text-[11px] shadow-md transition-all active:scale-95 cursor-pointer"
                >
                  Join Jam
                </button>
                <button
                  type="button"
                  onClick={() => setDiscoveredJam(null)}
                  className="p-1 rounded-full text-neutral-400 hover:text-white transition-colors cursor-pointer"
                  title="Dismiss banner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Clean Header */}
          <MainHeader
            currentView={currentView}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            canBack={hIdx > 0}
            canFwd={hIdx < history.length - 1}
            onBack={goBack}
            onFwd={goFwd}
            onNavigate={go}
            onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
            onOpenSettings={() => go('settings')}
          />

          {/* Scrollable View Container */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            <ErrorBoundary>
              {currentView === 'home' && (
                <HomeView
                  onSelectTrackForPlaylist={setTrackForPlaylist}
                  onNavigate={go}
                  onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
                />
              )}
              {currentView === 'search' && (
                <SearchView
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                  onSelectTrackForPlaylist={setTrackForPlaylist}
                  onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
                  onNavigate={go}
                  onSelectAlbum={(albumId) => go('album', null, null, albumId)}
                  onSelectPlaylist={(pid) => go('playlist', pid)}
                />
              )}
              {currentView === 'library' && (
                <LibraryView
                  onSelectPlaylist={(id) => go('playlist', id)}
                  onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
                  onOpenCreate={() => setIsCreateOpen(true)}
                  onOpenImport={() => setIsSpotifyImportOpen(true)}
                  onOpenStudio={() => setIsArtistStudioOpen(true)}
                />
              )}
              {currentView === 'user_profile' && (
                <UserProfileView
                  targetUserId={selectedUserId}
                  targetUsername={selectedUsername}
                  onBack={goBack}
                  onSelectPlaylist={(id) => go('playlist', id)}
                  onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
                />
              )}
              {currentView === 'playlist' && (
                <PlaylistView
                  playlistId={selectedPlaylistId}
                  onGoSearch={() => go('search')}
                  onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
                />
              )}
              {currentView === 'artist' && (
                <ArtistProfileView
                  artistName={selectedArtist}
                  artistId={selectedArtistId}
                  onBack={goBack}
                  onSelectAlbum={(alb) => go('album', null, null, alb)}
                />
              )}
              {currentView === 'album' && (
                <AlbumView
                  album={selectedAlbum}
                  onBack={goBack}
                  onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
                />
              )}
              {currentView === 'settings' && (
                <SettingsView
                  onNavigate={go}
                />
              )}
            </ErrorBoundary>
          </div>
        </div>

        {/* Right: Docked Queue Panel (Pushes main content over so nothing is covered or cut off!) */}
        {isQueueOpen && !isLyricsOpen && (
          <QueueDrawer
            isOpen={isQueueOpen}
            onClose={() => setIsQueueOpen(false)}
            isDocked={true}
            onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
            isJamActive={isJamActive}
            setIsJamActive={setIsJamActive}
            activeJamRoom={activeJamRoom}
            setActiveJamRoom={setActiveJamRoom}
            deviceId={deviceId}
            userName={userName}
          />
        )}
      </div>

      {/* ── Mobile Bottom Navigation Bar (Spotify Mobile Parity) ── */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-[#000000]/95 backdrop-blur-md border-t border-white/[0.08] flex items-center justify-around z-30 text-neutral-400 select-none pb-safe">
        <button
          onClick={() => go('home')}
          className={`flex flex-col items-center gap-1 transition-colors cursor-pointer py-1 ${
            currentView === 'home' ? 'text-white' : 'text-[#a7a7a7] hover:text-white'
          }`}
        >
          <Home className={`w-5 h-5 ${currentView === 'home' ? 'fill-white stroke-white' : ''}`} />
          <span className="text-[10px] font-semibold tracking-tight">Home</span>
        </button>
        <button
          onClick={() => go('search')}
          className={`flex flex-col items-center gap-1 transition-colors cursor-pointer py-1 ${
            currentView === 'search' ? 'text-white' : 'text-[#a7a7a7] hover:text-white'
          }`}
        >
          <Search className={`w-5 h-5 ${currentView === 'search' ? 'stroke-[2.5]' : ''}`} />
          <span className="text-[10px] font-semibold tracking-tight">Search</span>
        </button>
        <button
          onClick={() => go('library')}
          className={`flex flex-col items-center gap-1 transition-colors cursor-pointer py-1 ${
            currentView === 'library' ? 'text-white' : 'text-[#a7a7a7] hover:text-white'
          }`}
        >
          <Library className={`w-5 h-5 ${currentView === 'library' ? 'text-white stroke-[2.5]' : ''}`} />
          <span className="text-[10px] font-semibold tracking-tight">Your Library</span>
        </button>
      </nav>

      {/* ── Spotipod Simple Player Bar (Mini Player on Mobile, Full Bar on Desktop) ── */}
      <PlayerBar
        onToggleLyrics={handleToggleLyrics}
        isLyricsOpen={isLyricsOpen}
        isQueueOpen={isQueueOpen}
        onToggleQueue={() => setIsQueueOpen((p) => !p)}
        onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
        isJamActive={isJamActive}
        isGuestControlLocked={isGuestControlLocked}
        jamHostName={jamHostName}
        onOpenMobilePlayer={() => setIsMobilePlayerOpen(true)}
      />

      {/* ── Mobile Spotify-Authentic Fullscreen Now Playing Screen ── */}
      <MobileNowPlayingModal
        isOpen={isMobilePlayerOpen}
        onClose={() => setIsMobilePlayerOpen(false)}
        onOpenLyrics={() => {
          setOpenedLyricsFromMobilePlayer(true);
          setIsMobilePlayerOpen(false);
          setIsLyricsOpen(true);
        }}
        onOpenQueue={() => {
          setIsMobilePlayerOpen(false);
          setIsQueueOpen(true);
        }}
        onNavigateArtist={(artist, artistId) => {
          setIsMobilePlayerOpen(false);
          go('artist', null, artist, null, artistId);
        }}
        isJamActive={isJamActive}
        isGuestControlLocked={isGuestControlLocked}
        jamHostName={jamHostName}
      />

      {/* ── Engaging & Simple Lyrics Stage (No AI Bubbles) ── */}
      {isLyricsOpen && (
        <CinematicLyricsStage
          isOpen={isLyricsOpen}
          onClose={() => {
            setIsLyricsOpen(false);
            if (openedLyricsFromMobilePlayer) {
              setOpenedLyricsFromMobilePlayer(false);
              setIsMobilePlayerOpen(true);
            }
          }}
          isQueueOpen={isQueueOpen}
          onCloseQueue={() => setIsQueueOpen(false)}
          onNavigateArtist={(artist, artistId) => go('artist', null, artist, null, artistId)}
          isJamActive={isJamActive}
          setIsJamActive={setIsJamActive}
          activeJamRoom={activeJamRoom}
          setActiveJamRoom={setActiveJamRoom}
          deviceId={deviceId}
          userName={userName}
        />
      )}

      {/* ── Modals & Notifications ── */}
      <CreatePlaylistModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onCreated={(id) => go('playlist', id)}
      />

      <SpotifyImportModal
        isOpen={isSpotifyImportOpen}
        onClose={() => setIsSpotifyImportOpen(false)}
        onImported={(id) => go('playlist', id)}
      />

      <ArtistStudioModal
        isOpen={isArtistStudioOpen}
        onClose={() => setIsArtistStudioOpen(false)}
        onTrackPublished={(track) => {
          if (track) playTrack(track);
        }}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={closeAuthModal}
        initialMode={authModalMode}
        onOpenImport={() => setIsSpotifyImportOpen(true)}
      />



      <Toast />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <PlaylistProvider>
          <AudioProvider>
            <AppContent />
          </AudioProvider>
        </PlaylistProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
