import React, { useState, useRef } from 'react';
import { X, Music2, Edit2, Lock, Link2, Globe, Trash2, Loader2 } from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { processImageUpload } from '../utils/imageCompressor';

export default function CreatePlaylistModal({ isOpen, onClose, onCreated }) {
  const { playlists, createPlaylist } = usePlaylists();
  const defaultName = `My Playlist #${playlists.length + 1}`;
  const [name, setName] = useState(defaultName);
  const [desc, setDesc] = useState('');
  const [visibility, setVisibility] = useState('private'); // 'private' | 'unlisted' | 'public'
  const [cover, setCover] = useState(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const handlePhotoSelect = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessingImage(true);
    try {
      const dataUrl = await processImageUpload(file, 600, 0.85);
      setCover(dataUrl);
    } catch (err) {
      console.warn('Failed to process image:', err);
    } finally {
      setIsProcessingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const finalName = name.trim() || defaultName;
    const pl = createPlaylist(finalName, desc, visibility, cover);
    setName('');
    setDesc('');
    setCover(null);
    setVisibility('private');
    if (onCreated && pl) onCreated(pl.id);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in select-none"
    >
      <div
        className="w-full max-w-lg bg-[#282828] rounded-xl p-6 text-white border border-white/10 shadow-2xl relative animate-scale-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-xl font-bold tracking-tight text-white">Edit details</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="flex flex-col sm:flex-row gap-4">
            
            {/* Square Artwork Box with Photo Upload & Preview */}
            <div
              onClick={() => fileInputRef.current?.click()}
              className="w-40 h-40 bg-[#181818] rounded-md shadow-inner border border-white/5 flex flex-col items-center justify-center text-neutral-400 flex-shrink-0 cursor-pointer group relative overflow-hidden"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoSelect}
                className="hidden"
              />

              {isProcessingImage ? (
                <div className="flex flex-col items-center gap-2 text-white">
                  <Loader2 className="w-8 h-8 animate-spin text-[#1ed760]" />
                  <span className="text-[10px] text-neutral-400">Processing...</span>
                </div>
              ) : cover ? (
                <>
                  <img src={cover} alt="Cover Preview" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity text-white">
                    <Edit2 className="w-6 h-6 text-white" />
                    <span className="text-xs font-semibold">Change photo</span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setCover(null);
                    }}
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-black/70 hover:bg-red-500/80 text-white transition-all opacity-0 group-hover:opacity-100"
                    title="Remove photo"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <Music2 className="w-14 h-14 text-neutral-500 stroke-[1.2] group-hover:opacity-20 transition-opacity" />
                  <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity text-white">
                    <Edit2 className="w-6 h-6 text-white" />
                    <span className="text-xs font-semibold">Choose photo</span>
                  </div>
                </>
              )}
            </div>

            {/* Inputs: Title & Description (Matching Screenshot 3) */}
            <div className="flex-1 space-y-3">
              <input
                autoFocus
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Playlist name"
                className="w-full px-3 py-2 rounded bg-[#3e3e3e] border border-transparent focus:border-white/30 text-white placeholder-neutral-400 text-sm font-semibold focus:outline-none transition-colors"
              />

              <textarea
                rows={4}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Add an optional description"
                className="w-full px-3 py-2 rounded bg-[#3e3e3e] border border-transparent focus:border-white/30 text-white placeholder-neutral-400 text-xs focus:outline-none resize-none transition-colors"
              />
            </div>
          </div>

          {/* 3-Tier Privacy Selector (Default: Private) */}
          <div className="space-y-2 pt-1 border-t border-white/5">
            <label className="text-xs font-bold text-neutral-300">Privacy & Visibility</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setVisibility('private')}
                className={`flex flex-col items-center justify-center p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                  visibility === 'private'
                    ? 'bg-white/15 border-white text-white shadow-sm'
                    : 'bg-[#1e1e1e] border-white/5 text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Lock className="w-4 h-4 mb-1" />
                <span className="text-[11px] font-bold">Private</span>
                <span className="text-[9px] text-neutral-400 mt-0.5">Only you</span>
              </button>

              <button
                type="button"
                onClick={() => setVisibility('unlisted')}
                className={`flex flex-col items-center justify-center p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                  visibility === 'unlisted'
                    ? 'bg-white/15 border-white text-white shadow-sm'
                    : 'bg-[#1e1e1e] border-white/5 text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Link2 className="w-4 h-4 mb-1" />
                <span className="text-[11px] font-bold">Unlisted</span>
                <span className="text-[9px] text-neutral-400 mt-0.5">Link only</span>
              </button>

              <button
                type="button"
                onClick={() => setVisibility('public')}
                className={`flex flex-col items-center justify-center p-2.5 rounded-lg border text-center transition-all cursor-pointer ${
                  visibility === 'public'
                    ? 'bg-white/15 border-white text-white shadow-sm'
                    : 'bg-[#1e1e1e] border-white/5 text-neutral-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <Globe className="w-4 h-4 mb-1" />
                <span className="text-[11px] font-bold">Public</span>
                <span className="text-[9px] text-neutral-400 mt-0.5">Profile & Search</span>
              </button>
            </div>
          </div>

          {/* Footer: Legal Disclaimer & White Save Pill */}
          <div className="flex items-center justify-between pt-2">
            <p className="text-[10px] text-neutral-400 max-w-xs leading-tight">
              By proceeding, you agree to give Vynity access to the image you choose to upload. Please make sure you have the right to upload the image.
            </p>

            <button
              type="submit"
              className="px-8 py-2.5 rounded-full bg-white hover:bg-neutral-100 text-black text-sm font-bold hover:scale-105 active:scale-95 transition-all shadow-xl"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
