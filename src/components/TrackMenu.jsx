import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  MoreHorizontal,
  MoreVertical,
  Plus,
  Check,
  ListPlus,
  User,
  ChevronDown,
  ChevronUp,
  Music2,
  Trash2,
  Info,
  Radio,
  Share2,
  X,
} from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { useAudio } from '../context/AudioContext';

export default function TrackMenu({
  track,
  onNavigateArtist,
  onRemoveFromPlaylist,
  align = 'right',
  icon = 'horizontal',
  buttonClassName = '',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [showPlaylistsSubmenu, setShowPlaylistsSubmenu] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [effectiveAlign, setEffectiveAlign] = useState(align);
  const [coords, setCoords] = useState(null);
  const [showCreditsModal, setShowCreditsModal] = useState(false);

  const menuRef = useRef(null);
  const dropdownRef = useRef(null);
  const {
    playlists,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    createPlaylist,
    showToast,
    isLikedTrack,
    toggleLikeTrack,
    isLiked: isLikedFn,
    toggleLike: toggleLikeFn,
  } = usePlaylists();
  const trackLiked = isLikedTrack ? isLikedTrack(track?.id) : isLikedFn ? isLikedFn(track?.id) : false;
  const { addToQueue, startSongRadio, startDnaStation } = useAudio();

  const toggleMenu = (e) => {
    e.stopPropagation();
    if (isOpen) {
      setIsOpen(false);
      setShowPlaylistsSubmenu(false);
      setIsCreatingNew(false);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224; // w-56 is 14rem = 224px
    const playerBarHeight = 90; // bottom player bar + margin
    const spaceBelow = window.innerHeight - playerBarHeight - rect.bottom;
    const spaceAbove = rect.top - 10;

    let isUp = false;
    let top = rect.bottom + 4;
    let bottom = null;
    let maxHeight = Math.max(120, spaceBelow - 10);

    // If space below is cramped (< 220px) and there's more room above, pop upwards
    if (spaceBelow < 220 && spaceAbove > spaceBelow) {
      isUp = true;
      bottom = window.innerHeight - rect.top + 4;
      maxHeight = Math.max(120, spaceAbove - 10);
    }

    let left = rect.right - menuWidth;
    // Keep within horizontal viewport boundaries
    if (left < 10) left = 10;
    if (left + menuWidth > window.innerWidth - 10) {
      left = window.innerWidth - menuWidth - 10;
    }

    setCoords({ isUp, top, bottom, left, maxHeight });
    setIsOpen(true);
    setShowPlaylistsSubmenu(false);
    setIsCreatingNew(false);
  };

  // Close on window scroll or resize
  useEffect(() => {
    if (!isOpen) return;
    const handleDismiss = () => {
      setIsOpen(false);
      setShowPlaylistsSubmenu(false);
      setIsCreatingNew(false);
    };
    window.addEventListener('scroll', handleDismiss, true);
    window.addEventListener('resize', handleDismiss);
    return () => {
      window.removeEventListener('scroll', handleDismiss, true);
      window.removeEventListener('resize', handleDismiss);
    };
  }, [isOpen]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (
        menuRef.current && !menuRef.current.contains(e.target) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target)
      ) {
        setIsOpen(false);
        setShowPlaylistsSubmenu(false);
        setIsCreatingNew(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  if (!track) return null;

  const handleTogglePlaylist = (playlist) => {
    const isAlreadyIn = playlist.tracks.includes(track.id);
    if (isAlreadyIn) {
      removeTrackFromPlaylist(playlist.id, track.id);
      showToast(`Removed from "${playlist.name}"`);
    } else {
      addTrackToPlaylist(playlist.id, track);
      showToast(`Added to "${playlist.name}"`);
    }
  };

  const handleCreateNewPlaylist = (e) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    const pl = createPlaylist(newPlaylistName.trim());
    if (pl) {
      addTrackToPlaylist(pl.id, track);
      showToast(`Created & added to "${pl.name}"`);
    }
    setNewPlaylistName('');
    setIsCreatingNew(false);
    setIsOpen(false);
  };

  const customPlaylists = playlists.filter((p) => !p.isLikedPlaylist);

  return (
    <div
      ref={menuRef}
      className="relative flex items-center"
      onClick={(e) => e.stopPropagation()}
    >
      {/* 3 Dots Trigger Button */}
      <button
        onClick={toggleMenu}
        className={`p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ${
          isOpen ? 'text-white bg-white/10' : ''
        } ${buttonClassName}`}
        title="More options"
      >
        {icon === 'vertical' ? (
          <MoreVertical className="w-5 h-5" />
        ) : (
          <MoreHorizontal className="w-4 h-4" />
        )}
      </button>

      {/* Main Context Menu Dropdown - Portaled directly to body to completely prevent any overflow/scroll clipping */}
      {isOpen && coords && createPortal(
        <div
          ref={dropdownRef}
          style={{
            position: 'fixed',
            ...(coords.isUp
              ? { bottom: `${coords.bottom}px`, maxHeight: `${coords.maxHeight}px` }
              : { top: `${coords.top}px`, maxHeight: `${coords.maxHeight}px` }),
            left: `${coords.left}px`,
            zIndex: 999999,
          }}
          className="w-56 bg-[#242424] text-neutral-200 rounded-lg shadow-2xl py-1.5 border border-white/10 text-xs select-none animate-fade-in overflow-y-auto scrollbar-thin"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 1. Add to Playlist (Inline Expandable to prevent clipping offscreen) */}
          <div>
            <button
              onClick={() => setShowPlaylistsSubmenu(!showPlaylistsSubmenu)}
              className="w-full flex items-center justify-between px-3.5 py-2 hover:bg-white/10 hover:text-white transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <Plus className="w-3.5 h-3.5 text-neutral-400" />
                <span className="font-medium">Add to playlist</span>
              </div>
              {showPlaylistsSubmenu ? (
                <ChevronUp className="w-3.5 h-3.5 text-neutral-400" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />
              )}
            </button>

            {/* Inline Playlist List */}
            {showPlaylistsSubmenu && (
              <div className="bg-[#1a1a1a] border-y border-white/5 py-1 px-1 my-0.5 space-y-0.5 animate-fade-in">
                {!isCreatingNew ? (
                  <button
                    onClick={() => setIsCreatingNew(true)}
                    className="w-full flex items-center gap-2 px-3 py-1.5 rounded hover:bg-white/10 text-left font-bold text-white transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-white" />
                    <span>New playlist</span>
                  </button>
                ) : (
                  <form onSubmit={handleCreateNewPlaylist} className="p-1">
                    <input
                      autoFocus
                      type="text"
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="Playlist name..."
                      className="w-full bg-[#2a2a2a] border border-white/20 rounded px-2 py-1 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white"
                    />
                  </form>
                )}

                {customPlaylists.length === 0 ? (
                  <div className="px-3 py-1.5 text-[11px] text-neutral-500 italic">
                    No custom playlists yet
                  </div>
                ) : (
                  customPlaylists.map((pl) => {
                    const isIn = pl.tracks.includes(track.id);
                    return (
                      <button
                        key={pl.id}
                        onClick={() => handleTogglePlaylist(pl)}
                        className="w-full flex items-center justify-between px-3 py-1.5 rounded hover:bg-white/10 hover:text-white text-left transition-colors cursor-pointer text-[11px]"
                      >
                        <div className="flex items-center gap-2 truncate pr-2">
                          <Music2 className="w-3 h-3 text-neutral-400 flex-shrink-0" />
                          <span className="truncate">{pl.name}</span>
                        </div>
                        {isIn && <Check className="w-3.5 h-3.5 text-white flex-shrink-0" />}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* 2. Add to Queue */}
          <button
            onClick={() => {
              addToQueue(track);
              showToast('Added to queue');
              setIsOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-white/10 hover:text-white transition-colors text-left cursor-pointer"
          >
            <ListPlus className="w-3.5 h-3.5 text-neutral-400" />
            <span>Add to queue</span>
          </button>

          {/* 2b. Go to Song Radio */}
          <button
            onClick={() => {
              if (typeof startSongRadio === 'function') {
                startSongRadio(track);
              } else if (typeof startDnaStation === 'function') {
                startDnaStation(track);
              }
              showToast(`Playing radio for "${track.title}"`);
              setIsOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-white/10 hover:text-white transition-colors text-left cursor-pointer"
          >
            <Radio className="w-3.5 h-3.5 text-neutral-400" />
            <span>Go to song radio</span>
          </button>

          {/* 3. Go to Artist */}
          {onNavigateArtist && track.artist && (
            <button
              onClick={() => {
                onNavigateArtist(track.artist, track.artistId);
                setIsOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-white/10 hover:text-white transition-colors text-left cursor-pointer"
            >
              <User className="w-3.5 h-3.5 text-neutral-400" />
              <span>Go to artist</span>
            </button>
          )}

          {/* 3b. Share Song */}
          <button
            onClick={() => {
              setIsOpen(false);
              const shareUrl = `${window.location.origin}/?track=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title || '')}&artist=${encodeURIComponent(track.artist || '')}${track.cover ? `&cover=${encodeURIComponent(track.cover)}` : ''}`;
              try {
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(shareUrl);
                  showToast('Song link copied to clipboard!');
                }
              } catch {}
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-white/10 hover:text-white transition-colors text-left cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5 text-neutral-400" />
            <span>Share song</span>
          </button>

          {/* 4. Show credits */}
          <button
            onClick={() => {
              setIsOpen(false);
              setShowCreditsModal(true);
            }}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-white/10 hover:text-white transition-colors text-left cursor-pointer"
          >
            <Info className="w-3.5 h-3.5 text-neutral-400" />
            <span>Show credits</span>
          </button>

          {/* 5. Remove from this playlist */}
          {onRemoveFromPlaylist && (
            <button
              onClick={() => {
                setIsOpen(false);
                onRemoveFromPlaylist(track);
              }}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 hover:bg-red-500/10 hover:text-red-400 transition-colors text-left border-t border-white/5 text-neutral-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-neutral-400" />
              <span>Remove from this playlist</span>
            </button>
          )}
        </div>,
        document.body
      )}

      {/* ── Spotify-Style Song Credits Modal (Portaled) ── */}
      {showCreditsModal && createPortal(
        <div
          onClick={(e) => {
            e.stopPropagation();
            setShowCreditsModal(false);
          }}
          className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-white select-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#242424] border border-white/10 rounded-2xl shadow-2xl p-6 relative animate-scale-up space-y-5"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h3 className="text-xl font-bold tracking-tight text-white">{track.title}</h3>
                <p className="text-xs text-neutral-400 mt-0.5">{track.artist}</p>
              </div>
              <button
                onClick={() => setShowCreditsModal(false)}
                className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <p className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                  Performed by
                </p>
                <p className="text-sm font-semibold text-white">{track.artist}</p>
                {track.album && (
                  <p className="text-neutral-400 text-xs mt-0.5">Album: {track.album}</p>
                )}
              </div>

              <div>
                <p className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                  Written by
                </p>
                <p className="text-sm font-semibold text-white">{track.artist}</p>
              </div>

              <div>
                <p className="text-[11px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                  Audio & Lyrics Source
                </p>
                <div className="space-y-1 text-neutral-300">
                  <p>
                    <span className="font-semibold text-white">Audio Source: </span>
                    {track.file || track.isLocalFile
                      ? 'Local Master File'
                      : track.source === 'audius' || (track.id && String(track.id).startsWith('audius-'))
                      ? 'Audius Independent Stream'
                      : track.source === 'audiomack' || (track.url && track.url.includes('audiomack.com'))
                      ? 'Audiomack Stream'
                      : track.source === 'soundcloud' || track.scUrl
                      ? 'SoundCloud Stream'
                      : track.url && track.url.startsWith('/audio/')
                      ? 'Vynity Master Audio'
                      : track.videoId || track.youtubeId
                      ? 'YouTube Official Audio Stream'
                      : 'Digital Audio Stream'}
                  </p>
                  <p>
                    <span className="font-semibold text-white">Lyrics Provider: </span>
                    {track.file
                      ? 'Whisper Local Vocal Alignment'
                      : track.lyricsSource
                      ? `${track.lyricsSource} Synced Lyrics`
                      : 'LRCLIB Verified Community Sync'}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                onClick={() => setShowCreditsModal(false)}
                className="px-5 py-2 rounded-full bg-white text-black font-bold text-xs hover:scale-105 active:scale-95 transition-all shadow-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
