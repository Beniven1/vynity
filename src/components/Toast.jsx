import React from 'react';
import { usePlaylists } from '../context/PlaylistContext';

export default function Toast() {
  const { toastMessage } = usePlaylists();
  if (!toastMessage) return null;

  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[90] pointer-events-none px-5 py-2.5 rounded-md bg-white text-neutral-950 text-xs sm:text-sm font-semibold shadow-2xl border border-black/10 flex items-center justify-center animate-fade-in select-none tracking-tight">
      <span>{toastMessage}</span>
    </div>
  );
}
