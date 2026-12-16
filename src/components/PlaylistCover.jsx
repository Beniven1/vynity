import React from 'react';
import { Music2 } from 'lucide-react';

function getGradientFromName(name = '') {
  const gradients = [
    'from-purple-900/70 via-purple-950/40 to-neutral-900',
    'from-emerald-900/70 via-emerald-950/40 to-neutral-900',
    'from-blue-900/70 via-blue-950/40 to-neutral-900',
    'from-rose-900/70 via-rose-950/40 to-neutral-900',
    'from-amber-900/70 via-amber-950/40 to-neutral-900',
    'from-indigo-900/70 via-indigo-950/40 to-neutral-900',
    'from-teal-900/70 via-teal-950/40 to-neutral-900',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return gradients[Math.abs(hash) % gradients.length];
}

export default function PlaylistCover({
  playlist,
  tracks = [],
  className = 'w-full h-full',
  iconSize = 'w-1/3 h-1/3',
}) {
  const plCover = playlist?.cover || playlist?.coverImage || playlist?.cover_url;

  // If playlist has a custom cover
  if (plCover && !playlist?.isAutoCover) {
    return (
      <img
        src={plCover}
        alt={playlist.name || 'Playlist cover'}
        className={`${className} object-cover`}
        loading="lazy"
      />
    );
  }

  // Get effective tracks list
  const effectiveTracks = (Array.isArray(tracks) && tracks.length > 0)
    ? tracks
    : (Array.isArray(playlist?.tracks) ? playlist.tracks : []);

  // Filter tracks that actually have valid cover images
  const tracksWithCover = effectiveTracks
    .map((t) => ({
      ...t,
      coverImg: t?.cover || t?.cover_url || t?.coverImage || t?.artwork,
    }))
    .filter((t) => t.coverImg && typeof t.coverImg === 'string' && t.coverImg.trim() !== '');

  // 4 or more tracks: 4-quadrant mosaic
  if (tracksWithCover.length >= 4) {
    return (
      <div className={`${className} grid grid-cols-2 grid-rows-2 overflow-hidden bg-[#1e1e1e]`}>
        {tracksWithCover.slice(0, 4).map((t, idx) => (
          <img
            key={idx}
            src={t.coverImg}
            alt=""
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ))}
      </div>
    );
  }

  // 1 to 3 tracks: use first track's cover
  if (tracksWithCover.length >= 1) {
    return (
      <img
        src={tracksWithCover[0].coverImg}
        alt={playlist?.name || 'Playlist cover'}
        className={`${className} object-cover`}
        loading="lazy"
      />
    );
  }

  // 0 tracks: elegant ambient gradient with music icon
  const bgGradient = getGradientFromName(playlist?.name || playlist?.id || 'Vynity');
  return (
    <div className={`${className} bg-gradient-to-br ${bgGradient} flex items-center justify-center text-white/50 border border-white/5`}>
      <Music2 className={`${iconSize} drop-shadow`} strokeWidth={1.75} />
    </div>
  );
}
