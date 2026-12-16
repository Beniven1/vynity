import React, { useEffect } from 'react';

export default function ConfirmDeleteModal({
  isOpen,
  title = 'Delete from Your Library?',
  itemName = 'this playlist',
  contextName = 'Your Library',
  verb = 'delete',
  confirmLabel = 'Delete',
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') onCancel();
      if (e.key === 'Enter') onConfirm();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onCancel, onConfirm]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px] animate-fade-in select-none"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-[430px] bg-white text-black rounded-2xl p-7 sm:p-8 shadow-2xl relative animate-scale-up border border-neutral-200"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-2xl font-bold text-neutral-950 tracking-tight leading-snug">
          {title}
        </h2>
        
        <p className="text-sm text-neutral-700 mt-2.5 font-normal leading-relaxed">
          This will {verb} <strong className="font-bold text-neutral-950">{itemName}</strong> from <strong className="font-bold text-neutral-950">{contextName}</strong>.
        </p>

        <div className="flex items-center justify-end gap-4 mt-8">
          <button
            type="button"
            onClick={onCancel}
            className="text-sm font-bold text-neutral-900 hover:text-black hover:scale-105 active:scale-95 px-4 py-2.5 transition-all cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="bg-[#e91429] hover:bg-[#ff1e32] text-white font-bold text-sm rounded-full px-7 py-3 hover:scale-105 active:scale-95 transition-all shadow-md shadow-[#e91429]/25 cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
