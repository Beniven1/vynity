import React, { useState, useEffect, useRef, memo } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Mic2,
  Volume2,
  Volume1,
  VolumeX,
  Loader2,
  ListMusic,
  Users,
  Sparkles,
  Dna,
} from 'lucide-react';
import { useAudio, subscribeAudioProgress } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import PlaybackProgress from './PlaybackProgress';
import TrackMenu from './TrackMenu';

const PlayerBar = memo(function PlayerBar({
  onToggleLyrics,
  isLyricsOpen,
  isQueueOpen,
  onToggleQueue,
  onNavigateArtist,
  isJamActive = false,
  isGuestControlLocked = false,
  jamHostName = 'Host',
  onOpenMobilePlayer,
}) {
  const {
    currentTrack,
    isPlaying,
    isLoading,
    isStationMode,
    playbackContext,
    changeDJVibe,
    volume,
    isMuted,
    isShuffle,
    repeatMode,
    togglePlay,
    nextTrack,
    prevTrack,
    changeVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
  } = useAudio();

  const playlistCtx = usePlaylists() || {};
  const showToast = typeof playlistCtx.showToast === 'function' ? playlistCtx.showToast : () => {};

  // Mobile mini-player touch swipe gesture state
  const [touchStartX, setTouchStartX] = useState(null);
  const [touchStartY, setTouchStartY] = useState(null);
  const [swipeDeltaX, setSwipeDeltaX] = useState(0);
  const [swipeDeltaY, setSwipeDeltaY] = useState(0);
  const [isSwipingMini, setIsSwipingMini] = useState(false);

  const handleTogglePlay = () => {
    if (isGuestControlLocked) {
      showToast(`Only ${jamHostName} can control playback (host locked controls)`);
      return;
    }
    togglePlay();
  };

  const handleNext = () => {
    if (isGuestControlLocked) {
      showToast(`Only ${jamHostName} can control playback (host locked controls)`);
      return;
    }
    nextTrack();
  };

  const handlePrev = () => {
    if (isGuestControlLocked) {
      showToast(`Only ${jamHostName} can control playback (host locked controls)`);
      return;
    }
    prevTrack();
  };

  const [volHover, setVolHover] = useState(false);
  const mobileProgressBarRef = useRef(null);

  useEffect(() => {
    return subscribeAudioProgress((currentTime, trackDuration) => {
      const pct = trackDuration > 0 ? (currentTime / trackDuration) * 100 : 0;
      if (mobileProgressBarRef.current) {
        mobileProgressBarRef.current.style.width = `${pct}%`;
      }
    });
  }, []);

  const volumePercent = isMuted ? 0 : volume * 100;
  const VolumeIcon = isMuted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <>
      {/* ── MOBILE: Floating Mini-Player Pill (Spotify Mobile Parity) ── */}
      {currentTrack && (
        <div
          onTouchStart={(e) => {
            if (e.touches && e.touches.length > 0) {
              setTouchStartX(e.touches[0].clientX);
              setTouchStartY(e.touches[0].clientY);
              setSwipeDeltaX(0);
              setSwipeDeltaY(0);
              setIsSwipingMini(true);
            }
          }}
          onTouchMove={(e) => {
            if (touchStartX === null || touchStartY === null || !e.touches || e.touches.length === 0) return;
            const curX = e.touches[0].clientX;
            const curY = e.touches[0].clientY;
            setSwipeDeltaX(curX - touchStartX);
            setSwipeDeltaY(curY - touchStartY);
          }}
          onTouchEnd={() => {
            if (touchStartX === null) return;
            const absX = Math.abs(swipeDeltaX);
            const absY = Math.abs(swipeDeltaY);

            // Drag / swipe up -> expand mobile player
            if (swipeDeltaY < -35 && absX < 60) {
              if (onOpenMobilePlayer) onOpenMobilePlayer();
              else if (onToggleLyrics) onToggleLyrics();
            } else if (absX > 45 && absX > absY) {
              // Horizontal swipe: left = next track, right = prev track
              if (swipeDeltaX < 0) {
                nextTrack();
              } else {
                prevTrack();
              }
            }

            setTouchStartX(null);
            setTouchStartY(null);
            setSwipeDeltaX(0);
            setSwipeDeltaY(0);
            setIsSwipingMini(false);
          }}
          onClick={() => {
            // Ignore click if user was actively swiping
            if (Math.abs(swipeDeltaX) > 10 || Math.abs(swipeDeltaY) > 10) return;
            if (onOpenMobilePlayer) {
              onOpenMobilePlayer();
            } else if (onToggleLyrics) {
              onToggleLyrics();
            }
          }}
          className="md:hidden fixed bottom-[calc(64px+env(safe-area-inset-bottom,0px))] left-2.5 right-2.5 z-40 bg-[#242424] hover:bg-[#282828] rounded-lg shadow-2xl p-2 flex items-center justify-between cursor-pointer border border-white/5 overflow-hidden active:scale-[0.99] touch-pan-y"
        >
          {/* Left: Artwork + Title + Artist (Slides smoothly across on swipe while outer bar stays anchored — Spotify parity) */}
          <div
            style={{
              transform: `translate3d(${isSwipingMini ? swipeDeltaX * 0.75 : 0}px, 0, 0)`,
              opacity: isSwipingMini ? Math.max(0.35, 1 - Math.abs(swipeDeltaX) / 220) : 1,
              transition: isSwipingMini ? 'none' : 'transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.25s ease',
            }}
            className="flex items-center gap-3 min-w-0 flex-1 pr-2 will-change-transform"
          >
            <div className="w-10 h-10 rounded-md overflow-hidden flex-shrink-0 bg-neutral-900 shadow-sm">
              <img
                src={currentTrack.cover}
                alt={currentTrack.title}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-white truncate leading-tight">
                {currentTrack.title}
              </p>
              <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                <p className="text-[11px] text-[#b3b3b3] truncate">
                  {currentTrack.artist}
                </p>
              </div>
            </div>
          </div>

          {/* Right: Connect/Queue Icon + Play/Pause Button */}
          <div className="flex items-center gap-2 flex-shrink-0 pr-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (onToggleQueue) onToggleQueue();
              }}
              className="p-1.5 text-neutral-300 hover:text-white transition-colors"
              title="Queue & Jam"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleTogglePlay();
              }}
              className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-md cursor-pointer"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-black" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-black text-black" />
              ) : (
                <Play className="w-4 h-4 fill-black text-black ml-0.5" />
              )}
            </button>
          </div>

          {/* Thin White Progress Bar Line across the bottom of the card */}
          <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/15">
            <div
              ref={mobileProgressBarRef}
              className="h-full bg-white transition-all duration-100"
              style={{ width: '0%' }}
            />
          </div>
        </div>
      )}

      {/* ── DESKTOP: Classic Spotipod Player Bar ── */}
      <div className="hidden md:flex fixed bottom-0 left-0 right-0 z-[80] flex-col">
        <footer className="w-full h-20 bg-[#000000] border-0 px-4 sm:px-6 flex items-center justify-between select-none shadow-2xl">
        
        {/* ── LEFT: Now Playing Info (Track Cover, Title, Artist) ── */}
        <div className="w-[30%] max-w-[280px] min-w-0 flex items-center gap-3">
          {currentTrack ? (
            <>
              <div
                onClick={onToggleLyrics}
                className="w-14 h-14 min-w-[56px] min-h-[56px] max-w-[56px] max-h-[56px] rounded-md overflow-hidden flex-shrink-0 cursor-pointer shadow-md bg-neutral-900 border border-white/10 hover:opacity-90 transition-opacity"
                style={{ width: '56px', height: '56px', minWidth: '56px', minHeight: '56px', maxWidth: '56px', maxHeight: '56px' }}
                title="Open lyrics view"
              >
                <img
                  src={currentTrack.cover}
                  alt={currentTrack.title}
                  className="w-full h-full object-cover"
                  style={{ width: '56px', height: '56px', objectFit: 'cover' }}
                />
              </div>

              <div className="min-w-0 flex-1">
                <p
                  onClick={onToggleLyrics}
                  className="text-sm font-semibold text-white truncate hover:underline cursor-pointer leading-tight"
                  title={currentTrack.title}
                >
                  {currentTrack.title}
                </p>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <p
                    onClick={() => onNavigateArtist && onNavigateArtist(currentTrack.artist, currentTrack.artistId)}
                    className="text-xs text-neutral-400 truncate hover:text-white hover:underline cursor-pointer"
                    title={`View ${currentTrack.artist}`}
                  >
                    {currentTrack.artist}
                  </p>
                  {(currentTrack.isLocalFile || currentTrack.file) && (
                    <span className="text-[9px] font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded flex-shrink-0">
                      Local
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 flex-shrink-0">
                <TrackMenu
                  track={currentTrack}
                  onNavigateArtist={onNavigateArtist}
                  align="left"
                />
              </div>
            </>
          ) : (
            <div className="text-xs text-neutral-500 italic">
              Select a song to start listening
            </div>
          )}
        </div>

        {/* ── CENTER: Spotify Classic Player (Shuffle, Back, Play/Pause in Middle, Skip, Repeat + Scrubber) ── */}
        <div className="flex-1 max-w-xl min-w-0 flex flex-col items-center justify-center gap-1.5 px-4">
          
          {/* Top Control Buttons Row */}
          <div className="flex items-center gap-5 sm:gap-6">
            {/* Shuffle */}
            <button
              onClick={toggleShuffle}
              className={`p-1.5 transition-colors relative ${
                isShuffle ? 'text-white' : 'text-neutral-400 hover:text-white'
              }`}
              title={isShuffle ? 'Shuffle on' : 'Shuffle off'}
            >
              <Shuffle className="w-4 h-4" />
              {isShuffle && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </button>

            {/* Back (Previous Track) */}
            <button
              onClick={handlePrev}
              className="p-1.5 text-neutral-400 hover:text-white transition-colors cursor-pointer"
              title="Previous (Ctrl + Left)"
            >
              <SkipBack className="w-5 h-5 fill-current" />
            </button>

            {/* Play / Pause in the Middle (Clean Solid White Pill/Circular Button) */}
            <button
              onClick={handleTogglePlay}
              className="w-10 h-10 rounded-full bg-white hover:bg-neutral-200 hover:scale-105 active:scale-95 text-black flex items-center justify-center transition-all shadow-lg flex-shrink-0 cursor-pointer"
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-black text-black" />
              ) : (
                <Play className="w-4 h-4 fill-black text-black ml-0.5" />
              )}
            </button>

            {/* Skip (Next Track) */}
            <button
              onClick={handleNext}
              className="p-1.5 text-neutral-400 hover:text-white transition-colors cursor-pointer"
              title="Next (Ctrl + Right)"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>

            {/* Repeat */}
            <button
              onClick={toggleRepeat}
              className={`p-1.5 transition-colors relative ${
                repeatMode !== 'off' ? 'text-white' : 'text-neutral-400 hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-4 h-4" />
              ) : (
                <Repeat className="w-4 h-4" />
              )}
              {repeatMode !== 'off' && (
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-white" />
              )}
            </button>
          </div>

          {/* Scrubber Progress Bar with Timestamps (Solid White) */}
          <div className="w-full">
            <PlaybackProgress accentColor="#ffffff" />
          </div>
        </div>

        {/* ── RIGHT: Lyrics Button, Jam Badge, Queue & Volume ── */}
        <div className="w-[30%] max-w-[320px] min-w-0 flex items-center justify-end gap-3 text-neutral-300">
          
          {/* Active Jam Indicator Pill (Spotify Image 2 Parity) */}
          {isJamActive && (
            <button
              onClick={onToggleQueue}
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#1ed760]/15 hover:bg-[#1ed760]/25 text-[#1ed760] text-xs font-bold transition-all cursor-pointer hover:scale-105 border border-[#1ed760]/30"
              title="Jam is active! Click to open queue & controls"
            >
              <Users className="w-3.5 h-3.5 text-[#1ed760]" />
              <span className="truncate max-w-[120px]">{jamHostName}'s Jam</span>
            </button>
          )}

          {/* [ 🎤 Lyrics ] Button */}
          <button
            onClick={onToggleLyrics}
            className={`p-2 rounded-full border transition-colors flex-shrink-0 cursor-pointer ${
              isLyricsOpen
                ? 'border-white text-white bg-white/15'
                : 'border-white/10 text-neutral-300 hover:text-white hover:bg-white/10'
            }`}
            title={isLyricsOpen ? 'Close lyrics (L or Esc)' : 'Open lyrics (L)'}
          >
            <Mic2 className="w-4 h-4" />
          </button>

          {/* [ ≡ Queue ] Button */}
          <button
            onClick={onToggleQueue}
            className={`p-2 rounded-full border transition-colors flex-shrink-0 cursor-pointer ${
              isQueueOpen
                ? 'border-white text-white bg-white/15'
                : 'border-white/10 text-neutral-300 hover:text-white hover:bg-white/10'
            }`}
            title={isQueueOpen ? 'Close queue (Q)' : 'Open queue (Q)'}
          >
            <ListMusic className="w-4 h-4" />
          </button>

          {/* Volume Icon (Mute Toggle) + Volume Slider */}
          <div
            className="range-group flex items-center gap-2 flex-shrink-0"
            onMouseEnter={() => setVolHover(true)}
            onMouseLeave={() => setVolHover(false)}
          >
            <button
              onClick={toggleMute}
              className="p-1 text-neutral-400 hover:text-white transition-colors cursor-pointer"
              title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
            >
              <VolumeIcon className="w-4 h-4" />
            </button>

            <div className="relative w-24 sm:w-28 flex items-center cursor-pointer">
              <div className="relative w-full h-1 rounded-full bg-white/20 overflow-hidden pointer-events-none">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${volumePercent}%`,
                    backgroundColor: '#ffffff',
                  }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => changeVolume(parseFloat(e.target.value))}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                title={`Volume: ${Math.round(volumePercent)}%`}
              />
            </div>
          </div>

        </div>

        </footer>

        {/* ── Spotify Connect / Jam Active Bottom Bar (Image 10 Parity) ── */}
        {isJamActive && (
          <div
            onClick={onToggleQueue}
            className="w-full bg-[#1ed760] text-black px-6 py-1 text-xs font-bold flex items-center justify-end gap-2 cursor-pointer hover:bg-[#1fdf64] transition-colors select-none shadow-md"
            title="Click to view Jam details"
          >
            <div className="flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 fill-black text-black" />
              <span>{jamHostName ? `${jamHostName}'s Jam` : 'Jam active'}</span>
            </div>
          </div>
        )}
      </div>
    </>
  );
});

export default PlayerBar;
