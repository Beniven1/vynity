import React, { useState } from 'react';
import { X, Check, Plus, Music2 } from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';

export default function AddToPlaylistModal({ track, isOpen, onClose }) {
  const { playlists, addTrackToPlaylist, createPlaylist } = usePlaylists();
  const [newName, setNewName] = useState('');
  const [showNew, setShowNew] = useState(false);

  if (!isOpen || !track) return null;

  const custom = playlists.filter((p) => !p.isLikedPlaylist && p.id !== 'liked-songs');

  const pick = (id) => {
    addTrackToPlaylist(id, track);
    onClose();
  };

  const handleCreate = (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const pl = createPlaylist(newName);
    if (pl) addTrackToPlaylist(pl.id, track);
    setNewName('');
    setShowNew(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in select-none">
      <div
        className="w-full max-w-sm bg-[#282828] rounded-2xl p-5 text-white border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3">
          <div>
            <p className="font-bold text-base tracking-tight text-white">Add to Playlist</p>
            <p className="text-xs text-neutral-400 truncate max-w-[220px]">
              {track.title} • {track.artist}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Playlist List */}
        <div className="max-h-56 overflow-y-auto space-y-1 mb-4 pr-1">
          {custom.length === 0 ? (
            <p className="text-center py-4 text-xs text-neutral-400">
              No custom playlists yet.
            </p>
          ) : (
            custom.map((pl) => {
              const alreadyIn = pl.tracks.includes(track.id);
              return (
                <button
                  key={pl.id}
                  onClick={() => pick(pl.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left text-sm transition-all cursor-pointer ${
                    alreadyIn
                      ? 'bg-white/15 text-white font-bold'
                      : 'hover:bg-white/5 text-neutral-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Music2 className="w-4 h-4 text-neutral-400 flex-shrink-0" />
                    <span className="font-medium truncate text-xs">{pl.name}</span>
                  </div>
                  {alreadyIn ? (
                    <Check className="w-4 h-4 text-white flex-shrink-0" />
                  ) : (
                    <span className="text-xs text-neutral-400">{pl.tracks.length}</span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Create new inline */}
        {showNew ? (
          <form onSubmit={handleCreate} className="space-y-2 pt-2 border-t border-white/10">
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New playlist name..."
              className="w-full px-3 py-2 rounded-lg bg-[#3e3e3e] border border-transparent focus:border-white/30 text-white placeholder-neutral-400 text-xs focus:outline-none"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowNew(false)}
                className="px-3 py-1 text-xs text-neutral-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newName.trim()}
                className="px-4 py-1.5 bg-white text-black text-xs font-bold rounded-full hover:bg-neutral-200 hover:scale-105 disabled:opacity-40 transition-transform shadow-md cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        ) : (
          <button
            onClick={() => setShowNew(true)}
            className="w-full flex items-center justify-center gap-2 py-2 rounded-full border border-white/10 hover:border-white/20 text-xs font-bold text-white hover:bg-white/5 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 text-white" /> New Playlist
          </button>
        )}
      </div>
    </div>
  );
}
