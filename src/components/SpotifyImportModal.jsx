import React, { useState, useEffect } from 'react';
import {
  X,
  Download,
  Loader2,
  Music2,
  CheckCircle2,
  Clipboard,
  Sparkles,
} from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { preCachePlaylistLyrics } from '../services/downloadService';

export default function SpotifyImportModal({ isOpen, onClose, onImported }) {
  const { importSpotifyPlaylist } = usePlaylists();

  const [urlInput, setUrlInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [detectedFromClipboard, setDetectedFromClipboard] = useState(false);

  // Auto-detect playlist/album link in clipboard on open
  useEffect(() => {
    if (!isOpen) {
      setUrlInput('');
      setIsLoading(false);
      setError(null);
      setPreviewData(null);
      setDetectedFromClipboard(false);
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      navigator.clipboard
        .readText()
        .then((text) => {
          const t = (text || '').trim();
          if (
            t.includes('spotify.com') ||
            t.includes('youtube.com') ||
            t.includes('youtu.be') ||
            t.includes('music.apple.com') ||
            t.includes('itunes.apple.com') ||
            t.includes('soundcloud.com')
          ) {
            setUrlInput(t);
            setDetectedFromClipboard(true);
            handleFetchPreview(t);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFetchPreview = async (urlToFetch) => {
    const targetUrl = (urlToFetch || urlInput).trim();
    if (!targetUrl) return;

    setIsLoading(true);
    setError(null);
    setPreviewData(null);

    try {
      const endpoints = [
        `/api/playlists/universal-import?url=${encodeURIComponent(targetUrl)}`,
        `/api/universal-import?url=${encodeURIComponent(targetUrl)}`,
        `/api/spotify-import?url=${encodeURIComponent(targetUrl)}`
      ];

      let data = null;
      let lastErr = null;

      for (const ep of endpoints) {
        try {
          const res = await fetch(ep);
          const contentType = res.headers.get('content-type') || '';
          if (res.ok && contentType.includes('application/json')) {
            const json = await res.json();
            if (json && !json.error) {
              data = json;
              break;
            } else if (json && json.error) {
              lastErr = json.error;
            }
          }
        } catch (e) {
          lastErr = e.message;
        }
      }

      if (!data) {
        throw new Error(lastErr || 'Failed to inspect link. Ensure the playlist is public.');
      }

      setPreviewData(data);
    } catch (err) {
      setError(err.message || 'Could not fetch playlist. Please check the URL.');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasteFromClipboard = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      try {
        const text = await navigator.clipboard.readText();
        const t = (text || '').trim();
        if (t) {
          setUrlInput(t);
          setDetectedFromClipboard(true);
          handleFetchPreview(t);
        }
      } catch (err) {
        setError('Clipboard permission required to paste automatically.');
      }
    }
  };

  const handleInputChange = (e) => {
    const val = e.target.value;
    setUrlInput(val);
    setError(null);
    setDetectedFromClipboard(false);

    if (
      val.includes('open.spotify.com/') ||
      val.includes('music.youtube.com/') ||
      val.includes('youtube.com/playlist') ||
      val.includes('music.apple.com/')
    ) {
      handleFetchPreview(val);
    }
  };

  const handleConfirmImport = () => {
    if (!previewData) {
      if (urlInput.trim()) {
        handleFetchPreview(urlInput.trim());
      }
      return;
    }

    const newPlaylist = importSpotifyPlaylist(previewData);
    if (newPlaylist && previewData.tracks) {
      preCachePlaylistLyrics(previewData.tracks);
    }

    if (onImported && newPlaylist) {
      onImported(newPlaylist.id);
    }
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
          <h2 className="text-xl font-bold tracking-tight text-white">Import Playlist</h2>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConfirmImport();
          }}
          className="space-y-5"
        >
          <div className="flex flex-col sm:flex-row gap-4">
            
            {/* Artwork Preview Box */}
            <div className="w-40 h-40 bg-[#181818] rounded-md shadow-inner border border-white/5 flex flex-col items-center justify-center text-neutral-400 flex-shrink-0 relative overflow-hidden">
              {previewData?.cover ? (
                <img
                  src={previewData.cover}
                  alt={previewData.title || 'Playlist cover'}
                  className="w-full h-full object-cover rounded-md animate-fade-in"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 text-neutral-500">
                  <Download className="w-12 h-12 stroke-[1.4] text-white" />
                  <span className="text-[11px] font-semibold text-neutral-400">1-Tap Import</span>
                </div>
              )}

              {isLoading && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                  <Loader2 className="w-7 h-7 text-white animate-spin" />
                </div>
              )}
            </div>

            {/* Right: URL Input & Clean Playlist Details */}
            <div className="flex-1 space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-neutral-300">
                    Playlist or Album Link
                  </label>
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    className="flex items-center gap-1 text-[11px] font-bold text-neutral-400 hover:text-white cursor-pointer transition-colors"
                  >
                    <Clipboard className="w-3 h-3" />
                    <span>Paste link</span>
                  </button>
                </div>

                <input
                  autoFocus
                  type="text"
                  value={urlInput}
                  onChange={handleInputChange}
                  placeholder="Paste Spotify, YouTube Music, or Apple link..."
                  className="w-full px-3 py-2 rounded bg-[#3e3e3e] border border-transparent focus:border-white/30 text-white placeholder-neutral-400 text-xs sm:text-sm font-medium focus:outline-none transition-colors"
                />

                {detectedFromClipboard && (
                  <p className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold animate-fade-in">
                    <Sparkles className="w-3 h-3" />
                    <span>Auto-detected playlist link in clipboard!</span>
                  </p>
                )}

                {error && (
                  <p className="text-xs text-rose-400 font-medium leading-tight">
                    {error}
                  </p>
                )}

                {previewData && (
                  <div className="p-2.5 rounded bg-white/5 border border-white/10 space-y-1 animate-fade-in">
                    <p className="text-sm font-bold text-white truncate">
                      {previewData.title}
                    </p>
                    <p className="text-xs text-[#a7a7a7]">
                      {previewData.type === 'album' ? 'Album' : 'Playlist'} • {previewData.tracks?.length || 0} songs
                    </p>
                  </div>
                )}
              </div>

              {!previewData && !isLoading && (
                <p className="text-[11px] text-neutral-400 leading-snug">
                  Spotify, YouTube Music, & Apple Music playlists import directly with full artwork and instant playback.
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between pt-2">
            <p className="text-[10px] text-neutral-400 max-w-xs leading-tight">
              Playlists are private by default. You can change visibility anytime.
            </p>

            <button
              type="submit"
              disabled={isLoading || (!previewData && !urlInput.trim())}
              className="px-8 py-2.5 rounded-full bg-white hover:bg-neutral-100 disabled:opacity-40 disabled:pointer-events-none text-black text-sm font-bold hover:scale-105 active:scale-95 transition-all shadow-xl cursor-pointer"
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading...</span>
                </span>
              ) : previewData ? (
                'Import to Vynity'
              ) : (
                'Inspect'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
