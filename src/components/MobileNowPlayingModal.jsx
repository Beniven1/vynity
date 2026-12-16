import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ChevronDown,
  MoreVertical,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  Plus,
  Check,
  Share2,
  Users,
  Mic2,
  Maximize2,
  Radio,
  User,
  ListPlus,
  Info,
  X,
  Sparkles,
  Dna,
} from 'lucide-react';
import { useAudio, subscribeAudioProgress, getAudioProgress } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import AddToPlaylistModal from './AddToPlaylistModal';

function formatSeconds(sec) {
  if (isNaN(sec) || sec === null || sec === undefined) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export default function MobileNowPlayingModal({
  isOpen,
  onClose,
  onOpenLyrics,
  onOpenQueue,
  onNavigateArtist,
  isJamActive = false,
  isGuestControlLocked = false,
  jamHostName = 'Host',
}) {
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    nextTrack,
    prevTrack,
    isShuffle,
    toggleShuffle,
    repeatMode,
    toggleRepeat,
    seekAudio,
    playbackContext,
    isStationMode,
    changeDJVibe,
  } = useAudio();

  const playlistCtx = usePlaylists() || {};
  const isLiked = playlistCtx.isLiked || playlistCtx.isLikedTrack;
  const toggleLike = playlistCtx.toggleLike;
  const showToast = typeof playlistCtx.showToast === 'function' ? playlistCtx.showToast : () => {};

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

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekValue, setSeekValue] = useState(0);
  const [bgColor, setBgColor] = useState('#1e1014');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [showAddToPlaylist, setShowAddToPlaylist] = useState(false);

  // Sync with high-precision audio progress ticker
  useEffect(() => {
    if (!isOpen) return;
    const initial = getAudioProgress();
    setCurrentTime(initial.currentTime || 0);
    setDuration(initial.duration || currentTrack?.duration || 0);

    const unsubscribe = subscribeAudioProgress((time, dur) => {
      if (!isSeeking) {
        setCurrentTime(time);
        if (dur) setDuration(dur);
      }
    });
    return unsubscribe;
  }, [isOpen, isSeeking, currentTrack]);

  // Extract vibrant dominant tone from cover artwork for Spotify-style gradient
  useEffect(() => {
    if (!currentTrack?.cover) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const lum = (data[i] + data[i + 1] + data[i + 2]) / 765;
          if (lum > 0.1 && lum < 0.9) {
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            count++;
          }
        }
        if (count > 0) {
          const factor = 0.55;
          setBgColor(
            `rgb(${Math.max(25, Math.round((r / count) * factor))}, ${Math.max(
              20,
              Math.round((g / count) * factor)
            )}, ${Math.max(25, Math.round((b / count) * factor))})`
          );
        }
      } catch {}
    };
    img.src = currentTrack.cover;
  }, [currentTrack?.cover]);

  const isTrackLiked = currentTrack && typeof isLiked === 'function' ? isLiked(currentTrack.id) : false;

  const handleSeekChange = (e) => {
    setIsSeeking(true);
    setSeekValue(parseFloat(e.target.value));
  };

  const handleSeekEnd = () => {
    seekAudio(seekValue);
    setCurrentTime(seekValue);
    setIsSeeking(false);
  };

  const handleShare = () => {
    if (!currentTrack) return;
    const shareUrl = `${window.location.origin}/#track=${currentTrack.id}`;
    if (navigator.share) {
      navigator.share({
        title: currentTrack.title,
        text: `Listen to ${currentTrack.title} by ${currentTrack.artist} on Vynity`,
        url: shareUrl,
      }).catch(() => {});
    } else {
      navigator.clipboard?.writeText(shareUrl);
      showToast('Track link copied to clipboard');
    }
  };

  if (!isOpen || !currentTrack) return null;

  const progressPercent = duration > 0 ? ((isSeeking ? seekValue : currentTime) / duration) * 100 : 0;
  const contextTitle = playbackContext?.name || currentTrack.album || 'POPULAR RIGHT NOW';

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-between text-white select-none overflow-y-auto animate-slide-up"
      style={{
        background: `linear-gradient(180deg, ${bgColor} 0%, #121212 85%, #0a0a0a 100%)`,
      }}
    >
      {/* ── Top Header: Minimize Chevron | Context Title | 3-Dots Menu ── */}
      <header className="flex items-center justify-between px-5 pt-6 sm:pt-10 pb-2 flex-shrink-0">
        <button
          onClick={onClose}
          className="p-2 -ml-2 text-white/90 hover:text-white rounded-full hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
          title="Minimize player"
        >
          <ChevronDown className="w-7 h-7" />
        </button>

        <div className="flex flex-col items-center min-w-0 max-w-[65%] text-center">
          <span className="text-[10px] uppercase tracking-widest font-extrabold text-neutral-400">
            Playing from
          </span>
          <span className="text-xs font-bold text-white truncate w-full">
            {contextTitle}
          </span>
        </div>

        <button
          onClick={() => setIsMenuOpen(true)}
          className="p-2 -mr-2 text-white/90 hover:text-white rounded-full hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
          title="More options"
        >
          <MoreVertical className="w-6 h-6" />
        </button>
      </header>

      {/* ── Center Artwork Container (Scales dynamically on all screens so words are NEVER covered) ── */}
      <div className="flex-1 flex items-center justify-center px-6 py-2 min-h-0 overflow-hidden">
        <div className="relative aspect-square max-h-[min(38vh,280px)] max-w-[min(75vw,280px)] w-full h-auto rounded-lg overflow-hidden shadow-2xl border border-white/[0.08] bg-neutral-900 mx-auto">
          <img
            src={currentTrack.cover}
            alt={currentTrack.title}
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      {/* ── Bottom Controls Section ── */}
      <div className="px-6 pb-6 space-y-3 sm:space-y-3.5 flex-shrink-0">
        {/* Track Title, Artist, & Like Button */}
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg sm:text-2xl font-black text-white truncate leading-tight tracking-tight">
              {currentTrack.title}
            </h1>
            <p
              onClick={() => {
                if (onNavigateArtist) {
                  onClose();
                  onNavigateArtist(currentTrack.artist, currentTrack.artistId);
                }
              }}
              className="text-xs sm:text-sm font-semibold text-neutral-400 hover:text-white truncate mt-0.5 cursor-pointer"
            >
              {currentTrack.artist}
            </p>
          </div>

          <button
            onClick={() => setShowAddToPlaylist(true)}
            className="p-2 rounded-full hover:bg-white/10 transition-transform active:scale-90 cursor-pointer flex-shrink-0"
            title="Add to playlist"
          >
            <Plus className="w-6 h-6 text-neutral-300 hover:text-white" />
          </button>
        </div>

        {/* Scrubber Progress Bar & Timestamps */}
        <div className="space-y-1">
          <div className="relative w-full h-4 flex items-center cursor-pointer group">
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={isSeeking ? seekValue : currentTime}
              onChange={handleSeekChange}
              onMouseUp={handleSeekEnd}
              onTouchEnd={handleSeekEnd}
              className="absolute inset-0 w-full h-full opacity-0 z-20 cursor-pointer"
            />
            {/* Background Track */}
            <div className="w-full h-1 bg-white/20 rounded-full overflow-hidden">
              <div
                className="h-full bg-white transition-all duration-75"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-400 tabular-nums">
            <span>{formatSeconds(currentTime)}</span>
            <span>-{formatSeconds(Math.max(0, duration - currentTime))}</span>
          </div>
        </div>

        {/* Primary Playback Control Row (Shuffle, Prev, Big Play, Next, Repeat) */}
        <div className="flex items-center justify-between px-2 pt-1">
          <button
            onClick={toggleShuffle}
            className={`p-2 transition-colors cursor-pointer ${
              isShuffle ? 'text-white' : 'text-neutral-500 hover:text-neutral-300'
            }`}
            title="Shuffle"
          >
            <Shuffle className="w-5 h-5" />
          </button>

          <button
            onClick={handlePrev}
            className="p-2 text-white hover:text-neutral-300 active:scale-90 transition-all cursor-pointer"
            title="Previous"
          >
            <SkipBack className="w-7 h-7 fill-white" />
          </button>

          <button
            onClick={handleTogglePlay}
            className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-transform shadow-2xl cursor-pointer"
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-7 h-7 fill-black text-black" />
            ) : (
              <Play className="w-7 h-7 fill-black text-black ml-1" />
            )}
          </button>

          <button
            onClick={handleNext}
            className="p-2 text-white hover:text-neutral-300 active:scale-90 transition-all cursor-pointer"
            title="Next"
          >
            <SkipForward className="w-7 h-7 fill-white" />
          </button>

          <button
            onClick={toggleRepeat}
            className={`p-2 transition-colors cursor-pointer ${
              repeatMode !== 'off' ? 'text-white' : 'text-neutral-500 hover:text-neutral-300'
            }`}
            title="Repeat"
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-5 h-5 text-white" />
            ) : (
              <Repeat className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Bottom Utility Row: Device/Jam Picker & Share */}
        <div className="flex items-center justify-between pt-1 text-neutral-400">
          <button
            onClick={() => {
              onClose();
              if (onOpenQueue) onOpenQueue();
            }}
            className="flex items-center gap-2 text-xs font-bold hover:text-white transition-colors cursor-pointer"
          >
            <Users className={`w-4 h-4 ${isJamActive ? 'text-emerald-400' : 'text-neutral-400'}`} />
            <span className={isJamActive ? 'text-emerald-400' : ''}>
              {isJamActive ? 'Jam Active' : 'Queue & Jam'}
            </span>
          </button>

          <button
            onClick={handleShare}
            className="p-2 hover:text-white transition-colors cursor-pointer"
            title="Share track"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>

        {/* ── Spotify Mobile Signature: Lyrics Peeking Card at the bottom ── */}
        <div
          onClick={() => {
            onClose();
            if (onOpenLyrics) onOpenLyrics();
          }}
          className="relative bg-white/[0.08] hover:bg-white/[0.12] active:scale-[0.99] border border-white/10 rounded-xl sm:rounded-2xl p-3 sm:p-4 cursor-pointer transition-all shadow-xl overflow-hidden group"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] sm:text-xs font-black tracking-wider text-white uppercase flex items-center gap-1.5">
              <Mic2 className="w-3.5 h-3.5" />
              Lyrics
            </span>
            <span className="text-[10px] sm:text-[11px] font-bold text-neutral-400 group-hover:text-white transition-colors">
              Full screen
            </span>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-neutral-200 line-clamp-1 sm:line-clamp-2 leading-snug">
            {currentTrack.lyrics
              ? currentTrack.lyrics.split('\n')[0]
              : 'Tap to view synced lyrics'}
          </p>
        </div>
      </div>

      {/* ── Spotify Authentic Mobile Action Sheet (Direct options, no nested dots!) ── */}
      {isMenuOpen && (
        <div
          onClick={() => setIsMenuOpen(false)}
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex flex-col justify-end animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-[#202020] rounded-t-3xl border-t border-white/10 p-5 pb-8 space-y-4 animate-slide-up shadow-2xl max-h-[85vh] overflow-y-auto"
          >
            {/* Pill drag indicator */}
            <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-2" />

            {/* Song Preview Header */}
            <div className="flex items-center gap-3.5 pb-3 border-b border-white/10">
              <img
                src={currentTrack.cover}
                alt={currentTrack.title}
                className="w-12 h-12 rounded-lg object-cover shadow-md flex-shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">{currentTrack.title}</p>
                <p className="text-xs text-neutral-400 truncate mt-0.5">{currentTrack.artist}</p>
              </div>
            </div>

            {/* Actions List */}
            <div className="space-y-1 text-sm font-semibold text-neutral-200">
              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowAddToPlaylist(true);
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
              >
                <ListPlus className="w-5 h-5 text-neutral-400" />
                <span>Add to playlist</span>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  onClose();
                  if (onNavigateArtist) onNavigateArtist(currentTrack.artist, currentTrack.artistId);
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
              >
                <User className="w-5 h-5 text-neutral-400" />
                <span>View artist</span>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  setShowCredits(true);
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
              >
                <Info className="w-5 h-5 text-neutral-400" />
                <span>Show credits</span>
              </button>

              <button
                onClick={() => {
                  setIsMenuOpen(false);
                  handleShare();
                }}
                className="w-full flex items-center gap-3.5 px-3 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer"
              >
                <Share2 className="w-5 h-5 text-neutral-400" />
                <span>Share</span>
              </button>
            </div>

            {/* Cancel Button */}
            <div className="pt-2">
              <button
                onClick={() => setIsMenuOpen(false)}
                className="w-full py-3 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Credits Modal */}
      {showCredits && (
        <div
          onClick={() => setShowCredits(false)}
          className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#242424] border border-white/10 rounded-2xl p-6 space-y-4 animate-scale-up"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-bold text-white truncate">{currentTrack.title}</h3>
                <p className="text-xs text-neutral-400 mt-0.5">{currentTrack.artist}</p>
              </div>
              <button
                onClick={() => setShowCredits(false)}
                className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                  Audio Source
                </p>
                <p className="text-sm font-semibold text-white">
                  {currentTrack.file || currentTrack.isLocalFile
                    ? 'Local Master Audio'
                    : currentTrack.source === 'soundcloud' || currentTrack.scUrl
                    ? 'SoundCloud Stream'
                    : currentTrack.url && currentTrack.url.startsWith('/audio/')
                    ? 'Vynity Master Audio'
                    : 'YouTube Official Audio Stream'}
                </p>
              </div>

              <div>
                <p className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                  Lyrics Provider
                </p>
                <p className="text-sm font-semibold text-white">
                  {currentTrack.file
                    ? 'Whisper Local Vocal Alignment'
                    : currentTrack.lyricsSource || 'LRCLIB Verified Community Sync'}
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShowCredits(false)}
                className="px-5 py-2 rounded-full bg-white text-black font-bold text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add To Playlist Modal */}
      {showAddToPlaylist && (
        <AddToPlaylistModal
          isOpen={showAddToPlaylist}
          onClose={() => setShowAddToPlaylist(false)}
          track={currentTrack}
        />
      )}
    </div>
  );
}
