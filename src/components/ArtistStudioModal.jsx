import React, { useState, useRef } from 'react';
import {
  X,
  Upload,
  Music,
  Image as ImageIcon,
  CheckCircle2,
  Disc,
  Mic2,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlaylists } from '../context/PlaylistContext';

export default function ArtistStudioModal({ isOpen, onClose, onTrackPublished }) {
  const { user, token, openAuthModal } = useAuth();
  const playlistContext = usePlaylists() || {};
  const showToast = typeof playlistContext.showToast === 'function' ? playlistContext.showToast : () => {};

  const [title, setTitle] = useState('');
  const [artistName, setArtistName] = useState(() => user?.displayName || user?.username || '');
  const [albumName, setAlbumName] = useState('Single');
  const [audioFile, setAudioFile] = useState(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [audioDuration, setAudioDuration] = useState(180);
  const [coverUrl, setCoverUrl] = useState('');
  const [lyrics, setLyrics] = useState('');
  const [bpm, setBpm] = useState('120');
  const [musicalKey, setMusicalKey] = useState('A Minor');
  const [vibe, setVibe] = useState('Underground Indie');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const audioFileInputRef = useRef(null);
  const coverFileInputRef = useRef(null);

  if (!isOpen) return null;

  // Handle local audio file selection & extract duration
  const handleAudioFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setAudioFile(file);
    const objectUrl = URL.createObjectURL(file);
    const tempAudio = new Audio(objectUrl);
    tempAudio.onloadedmetadata = () => {
      if (tempAudio.duration && !isNaN(tempAudio.duration)) {
        setAudioDuration(Math.round(tempAudio.duration));
      }
    };

    // Convert to Data URL so it is 100% self-contained and playable across tabs
    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      setAudioUrl(uploadEvent.target.result);
    };
    reader.readAsDataURL(file);

    if (!title) {
      // Suggest title from file name
      const nameWithoutExt = file.name.replace(/\.[^/.]+$/, '');
      setTitle(nameWithoutExt);
    }
  };

  // Handle local artwork image selection
  const handleCoverFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (uploadEvent) => {
      setCoverUrl(uploadEvent.target.result);
    };
    reader.readAsDataURL(file);
  };

  const isLrcSynced = /\[\d{1,2}:\d{2}/.test(lyrics);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('Please enter a track title');
      return;
    }
    if (!audioUrl) {
      showToast('Please select or upload an audio file');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/artist/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          artist: (artistName.trim() || user?.displayName || user?.username || 'Artist').slice(0, 55),
          album: albumName.trim() || 'Single',
          coverUrl: coverUrl || null,
          audioUrl,
          lyrics: lyrics.trim() || null,
          bpm: Number(bpm) || 120,
          musicalKey,
          vibe,
          duration: audioDuration,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to publish track');
      }

      showToast(`Published "${data.track.title}" to Vynity!`);
      window.dispatchEvent(new Event('vynity_tracks_updated'));
      if (onTrackPublished) onTrackPublished(data.track);
      onClose();
    } catch (err) {
      showToast(err.message || 'Error uploading track');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in select-none"
    >
      <div
        className="w-full max-w-2xl bg-[#181818] rounded-2xl p-6 sm:p-8 text-white border border-white/10 shadow-2xl relative animate-scale-up max-h-[92vh] overflow-y-auto scrollbar-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white text-black flex items-center justify-center shadow-lg">
              <Mic2 className="w-5 h-5 text-black" />
            </div>
            <div>
              <h2 className="text-xl font-black text-white tracking-tight">Artist Studio</h2>
              <p className="text-xs text-neutral-400">
                Upload original music & synchronized lyrics directly to your catalog
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!user ? (
          /* Sign-in requirement prompt */
          <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
            <Disc className="w-12 h-12 text-neutral-400 animate-spin-slow" />
            <div className="space-y-1 max-w-md">
              <h3 className="text-lg font-bold text-white">Sign In to Publish Music</h3>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Your uploaded tracks and synchronized lyrics are connected to your verified artist identity on Vynity.
              </p>
            </div>
            <button
              onClick={() => {
                onClose();
                openAuthModal('login');
              }}
              className="px-6 py-2.5 rounded-full bg-white text-black text-xs font-bold hover:bg-neutral-200 hover:scale-105 active:scale-95 transition-all cursor-pointer shadow-lg"
            >
              Log in or Sign up
            </button>
          </div>
        ) : (
          /* The Artist Track Upload Form */
          <form onSubmit={handleSubmit} className="space-y-6">
            
            {/* 1. Track Meta & Artwork Row */}
            <div className="flex flex-col sm:flex-row gap-5">
              
              {/* Artwork Box */}
              <div
                onClick={() => coverFileInputRef.current?.click()}
                className="group relative w-36 h-36 sm:w-44 sm:h-44 rounded-xl bg-[#242424] border border-white/10 flex flex-col items-center justify-center cursor-pointer overflow-hidden flex-shrink-0 shadow-lg hover:border-white/40 transition-colors"
              >
                {coverUrl ? (
                  <img src={coverUrl} alt="Cover Preview" className="w-full h-full object-cover" />
                ) : (
                  <div className="flex flex-col items-center justify-center text-neutral-400 gap-2 p-3 text-center">
                    <ImageIcon className="w-8 h-8 stroke-[1.5]" />
                    <span className="text-[11px] font-bold text-neutral-300">Upload Cover</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-white">
                  <Upload className="w-5 h-5 text-white" />
                  <span className="text-[11px] font-bold">Change Image</span>
                </div>
                <input
                  ref={coverFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCoverFileChange}
                  className="hidden"
                />
              </div>

              {/* Title, Artist, and Album Inputs */}
              <div className="flex-1 space-y-3.5">
                <div>
                  <label className="text-xs font-bold text-neutral-300 block mb-1">
                    Track Title <span className="text-white">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Song title (e.g. Midnight Reverie)"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#282828] border border-white/10 focus:border-white text-white placeholder-neutral-500 text-sm font-semibold focus:outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-neutral-300 block mb-1">
                    Artist Name <span className="text-neutral-500 font-normal">(max 55 chars)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={55}
                    value={artistName}
                    onChange={(e) => setArtistName(e.target.value)}
                    placeholder={user.displayName || user.username}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#282828] border border-white/10 focus:border-white text-white placeholder-neutral-500 text-sm font-semibold focus:outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-neutral-300 block mb-1">
                    Release / Album
                  </label>
                  <input
                    type="text"
                    value={albumName}
                    onChange={(e) => setAlbumName(e.target.value)}
                    placeholder="Single or Album title"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#282828] border border-white/10 focus:border-white text-white placeholder-neutral-500 text-sm font-semibold focus:outline-none transition-colors"
                  />
                </div>
              </div>
            </div>

            {/* 2. Audio File Upload Dropzone */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-neutral-300 block">
                Audio File (MP3, WAV, FLAC, M4A) <span className="text-white">*</span>
              </label>
              
              <div
                onClick={() => audioFileInputRef.current?.click()}
                className={`w-full p-4 rounded-xl border-2 border-dashed cursor-pointer transition-all flex flex-col items-center justify-center gap-2 ${
                  audioUrl
                    ? 'border-white/40 bg-white/5'
                    : 'border-white/15 hover:border-white/30 bg-[#202020]'
                }`}
              >
                {audioFile ? (
                  <div className="flex items-center gap-3 text-white">
                    <CheckCircle2 className="w-5 h-5 text-white flex-shrink-0" />
                    <span className="text-xs font-bold truncate max-w-sm">{audioFile.name}</span>
                    <span className="text-[11px] text-neutral-400 font-mono">
                      ({Math.floor(audioDuration / 60)}:{String(audioDuration % 60).padStart(2, '0')})
                    </span>
                  </div>
                ) : (
                  <>
                    <Upload className="w-6 h-6 text-neutral-400" />
                    <p className="text-xs font-bold text-white">
                      Click to choose audio file or drag & drop here
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      Supports direct playback in high quality across desktop & mobile
                    </p>
                  </>
                )}
                <input
                  ref={audioFileInputRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioFileChange}
                  className="hidden"
                />
              </div>
            </div>

            {/* 3. Synchronized Lyrics Editor */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-neutral-300">
                  Lyrics (Synchronized LRC or Plain Text)
                </label>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-white/10 text-neutral-300">
                  {isLrcSynced ? '✓ Synced Karaoke (LRC)' : 'Plain Text Lyrics'}
                </span>
              </div>
              <textarea
                rows={5}
                value={lyrics}
                onChange={(e) => setLyrics(e.target.value)}
                placeholder={`[00:12.30]First line of the song\n[00:16.85]Second line synchronized\n[00:21.40]Or just paste plain text lyrics!`}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#242424] border border-white/10 focus:border-white text-white placeholder-neutral-500 text-xs font-mono leading-relaxed focus:outline-none transition-colors"
              />
            </div>

            {/* 4. Acoustic Profile Calibration (BPM, Key, Vibe) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Tempo (BPM)
                </label>
                <input
                  type="number"
                  min={50}
                  max={240}
                  value={bpm}
                  onChange={(e) => setBpm(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#282828] border border-white/10 focus:border-white text-white text-xs font-mono font-bold focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Musical Key
                </label>
                <input
                  type="text"
                  value={musicalKey}
                  onChange={(e) => setMusicalKey(e.target.value)}
                  placeholder="e.g. C Minor"
                  className="w-full px-3 py-2 rounded-lg bg-[#282828] border border-white/10 focus:border-white text-white text-xs font-mono font-bold focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-neutral-400 block mb-1">
                  Acoustic Vibe
                </label>
                <input
                  type="text"
                  value={vibe}
                  onChange={(e) => setVibe(e.target.value)}
                  placeholder="e.g. Darkwave / Lo-Fi"
                  className="w-full px-3 py-2 rounded-lg bg-[#282828] border border-white/10 focus:border-white text-white text-xs font-semibold focus:outline-none"
                />
              </div>
            </div>

            {/* 5. Footer Buttons */}
            <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/[0.08]">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-full border border-white/20 hover:border-white text-xs font-bold text-white transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !title || !audioUrl}
                className="px-6 py-2 rounded-full bg-white hover:bg-neutral-200 disabled:opacity-40 text-black text-xs font-bold transition-all hover:scale-105 active:scale-95 cursor-pointer shadow-lg flex items-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Disc className="w-4 h-4 animate-spin text-black" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 fill-black" />
                    <span>Publish Track</span>
                  </>
                )}
              </button>
            </div>

          </form>
        )}

      </div>
    </div>
  );
}
