import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Flag, Check, AlertCircle, Loader2 } from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { useAudio } from '../context/AudioContext';
import { getDeviceId } from '../utils/deviceId';

const REPORT_CATEGORIES = [
  { id: 'AI-Generated Music', label: 'AI-Generated Music', description: 'Synthetic, robotic, or unauthorized AI voice clones / tracks' },
  { id: 'Inappropriate Content', label: 'Inappropriate Content', description: 'Offensive, harmful, or abusive metadata or audio' },
  { id: 'Bad / Corrupted Audio', label: 'Bad / Corrupted Audio', description: 'Distorted, muffled, low bit-rate, or loud digital static' },
  { id: 'Wrong Song', label: 'Wrong Song', description: 'Audio does not match the title, artist, or version listed' },
  { id: 'Broken Stream', label: 'Broken Stream', description: 'Playback fails, stalls, loops prematurely, or will not load' },
];

export default function ReportTrackModal({ isOpen, onClose, track }) {
  const { hideTrack, showToast } = usePlaylists();
  const { hideAndSkipTrack } = useAudio();

  const [category, setCategory] = useState('AI-Generated Music');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setCategory('AI-Generated Music');
    setNotes('');
    setError(null);
    setIsSubmitting(false);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !track) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const deviceId = getDeviceId();
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;

    try {
      const res = await fetch('/api/tracks/report', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          category,
          notes: notes.trim(),
          deviceId,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to submit report');
      }

      // Immediately hide track for this user only
      if (hideTrack) hideTrack(track.id);
      if (hideAndSkipTrack) hideAndSkipTrack(track.id);

      if (showToast) {
        showToast(`Report received. "${track.title}" is now hidden from your library.`);
      }

      onClose();
    } catch (err) {
      console.warn('[ReportTrack] Error submitting report:', err);
      // Even if network failed, hide locally for user so user experience is not stalled
      if (hideTrack) hideTrack(track.id);
      if (hideAndSkipTrack) hideAndSkipTrack(track.id);
      if (showToast) {
        showToast(`"${track.title}" is now hidden from your library.`);
      }
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const modalContent = (
    <div
      onClick={onClose}
      className="vynity-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vynity-modal-card max-w-lg"
      >
        {/* Header */}
        <div className="vynity-modal-header">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center flex-shrink-0 text-white">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white tracking-tight">Report Track</h2>
              <p className="text-[11px] text-neutral-400 truncate mt-0.5" title={`${track.title} - ${track.artist}`}>
                {track.title} <span className="text-neutral-500">•</span> {track.artist}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="vynity-close-btn"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto max-h-[75vh]">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-white/5 border border-white/15 text-neutral-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 text-white" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] font-mono font-bold text-neutral-400 uppercase tracking-wider mb-2">
                Reason for Report
              </label>
              <div className="space-y-2">
                {REPORT_CATEGORIES.map((cat) => {
                  const isSelected = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`w-full flex items-center justify-between p-3 rounded-2xl text-left transition-all cursor-pointer border ${
                        isSelected
                          ? 'bg-white text-black font-semibold border-white shadow-md'
                          : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.06] text-neutral-300'
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <div className="text-xs font-bold">{cat.label}</div>
                        <div
                          className={`text-[10px] truncate mt-0.5 ${
                            isSelected ? 'text-neutral-700' : 'text-neutral-400'
                          }`}
                        >
                          {cat.description}
                        </div>
                      </div>
                      <div
                        className={`w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors ${
                          isSelected
                            ? 'border-black bg-black text-white'
                            : 'border-white/20 bg-transparent'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Notes Field */}
            <div>
              <label className="block text-[11px] font-mono font-bold text-neutral-400 uppercase tracking-wider mb-1.5">
                Additional Notes <span className="text-neutral-500 font-normal lowercase">(optional)</span>
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tell us what is wrong with this track..."
                maxLength={500}
                className="w-full bg-[#121216] border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/40 transition-colors resize-none font-mono"
              />
            </div>

            {/* Notice */}
            <p className="text-[10px] text-neutral-400 leading-relaxed font-mono">
              Reported tracks are immediately hidden and skipped from your playback. Reports are saved in our database for admin moderation.
            </p>

            {/* Actions */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="vynity-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="vynity-btn-primary"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <span>Submit Report</span>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
