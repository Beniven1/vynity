import React, { useEffect, useState, useRef, useCallback, useMemo, memo } from 'react';
import {
  X,
  Loader2,
  Music,
  Mic2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useAudio, subscribeAudioProgress, getAudioProgress } from '../context/AudioContext';
import { synthesizeSyncedLines } from '../services/lyricsService';
import { computeLineBoundaries, generateWordTimings } from '../services/boundaryService';
import QueueDrawer from './QueueDrawer';
import TrackMenu from './TrackMenu';

const coverColorCache = new Map();

// ── Unified Apple Music-Grade Lyric Line (Hardware-Accelerated Scale, Elevate, & 120fps Word Karaoke) ──
const LyricLine = memo(function LyricLine({
  line,
  idx,
  activeLineIdx,
  nextLineTime,
  songDuration,
  isPlaying,
  isSingMode,
  onSeek,
}) {
  const isActive = idx === activeLineIdx;
  const isPast = idx < activeLineIdx;
  const isFuture = idx > activeLineIdx;
  const isInstrumental = !line.text || line.text.trim() === '♪';

  const wordRefs = useRef([]);
  const wordWrapperRefs = useRef([]);

  const lineWords = useMemo(() => {
    if (isInstrumental) return [];
    const rawWords =
      line.words && line.words.length > 0
        ? line.words
        : generateWordTimings(line.text, line.time, nextLineTime || line.time + 3.0, songDuration || 200);

    return rawWords.map((w, wIdx) => {
      const prev = rawWords[wIdx - 1];
      const start = prev ? Math.max(w.time, prev.endTime || prev.time + 0.04) : w.time;
      const end = Math.max(start + 0.08, w.endTime || start + (w.duration || 0.25));
      return {
        ...w,
        start,
        end,
        duration: Math.max(0.08, end - start),
      };
    });
  }, [line, nextLineTime, songDuration, isInstrumental]);

  // Synchronous initial state + 120fps frame extrapolation on the active line with Apple Music-style word lift
  useEffect(() => {
    if (!isActive || !isSingMode || isInstrumental || lineWords.length === 0) {
      // Instantly set clip-path & reset word baseline for past / future lines
      lineWords.forEach((w, i) => {
        const el = wordRefs.current[i];
        const wrap = wordWrapperRefs.current[i];
        if (wrap) {
          wrap.style.transform = 'translateY(0px)';
        }
        if (el) {
          if (isPast) {
            el.style.clipPath = 'inset(0 0% 0 0)';
            el.style.webkitClipPath = 'inset(0 0% 0 0)';
          } else {
            el.style.clipPath = 'inset(0 100% 0 0)';
            el.style.webkitClipPath = 'inset(0 100% 0 0)';
          }
        }
      });
      return;
    }

    let animId = null;
    const initialProg = getAudioProgress();
    let lastAudioTime = initialProg.currentTime || 0;
    let lastEventPerf = performance.now();
    let isTracking = true;

    const unsubscribe = subscribeAudioProgress((time) => {
      lastAudioTime = time;
      lastEventPerf = performance.now();
    });

    const renderFrame = () => {
      if (!isTracking) return;

      const now = performance.now();
      const elapsed = isPlaying ? Math.min(0.35, Math.max(0, (now - lastEventPerf) / 1000)) : 0;
      const curTime = lastAudioTime + elapsed;

      for (let i = 0; i < lineWords.length; i++) {
        const w = lineWords[i];
        const el = wordRefs.current[i];
        const wrap = wordWrapperRefs.current[i];

        if (curTime <= w.start) {
          // Unsung word: sits flat at baseline in translucent gray
          if (el) {
            el.style.clipPath = 'inset(0 100% 0 0)';
            el.style.webkitClipPath = 'inset(0 100% 0 0)';
          }
          if (wrap) {
            wrap.style.transform = 'translateY(0px)';
          }
        } else if (curTime >= w.end) {
          // Fully sung word: elevated -4px in pure radiant white
          if (el) {
            el.style.clipPath = 'inset(0 0% 0 0)';
            el.style.webkitClipPath = 'inset(0 0% 0 0)';
          }
          if (wrap) {
            wrap.style.transform = 'translateY(-4px)';
          }
        } else {
          // Actively being sung: rises up from 0px to -4px as it fills!
          const ratio = Math.min(1, Math.max(0, (curTime - w.start) / w.duration));
          const progress = ratio * 100;
          const rightInset = (100 - progress).toFixed(2);
          const lift = -4 * Math.sin((ratio * Math.PI) / 2);

          if (el) {
            el.style.clipPath = `inset(0 ${rightInset}% 0 0)`;
            el.style.webkitClipPath = `inset(0 ${rightInset}% 0 0)`;
          }
          if (wrap) {
            wrap.style.transform = `translateY(${lift.toFixed(2)}px)`;
          }
        }
      }

      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);

    return () => {
      isTracking = false;
      if (animId) cancelAnimationFrame(animId);
      unsubscribe();
      // Reset word lift when line finishes or unmounts so past lines gracefully settle
      lineWords.forEach((_, i) => {
        const wrap = wordWrapperRefs.current[i];
        if (wrap) wrap.style.transform = 'translateY(0px)';
      });
    };
  }, [isActive, isSingMode, isPast, isPlaying, isInstrumental, lineWords]);

  return (
    <div
      onClick={() => onSeek(line.time, idx)}
      className={`cursor-pointer select-none py-2.5 sm:py-3.5 leading-snug tracking-tight transform-gpu origin-left transition-all duration-500 ease-out ${
        isActive
          ? 'text-white text-2xl sm:text-3xl md:text-4xl font-black opacity-100 scale-[1.06] -translate-y-1.5 drop-shadow-2xl z-10'
          : isPast
          ? 'text-white/35 hover:text-white/75 text-xl sm:text-2xl md:text-3xl font-bold opacity-35 hover:opacity-85 scale-100 translate-y-0 filter blur-[0.4px] hover:blur-none'
          : 'text-white/30 hover:text-white/70 text-xl sm:text-2xl md:text-3xl font-bold opacity-30 hover:opacity-80 scale-100 translate-y-0'
      }`}
    >
      {isInstrumental ? (
        <span className="inline-flex items-center text-xl text-white/30">♪</span>
      ) : isSingMode ? (
        <div className="flex flex-wrap items-baseline leading-snug tracking-tight">
          {lineWords.map((w, wIdx) => (
            <span
              key={wIdx}
              ref={(el) => (wordWrapperRefs.current[wIdx] = el)}
              onClick={(e) => {
                e.stopPropagation();
                onSeek(w.time, idx);
              }}
              className="relative inline-block select-none cursor-pointer mr-2.5 my-0.5 transform-gpu will-change-transform transition-transform duration-100 ease-out"
            >
              {/* Base layer: Unfilled translucent white */}
              <span className="text-white/30 font-extrabold select-none">
                {w.text}
              </span>
              {/* Top layer: Hardware-clipped radiant white overlay */}
              <span
                ref={(el) => (wordRefs.current[wIdx] = el)}
                className="absolute inset-0 text-white font-black select-none pointer-events-none will-change-[clip-path]"
                style={{
                  clipPath: isPast ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)',
                  WebkitClipPath: isPast ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)',
                }}
              >
                {w.text}
              </span>
            </span>
          ))}
        </div>
      ) : (
        <span>{line.text}</span>
      )}
    </div>
  );
});

