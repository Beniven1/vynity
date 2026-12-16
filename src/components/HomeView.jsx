import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Music,
} from 'lucide-react';
import { useAudio } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import { useAuth } from '../context/AuthContext';
import PlaylistCover from './PlaylistCover';

// ── Spotify Desktop Shelf Component ──
function SpotifyShelf({
  title,
  subtitle,
  tracks = [],
  currentTrack,
  isPlaying,
  onPlayTrack,
  onNavigateArtist,
  onShowAll,
  badgeText = null,
}) {
  const scrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 10);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 10);
  };

  useEffect(() => {
    checkScroll();
    const el = scrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll);
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [tracks]);

  const scrollByAmount = (direction) => {
    const el = scrollRef.current;
    if (!el) return;
    const amount = el.clientWidth * 0.75;
    el.scrollBy({
      left: direction === 'left' ? -amount : amount,
      behavior: 'smooth',
    });
  };

  if (!tracks || tracks.length === 0) return null;

  return (
    <section className="space-y-4 relative group/shelf">
      {/* ── Shelf Header ── */}
      <div className="flex items-end justify-between px-1">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white hover:underline cursor-pointer leading-tight">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-[#a7a7a7] mt-0.5 font-normal">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-3">
          {onShowAll && (
            <button
              onClick={onShowAll}
              className="text-xs font-bold text-[#b3b3b3] hover:text-white hover:underline tracking-wider uppercase cursor-pointer"
            >
              Show all
            </button>
          )}

          {/* Scroll Arrows */}
          <div className="hidden sm:flex items-center gap-1.5 opacity-0 group-hover/shelf:opacity-100 transition-opacity">
            <button
              onClick={() => scrollByAmount('left')}
              disabled={!canScrollLeft}
              className="w-8 h-8 rounded-full bg-[#181818] hover:bg-[#282828] disabled:opacity-20 disabled:pointer-events-none text-white flex items-center justify-center transition-all border border-white/5 cursor-pointer shadow-md"
              title="Previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => scrollByAmount('right')}
              disabled={!canScrollRight}
              className="w-8 h-8 rounded-full bg-[#181818] hover:bg-[#282828] disabled:opacity-20 disabled:pointer-events-none text-white flex items-center justify-center transition-all border border-white/5 cursor-pointer shadow-md"
              title="Next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ── Spotify Card Container Strip ── */}
      <div
        ref={scrollRef}
        className="flex gap-4 overflow-x-auto scrollbar-none scroll-smooth snap-x snap-mandatory py-1 px-1 -mx-1"
      >
        {tracks.map((track) => {
          const isCur = currentTrack?.id === track.id;
          const isCurPlaying = isCur && isPlaying;

          return (
            <div
              key={track.id}
              onClick={() => onPlayTrack(track, tracks, title)}
              className="group relative w-36 sm:w-44 md:w-48 flex-shrink-0 snap-start bg-[#181818] hover:bg-[#282828] p-3 sm:p-4 rounded-lg cursor-pointer transition-all duration-300 shadow-md flex flex-col justify-between"
            >
              {/* Artwork Container */}
              <div className="relative aspect-square w-full rounded-md overflow-hidden bg-[#242424] shadow-md mb-3">
                <img
                  src={track.cover || 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg'}
                  alt={track.title}
                  className="w-full h-full object-cover"
                />

                {/* Equalizer Indicator when currently playing */}
                {isCurPlaying && (
                  <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                    <span className="flex items-end gap-1 h-5">
                      <span className="w-1 bg-white animate-pulse h-full rounded-full" />
                      <span className="w-1 bg-white animate-pulse h-3 rounded-full" style={{ animationDelay: '.15s' }} />
                      <span className="w-1 bg-white animate-pulse h-4 rounded-full" style={{ animationDelay: '.3s' }} />
                    </span>
                  </div>
                )}

                {/* Platform Play Count Badge if present */}
                {track.play_count !== undefined && (
                  <div className="absolute top-2 left-2 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded text-[10px] font-bold text-white flex items-center gap-1 shadow-md">
                    <Flame className="w-3 h-3 fill-white" />
                    <span>{track.play_count} {track.play_count === 1 ? 'play' : 'plays'}</span>
                  </div>
                )}

                {/* Spotify Solid White Floating Play Button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTrack(track, tracks, title);
                  }}
                  className={`absolute right-2 bottom-2 w-12 h-12 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center shadow-2xl transition-all duration-300 cursor-pointer ${
                    isCurPlaying
                      ? 'opacity-100 scale-100'
                      : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 hover:scale-105 active:scale-95'
                  }`}
                  title={isCurPlaying ? 'Pause' : `Play ${track.title}`}
                >
                  {isCurPlaying ? (
                    <Pause className="w-6 h-6 fill-black text-black" />
                  ) : (
                    <Play className="w-6 h-6 fill-black text-black ml-0.5" />
                  )}
                </button>
              </div>

              {/* Title & Artist */}
              <div className="min-w-0">
                <p
                  className="text-sm sm:text-base font-bold truncate leading-tight text-white"
                  title={track.title}
                >
                  {track.title}
                </p>

                <p
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onNavigateArtist) onNavigateArtist(track.artist, track.artistId);
                  }}
                  className="text-xs text-[#a7a7a7] truncate mt-1 hover:text-white hover:underline cursor-pointer leading-snug"
                  title={track.artist}
                >
                  {track.artist}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function HomeView({ onNavigate, onNavigateArtist }) {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlay,
    queueHistory,
  } = useAudio();

  const { playlists, getPlaylistTracks } = usePlaylists();
  const { user } = useAuth();

  const userName = user ? user.displayName || user.username : 'Listener';

  // ── "Casual & Recents" Tracks (Strictly isolated from curated taste) ──
  const casualRecentsTracks = useMemo(() => {
    if (queueHistory && queueHistory.length > 0) {
      const seen = new Set();
      const list = [];
      for (const t of queueHistory) {
        if (!t || !t.id) continue;
        if (!seen.has(t.id)) {
          seen.add(t.id);
          list.push(t);
        }
      }
      return list.slice(0, 10);
    }
    return [];
  }, [queueHistory]);

  // Time-of-day greeting
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }, []);

  const handlePlayTrackWithContext = (track, contextTracks, contextName) => {
    if (currentTrack?.id === track.id) {
      togglePlay();
    } else {
      playTrack(track, contextTracks, contextName);
    }
  };

  // Top Quick Access Cards - User Playlists
  const quickAccessItems = useMemo(() => {
    const items = [];

    const customPls = (playlists || []).filter((p) => p.id !== 'liked-songs').slice(0, 6);
    customPls.forEach((pl) => {
      const plTracks = getPlaylistTracks ? getPlaylistTracks(pl.id) : (pl.tracks || []);
      const coverArt =
        pl.coverImage ||
        pl.cover ||
        pl.cover_url ||
        (Array.isArray(plTracks) && (plTracks[0]?.cover || plTracks[0]?.cover_url)) ||
        null;

      items.push({
        id: `pl-${pl.id}`,
        title: pl.name,
        type: 'playlist',
        playlist: pl,
        tracks: plTracks,
        cover: coverArt,
        action: () => onNavigate && onNavigate('playlist', pl.id),
      });
    });

    return items.slice(0, 6);
  }, [playlists, getPlaylistTracks, onNavigate]);

  return (
    <div className="text-white pb-32 px-4 sm:px-6 md:px-8 py-5 space-y-6 animate-fade-in max-w-7xl mx-auto">
      
      {/* ── Top Greeting ── */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
          {greeting}{user ? `, ${userName}` : ''}
        </h1>
      </div>

      {/* ── Spotify Filter Chips Row ── */}
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none py-0.5">
        <button className="px-3.5 py-1.5 rounded-full bg-white text-black text-xs font-bold transition-all shadow-sm">
          All
        </button>
        <button
          onClick={() => onNavigate && onNavigate('search')}
          className="px-3.5 py-1.5 rounded-full bg-[#242424] hover:bg-[#333] text-white text-xs font-bold transition-all border border-white/5 cursor-pointer"
        >
          Music
        </button>
      </div>

      {/* ── Spotify Classic Top 6 Quick Access Grid (2 Columns on Mobile) ── */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-3">
        {quickAccessItems.map((item) => (
          <div
            key={item.id}
            onClick={item.action}
            className="group h-14 sm:h-16 bg-[#282828]/70 hover:bg-[#383838] rounded-md transition-all duration-200 flex items-center cursor-pointer relative overflow-hidden shadow-sm"
          >
            {/* Left Cover / Icon */}
            <div className="h-14 w-14 sm:h-16 sm:w-16 min-w-[56px] sm:min-w-[64px] flex items-center justify-center flex-shrink-0 bg-[#333333] shadow-md overflow-hidden">
              {item.type === 'playlist' ? (
                <PlaylistCover
                  playlist={item.playlist}
                  tracks={item.tracks}
                  className="w-full h-full"
                  iconSize="w-6 h-6 sm:w-7 sm:h-7"
                />
              ) : item.cover ? (
                <img src={item.cover} alt={item.title} className="w-full h-full object-cover" />
              ) : item.coverGradient ? (
                <div className={`w-full h-full ${item.coverGradient} flex items-center justify-center`}>
                  {item.icon}
                </div>
              ) : (
                <Music className="w-5 h-5 sm:w-6 sm:h-6 text-neutral-400" />
              )}
            </div>

            {/* Title */}
            <span className="font-bold text-xs sm:text-sm text-white px-2.5 sm:px-4 truncate flex-1 leading-snug">
              {item.title}
            </span>

            {/* Hover Solid White Play Button (Desktop only) */}
            <div className="hidden sm:flex w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-black shadow-xl items-center justify-center opacity-0 group-hover:opacity-100 hover:scale-105 active:scale-95 transition-all mr-3 flex-shrink-0">
              <Play className="w-4 h-4 fill-black ml-0.5" />
            </div>
          </div>
        ))}
      </div>

      {/* ── Section: "Jump back in" ── */}
      {casualRecentsTracks.length > 0 && (
        <SpotifyShelf
          title="Jump back in"
          tracks={casualRecentsTracks}
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          onPlayTrack={handlePlayTrackWithContext}
          onNavigateArtist={onNavigateArtist}
        />
      )}

      {/* ── Empty State when no playlists or recent history yet ── */}
      {quickAccessItems.length === 0 && casualRecentsTracks.length === 0 && (
        <div className="bg-[#181818] border border-white/5 rounded-xl p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-white">Make Vynity yours</h2>
            <p className="text-sm text-[#a7a7a7]">
              No algorithms here — search for artists you love or create a playlist to build your home.
            </p>
          </div>
          <button
            onClick={() => onNavigate && onNavigate('search')}
            className="px-5 py-2.5 rounded-full bg-white text-black text-sm font-bold hover:scale-105 active:scale-95 transition-all cursor-pointer flex-shrink-0"
          >
            Find music
          </button>
        </div>
      )}

    </div>
  );
}
