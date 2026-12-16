import React, { useState, useEffect } from 'react';
import { X, Check, Eye, EyeOff, Image, FileText, BadgeCheck, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function ArtistProfileEditModal({
  isOpen,
  onClose,
  artistName,
  initialBio = '',
  initialPhoto = '',
  albums = [],
  hiddenAlbums = [],
  isVerified = false,
  onSaved,
}) {
  const { user } = useAuth();
  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;

  const [bio, setBio] = useState(initialBio);
  const [photoUrl, setPhotoUrl] = useState(initialPhoto);
  const [hiddenSet, setHiddenSet] = useState(() => new Set(hiddenAlbums));
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('discography'); // 'discography' | 'profile'

  useEffect(() => {
    setBio(initialBio);
    setPhotoUrl(initialPhoto);
    setHiddenSet(new Set(hiddenAlbums));
  }, [initialBio, initialPhoto, hiddenAlbums, isOpen]);

  if (!isOpen) return null;

  const toggleHideAlbum = (albumTitle) => {
    setHiddenSet((prev) => {
      const next = new Set(prev);
      if (next.has(albumTitle)) {
        next.delete(albumTitle);
      } else {
        next.add(albumTitle);
      }
      return next;
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // 1. Claim if unverified
      if (!isVerified) {
        await fetch('/api/artist/claim', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            artistName,
            bio,
            photoUrl,
          }),
        });
      }

      // 2. Update meta & hidden albums
      const res = await fetch('/api/artist/update-meta', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          artistName,
          bio,
          photoUrl,
          hiddenAlbums: Array.from(hiddenSet),
        }),
      });

      if (res.ok) {
        if (onSaved) onSaved({ bio, photoUrl, hiddenAlbums: Array.from(hiddenSet) });
        onClose();
      }
    } catch {}
    setIsSaving(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-white select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90vh] bg-[#181818] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scale-up"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#202020]">
          <div>
            <div className="flex items-center gap-1.5 text-blue-400">
              <BadgeCheck className="w-4 h-4 fill-blue-500 text-black" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">
                Artist Profile Curation
              </span>
            </div>
            <h3 className="text-lg font-bold text-white tracking-tight mt-0.5">
              Manage {artistName}
            </h3>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-white/10 bg-[#1c1c1c] px-6">
          <button
            onClick={() => setActiveTab('discography')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'discography'
                ? 'border-white text-white'
                : 'border-transparent text-neutral-400 hover:text-white'
            }`}
          >
            Curate Discography ({albums.length})
          </button>
          <button
            onClick={() => setActiveTab('profile')}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'profile'
                ? 'border-white text-white'
                : 'border-transparent text-neutral-400 hover:text-white'
            }`}
          >
            Bio & Photo
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar">
          {activeTab === 'discography' ? (
            <div className="space-y-4">
              <div className="bg-[#242424] border border-white/5 rounded-xl p-3.5 text-xs text-neutral-300">
                <p className="font-semibold text-white mb-1">Clean up misattributed releases</p>
                <p className="text-[11px] text-neutral-400">
                  Uncheck any albums or singles that belong to another artist with the same name. Hidden releases will immediately disappear from your profile.
                </p>
              </div>

              {albums.length === 0 ? (
                <p className="text-xs text-neutral-400 text-center py-6">No releases detected for this artist.</p>
              ) : (
                <div className="space-y-2">
                  {albums.map((alb) => {
                    const albTitle = alb.name || alb.title;
                    const isHidden = hiddenSet.has(albTitle);

                    return (
                      <div
                        key={albTitle}
                        onClick={() => toggleHideAlbum(albTitle)}
                        className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                          isHidden
                            ? 'bg-neutral-900/60 border-red-500/20 text-neutral-500'
                            : 'bg-[#222] border-white/5 text-white hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-800 flex-shrink-0 relative">
                            {alb.cover ? (
                              <img src={alb.cover} alt={albTitle} className={`w-full h-full object-cover ${isHidden ? 'opacity-40 grayscale' : ''}`} />
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <p className={`text-xs font-bold truncate ${isHidden ? 'line-through text-neutral-500' : 'text-white'}`}>
                              {albTitle}
                            </p>
                            <p className="text-[10px] text-neutral-400 truncate">
                              {alb.year ? `${alb.year} • ` : ''}{alb.type || 'Album'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {isHidden ? (
                            <span className="flex items-center gap-1 text-[10px] font-bold text-red-400 bg-red-500/10 px-2 py-1 rounded-full">
                              <EyeOff className="w-3 h-3" />
                              <span>Hidden (Not Mine)</span>
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-full">
                              <Check className="w-3 h-3" />
                              <span>Visible</span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-neutral-300 mb-1">
                  Custom Portrait / Banner Photo URL
                </label>
                <input
                  type="url"
                  value={photoUrl}
                  onChange={(e) => setPhotoUrl(e.target.value)}
                  placeholder="https://example.com/artist-portrait.jpg"
                  className="w-full bg-[#242424] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                />
                {photoUrl && (
                  <div className="mt-2 w-24 h-24 rounded-xl overflow-hidden bg-neutral-900 border border-white/10">
                    <img src={photoUrl} alt="Preview" className="w-full h-full object-cover" />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-300 mb-1">
                  Official Artist Biography
                </label>
                <textarea
                  rows={5}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={`Write the official artist story for ${artistName}...`}
                  className="w-full bg-[#242424] border border-white/10 rounded-xl p-3 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/30 resize-none leading-relaxed"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-white/10 bg-[#202020]">
          <span className="text-[11px] text-neutral-400">
            {hiddenSet.size > 0 ? `${hiddenSet.size} release(s) hidden` : 'All releases visible'}
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-bold text-neutral-300 hover:text-white transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-5 py-2 rounded-full bg-white text-black font-bold text-xs hover:scale-105 active:scale-95 transition-all shadow-md cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>Save Changes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