export default function CinematicLyricsStage({
  isOpen,
  onClose,
  isQueueOpen = false,
  onCloseQueue,
  onNavigateArtist,
  isJamActive = false,
  setIsJamActive,
  activeJamRoom = null,
  setActiveJamRoom,
  deviceId = null,
  userName = null,
}) {
  const {
    currentTrack,
    currentLyrics,
    isPlaying,
    isLoading,
    togglePlay,
    nextTrack,
    prevTrack,
    seekAudio,
  } = useAudio();

  const [mobileProgress, setMobileProgress] = useState(0);
  const [mobileDuration, setMobileDuration] = useState(0);

  useEffect(() => {
    const unsub = subscribeAudioProgress((cur, dur) => {
      setMobileProgress(cur);
      setMobileDuration(dur || currentTrack?.duration || 0);
    });
    return () => unsub();
  }, [currentTrack]);

  const [activeLineIdx, setActiveLineIdx] = useState(-1);
  const activeLineRef = useRef(-1);
  const lineRefs = useRef({});
  const scrollContainerRef = useRef(null);
  const isUserScrollingRef = useRef(false);
  const scrollTimeoutRef = useRef(null);

  // Karaoke Sing Mode (Persisted in localStorage)
  const [isSingMode, setIsSingMode] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('vynity_sing_mode') === 'true';
    } catch {
      return false;
    }
  });

  const { isSynced, syncedLines, plainLyrics, isLoading: isLyricsLoading } = currentLyrics || {};

  // Authentic Dynamic Provider Tags
  const lyricsProvider = useMemo(() => {
    if (currentLyrics?.provider) return currentLyrics.provider;
    if (currentTrack?.file) return 'Whisper AI (Local)';
    return 'LRCLIB';
  }, [currentLyrics, currentTrack]);

  const musicProvider = useMemo(() => {
    if (currentTrack?.file || currentTrack?.isLocalFile) return 'Local Audio';
    if (currentTrack?.scUrl || currentTrack?.source === 'soundcloud') return 'SoundCloud';
    if (currentTrack?.url && currentTrack.url.startsWith('/audio/')) return 'Vynity Master Audio';
    if (currentTrack?.preview && !currentTrack?.videoId) return 'Deezer';
    return 'YouTube';
  }, [currentTrack]);

  // Contiguous syllable boundaries
  const activeLines = useMemo(() => {
    let raw = [];
    if (isSynced && syncedLines && syncedLines.length > 0) {
      raw = computeLineBoundaries(syncedLines, currentTrack?.duration || 200);
    } else if (plainLyrics && typeof plainLyrics === 'string') {
      const syn = synthesizeSyncedLines(plainLyrics, currentTrack?.duration || 200);
      raw = computeLineBoundaries(syn, currentTrack?.duration || 200);
    }
    return raw;
  }, [isSynced, syncedLines, plainLyrics, currentTrack?.duration]);

  // Compositor-level Smooth Centering (Zero layout reflows, zero getBoundingClientRect)
  const scrollToLine = useCallback((idx) => {
    if (idx < 0) return;
    const elem = lineRefs.current[idx];
    if (elem && !isUserScrollingRef.current) {
      elem.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }
  }, []);

  const handleUserScrollIntent = () => {
    isUserScrollingRef.current = true;
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    scrollTimeoutRef.current = setTimeout(() => {
      isUserScrollingRef.current = false;
      scrollToLine(activeLineRef.current);
    }, 3000);
  };

  const lastKnownAudioTimeRef = useRef(0);

  // Single subscription for active line tracking (Only changes once every 2-4 seconds!)
  useEffect(() => {
    if (!isOpen || activeLines.length === 0) return;

    const unsubscribe = subscribeAudioProgress((time) => {
      lastKnownAudioTimeRef.current = time;

      let foundIndex = -1;
      for (let i = 0; i < activeLines.length; i++) {
        // Line anticipation: activate ~180ms before the first syllable so the line expands and moves up BEFORE the vocals start!
        if (time >= activeLines[i].time - 0.18) {
          foundIndex = i;
        } else {
          break;
        }
      }

      if (foundIndex !== activeLineRef.current) {
        activeLineRef.current = foundIndex;
        setActiveLineIdx(foundIndex);
        scrollToLine(foundIndex);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [isOpen, activeLines, scrollToLine]);

  // Center immediately on open or song change
  useEffect(() => {
    if (isOpen && activeLines.length > 0) {
      const prog = getAudioProgress();
      const curTime = prog.currentTime || 0;
      let foundIndex = -1;
      for (let i = 0; i < activeLines.length; i++) {
        if (curTime >= activeLines[i].time - 0.18) {
          foundIndex = i;
        } else {
          break;
        }
      }
      if (foundIndex >= 0) {
        activeLineRef.current = foundIndex;
        setActiveLineIdx(foundIndex);
      }
      const timer = setTimeout(() => {
        scrollToLine(activeLineRef.current);
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isOpen, activeLines, scrollToLine]);

  // Keyboard shortcut: close on Escape
  useEffect(() => {
    const handleKey = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  // Solid artwork tone extraction with memory cache
  const [extractedColor, setExtractedColor] = useState(() => {
    if (currentTrack?.title && /loverboy/i.test(currentTrack.title)) {
      return 'rgb(68, 62, 82)';
    }
    return (currentTrack?.cover && coverColorCache.get(currentTrack.cover)) || null;
  });

  useEffect(() => {
    if (!currentTrack?.cover) return;
    if (/loverboy/i.test(currentTrack.title || '')) {
      const tone = 'rgb(68, 62, 82)';
      coverColorCache.set(currentTrack.cover, tone);
      setExtractedColor(tone);
      return;
    }
    if (coverColorCache.has(currentTrack.cover)) {
      setExtractedColor(coverColorCache.get(currentTrack.cover));
      return;
    }

    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let rSum = 0, gSum = 0, bSum = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const lum = (r + g + b) / 765;
          if (lum > 0.08 && lum < 0.92) {
            rSum += r;
            gSum += g;
            bSum += b;
            count++;
          }
        }
        if (count > 0) {
          const factor = 0.45;
          const solidTone = `rgb(${Math.max(20, Math.round((rSum / count) * factor))}, ${Math.max(18, Math.round((gSum / count) * factor))}, ${Math.max(26, Math.round((bSum / count) * factor))})`;
          coverColorCache.set(currentTrack.cover, solidTone);
          setExtractedColor(solidTone);
        }
      } catch {}
    };
    img.src = currentTrack.cover;
  }, [currentTrack?.cover, currentTrack?.title]);

  const stageColor = useMemo(() => {
    return extractedColor || '#141419';
  }, [extractedColor]);

  const handleSeekToLine = (time, idx) => {
    activeLineRef.current = idx;
    setActiveLineIdx(idx);
    seekAudio(time);
    scrollToLine(idx);
  };

  // Critical Gate: Never render when closed!
  if (!isOpen) return null;

  return (
    <div className="fixed inset-x-0 top-0 bottom-0 md:bottom-[80px] z-50 flex select-none bg-[#000000] text-white animate-fade-in overflow-hidden p-0 sm:p-2 sm:pb-0 gap-2">
      {/* ── Main Lyrics Island with Solid Color (Hardware-Accelerated Compositor) ── */}
      <div
        className="flex-1 flex flex-col justify-between h-full min-w-0 rounded-none sm:rounded-xl border-0 sm:border border-white/[0.06] p-5 sm:p-7 overflow-hidden relative shadow-2xl transition-colors duration-700 ease-in-out transform-gpu"
        style={{ backgroundColor: stageColor }}
      >
        {/* Top Bar: Song Info | Sing Mode Toggle | Close */}
        <div className="w-full max-w-4xl mx-auto flex items-center justify-between z-40 flex-shrink-0 gap-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] sm:pt-0">
          {/* Left: Track Meta */}
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={currentTrack.cover}
              alt={currentTrack.title}
              className="w-11 h-11 rounded-lg object-cover shadow-lg border border-white/10 flex-shrink-0"
            />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate max-w-[130px] sm:max-w-xs">
                {currentTrack.title}
              </h2>
              <p className="text-xs text-neutral-400 truncate max-w-[130px] sm:max-w-xs mt-0.5">
                {currentTrack.artist}
              </p>
            </div>
            <TrackMenu
              track={currentTrack}
              onNavigateArtist={onNavigateArtist}
              align="left"
            />
          </div>

          {/* Right: Sing Mode Toggle & Close Button */}
          <div className="flex items-center gap-2.5 flex-shrink-0">
            {/* Sing / Karaoke Toggle (Apple Music Sing Style) */}
            <button
              onClick={() => {
                const next = !isSingMode;
                setIsSingMode(next);
                try {
                  localStorage.setItem('vynity_sing_mode', String(next));
                } catch {}
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all duration-200 cursor-pointer ${
                isSingMode
                  ? 'bg-white hover:bg-neutral-200 text-black shadow-lg scale-105'
                  : 'bg-white/10 hover:bg-white/20 text-neutral-300 hover:text-white border border-white/10'
              }`}
              title={isSingMode ? 'Sing mode enabled (Karaoke word fill on)' : 'Enable Sing mode (Karaoke word fill)'}
            >
              <Mic2 className={`w-3.5 h-3.5 ${isSingMode ? 'text-black stroke-[2.5]' : 'text-neutral-400'}`} />
              <span>Sing</span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white transition-colors border border-white/5 flex-shrink-0 cursor-pointer"
              title="Close lyrics (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center Stage: Jelly-Smooth 60/120fps Lyrics Stream */}
        <div
          className="w-full max-w-3xl mx-auto flex-1 flex flex-col justify-center min-h-0 overflow-hidden relative my-auto"
          style={{
            WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 15%, black 85%, transparent 100%)',
            maskImage: 'linear-gradient(to bottom, transparent 0%, black 15%, black 85%, transparent 100%)',
          }}
        >
          <div
            ref={scrollContainerRef}
            onWheel={handleUserScrollIntent}
            onTouchMove={handleUserScrollIntent}
            className="space-y-6 overflow-y-auto h-full scrollbar-none text-left px-6 sm:px-12 scroll-smooth transform-gpu will-change-scroll"
            style={{ paddingTop: '42vh', paddingBottom: '42vh' }}
          >
            {isLyricsLoading ? (
              <div className="flex flex-col items-center justify-center py-24 text-neutral-400 gap-3 text-center">
                <Loader2 className="w-8 h-8 animate-spin text-white" />
                <p className="text-sm font-medium text-neutral-400">Loading lyrics...</p>
              </div>
            ) : activeLines.length > 0 ? (
              <>
                {activeLines.map((line, idx) => (
                  <div
                    key={`${idx}-${line.time}`}
                    ref={(el) => (lineRefs.current[idx] = el)}
                  >
                    <LyricLine
                      line={line}
                      idx={idx}
                      activeLineIdx={activeLineIdx}
                      nextLineTime={activeLines[idx + 1]?.time}
                      songDuration={currentTrack?.duration}
                      isPlaying={isPlaying}
                      isSingMode={isSingMode}
                      onSeek={handleSeekToLine}
                    />
                  </div>
                ))}

                {/* Transparent Dynamic Provider Credits */}
                <div className="pt-20 pb-10 text-left space-y-1">
                  <p className="text-xs text-white/50 font-medium tracking-tight">
                    Lyrics provided by {lyricsProvider}
                  </p>
                  <p className="text-xs text-white/35 font-normal tracking-tight">
                    Music provided by {musicProvider}
                  </p>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center py-24 text-neutral-500 gap-3 text-center">
                <Music className="w-12 h-12 text-neutral-600 stroke-[1.5]" />
                <p className="text-lg font-semibold text-neutral-300">
                  Lyrics aren't available for this track
                </p>
                <p className="text-xs text-neutral-500">
                  Playing full audio on Vynity
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ── Mobile Floating Translucent Playback Pill ── */}
        <div className="md:hidden fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-4 right-4 z-30 flex flex-col gap-1.5 px-3 py-2 rounded-2xl bg-black/60 backdrop-blur-xl border border-white/10 shadow-2xl animate-fade-in select-none">
          {/* Progress bar line */}
          <div
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const clickX = e.clientX - rect.left;
              const ratio = Math.max(0, Math.min(1, clickX / rect.width));
              if (mobileDuration > 0) {
                seekAudio(ratio * mobileDuration);
              }
            }}
            className="relative w-full h-1.5 bg-white/15 rounded-full overflow-hidden cursor-pointer"
          >
            <div
              className="h-full bg-white rounded-full transition-all duration-100"
              style={{
                width: `${mobileDuration > 0 ? (mobileProgress / mobileDuration) * 100 : 0}%`,
              }}
            />
          </div>

          {/* Controls row */}
          <div className="flex items-center justify-between px-3 pt-0.5">
            <button
              onClick={() => prevTrack()}
              className="p-1.5 text-neutral-300 hover:text-white active:scale-90 transition-transform cursor-pointer"
              title="Previous song"
            >
              <SkipBack className="w-5 h-5 fill-current" />
            </button>

            <button
              onClick={() => togglePlay()}
              className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-lg cursor-pointer"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : isPlaying ? (
                <Pause className="w-5 h-5 fill-black text-black" />
              ) : (
                <Play className="w-5 h-5 fill-black text-black ml-0.5" />
              )}
            </button>

            <button
              onClick={() => nextTrack()}
              className="p-1.5 text-neutral-300 hover:text-white active:scale-90 transition-transform cursor-pointer"
              title="Next song"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>
          </div>
        </div>
      </div>

      {/* ── Right: Docked Queue Drawer alongside Lyrics ── */}
      {isQueueOpen && (
        <QueueDrawer
          isOpen={isQueueOpen}
          onClose={onCloseQueue}
          isDocked={true}
          onNavigateArtist={onNavigateArtist}
          isJamActive={isJamActive}
          setIsJamActive={setIsJamActive}
          activeJamRoom={activeJamRoom}
          setActiveJamRoom={setActiveJamRoom}
          deviceId={deviceId}
          userName={userName}
        />
      )}
    </div>
  );
}
