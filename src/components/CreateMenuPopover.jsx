import React, { useState, useEffect, useRef } from 'react';
import {
  ListMusic,
  Plus,
  Mic2,
} from 'lucide-react';

export default function CreateMenuPopover({
  isOpen,
  onClose,
  onCreatePlaylist,
  onImportSpotify,
  onOpenArtistStudio,
}) {
  const desktopRef = useRef(null);
  const mobileRef = useRef(null);
  const [coords, setCoords] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    const parent = desktopRef.current?.parentElement || mobileRef.current?.parentElement;
    if (parent) {
      const rect = parent.getBoundingClientRect();
      const width = 210;
      // Position menu directly beneath the button, aligning right edges if possible, but clamped safely on screen
      let left = rect.right - width;
      if (left < 8) left = Math.max(8, rect.left);
      if (left + width > window.innerWidth - 8) {
        left = window.innerWidth - width - 8;
      }
      setCoords({
        top: rect.bottom + 6,
        left,
      });
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e) => {
      if (
        (desktopRef.current && desktopRef.current.contains(e.target)) ||
        (mobileRef.current && mobileRef.current.contains(e.target))
      ) {
        return;
      }
      onClose();
    };

    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      {/* ── Mobile: Native Bottom Sheet (Spotify Mobile Parity) ── */}
      <div
        className="sm:hidden fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex flex-col justify-end animate-fade-in"
        onClick={onClose}
      >
        <div
          ref={mobileRef}
          onClick={(e) => e.stopPropagation()}
          className="w-full bg-[#242424] rounded-t-2xl p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] border-t border-white/10 shadow-2xl animate-slide-up space-y-1 select-none"
        >
          <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-3" />

          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              if (onCreatePlaylist) onCreatePlaylist();
            }}
            className="w-full flex items-center gap-3.5 px-3.5 py-3 rounded-xl hover:bg-white/10 active:bg-white/15 text-left transition-colors cursor-pointer"
          >
            <ListMusic className="w-5 h-5 text-neutral-300 flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white leading-tight">
                Playlist
              </div>
              <div className="text-xs text-[#a7a7a7] font-normal mt-0.5 truncate">
                Create a new playlist with songs
              </div>
            </div>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              if (onImportSpotify) onImportSpotify();
            }}
            className="w-full flex items-center gap-3.5 px-3.5 py-3 rounded-xl hover:bg-white/10 active:bg-white/15 text-left transition-colors cursor-pointer"
          >
            <Plus className="w-5 h-5 text-neutral-300 flex-shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-white leading-tight">
                Import Playlist
              </div>
              <div className="text-xs text-[#a7a7a7] font-normal mt-0.5 truncate">
                From Spotify, YouTube Music, or Apple Music
              </div>
            </div>
          </button>

          <button
            onClick={onClose}
            className="w-full py-2.5 mt-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-neutral-400 hover:text-white transition-all text-center cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* ── Desktop: Sleek Context Popover (Compact Spotify parity) ── */}
      <div
        ref={desktopRef}
        style={coords ? { top: `${coords.top}px`, left: `${coords.left}px` } : undefined}
        className="hidden sm:block fixed z-[999] w-[210px] bg-[#282828] text-white rounded-lg p-1.5 shadow-[0_16px_32px_rgba(0,0,0,0.6)] border border-white/10 select-none animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 1. Playlist */}
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            if (onCreatePlaylist) onCreatePlaylist();
          }}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-md hover:bg-[#3e3e3e] text-left transition-colors group cursor-pointer"
        >
          <ListMusic className="w-4 h-4 text-neutral-300 group-hover:text-white flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white leading-tight">
              Create Playlist
            </div>
            <div className="text-[10px] text-[#a7a7a7] font-normal mt-0.5 truncate">
              Custom collection
            </div>
          </div>
        </button>

        {/* 2. Universal Playlist Import */}
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            if (onImportSpotify) onImportSpotify();
          }}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-md hover:bg-[#3e3e3e] text-left transition-colors group cursor-pointer"
        >
          <Plus className="w-4 h-4 text-neutral-300 group-hover:text-white flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white leading-tight">
              Import Playlist
            </div>
            <div className="text-[10px] text-[#a7a7a7] font-normal mt-0.5 truncate">
              Spotify, Apple, YouTube
            </div>
          </div>
        </button>
      </div>
    </>
  );
}
