import React, { useState, useEffect } from 'react';
import {
  ChevronLeft,
  Play,
  Pause,
  Clock,
  Loader2,
  Disc,
} from 'lucide-react';
import { useAudio } from '../context/AudioContext';
import { fetchAlbumTracks } from '../services/artistService';
import { formatTotalDuration } from '../utils/formatTime';
import TrackMenu from './TrackMenu';

export default function AlbumView({
  album,
  onBack,
  onNavigateArtist,
}) {
  const { currentTrack, isPlaying, playTrack, togglePlay } = useAudio();

  const [albumData, setAlbumData] = useState(album);
  const [isLoading, setIsLoading] = useState(!album?.tracks || album.tracks.length === 0);

  useEffect(() => {
    if (!album?.id) return;

    if (!album.tracks || album.tracks.length === 0) {
      setIsLoading(true);
      fetchAlbumTracks(album.id)
        .then((fullAlbum) => {
          if (fullAlbum) {
            setAlbumData(fullAlbum);
            // Predictive Pre-Buffer: Silently pre-resolve first 3 album tracks for instant playback
            (fullAlbum.tracks || []).slice(0, 3).forEach((item) => {
              if (item && !item.videoId && item.artist && item.title) {
                fetch(`/api/yt-resolve?q=${encodeURIComponent(item.artist + ' ' + item.title)}&artist=${encodeURIComponent(item.artist)}&title=${encodeURIComponent(item.title)}&duration=${item.duration || 0}`)
                  .then((r) => (r.ok ? r.json() : null))
                  .then((d) => {
                    if (d?.videoId) {
                      item.videoId = d.videoId;
                      item._allIds = d.allIds;
                    }
                  })
                  .catch(() => {});
              }
            });
          }
          setIsLoading(false);
        })
        .catch((err) => {
          console.warn('Failed loading album details:', err);
          setIsLoading(false);
        });
    } else {
      setAlbumData(album);
      setIsLoading(false);
    }
  }, [album]);

  if (!albumData) {
    return (
      <div className="p-8 text-center text-white">
        <p className="text-base font-semibold">Album not found.</p>
        <button
          onClick={onBack}
          className="mt-4 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold"
        >
          Go Back
        </button>
      </div>
    );
  }

  const tracks = albumData.tracks || [];
  const totalSeconds = tracks.reduce((acc, t) => acc + (t?.duration || 0), 0);
  const isThisAlbumPlaying =
    isPlaying && currentTrack && tracks.some((t) => t.id === currentTrack.id);

  const handlePlayAlbum = () => {
    if (tracks.length === 0) return;
    if (isThisAlbumPlaying) {
      togglePlay();
    } else {
      playTrack(tracks[0], tracks, albumData.name);
    }
  };

  const handlePlayTrack = (track) => {
    if (currentTrack?.id === track.id) {
      togglePlay();
    } else {
      playTrack(track, tracks, albumData.name);
    }
  };

  return (
    <div className="text-white pb-28 animate-fade-in">
      
      {/* ── Top Back Button ── */}
      <div className="px-6 sm:px-8 pt-4 pb-2">
        <button
          onClick={onBack}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white text-xs font-semibold transition-colors border border-white/5"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back</span>
        </button>
      </div>

      {/* ── Album Header Banner ── */}
      <div className="px-6 sm:px-8 pt-6 pb-6 flex flex-col sm:flex-row items-center sm:items-end gap-6 bg-gradient-to-b from-[#1c1d22] to-transparent">
        {/* Album Artwork */}
        <div className="w-48 h-48 sm:w-56 sm:h-56 rounded-xl overflow-hidden shadow-2xl flex-shrink-0 bg-neutral-900 border border-white/10">
          <img
            src={albumData.cover}
            alt={albumData.name}
            className="w-full h-full object-cover"
          />
        </div>

        {/* Metadata */}
        <div className="flex-1 text-center sm:text-left min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-white/80">
            Album
          </span>
          <h1 className="text-2xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-tight mt-1 mb-2 line-clamp-2">
            {albumData.name}
          </h1>
          <div className="flex items-center justify-center sm:justify-start gap-2 text-xs sm:text-sm text-neutral-300 font-medium">
            <span
              onClick={() => onNavigateArtist && onNavigateArtist(albumData.artist, albumData.artistId)}
              className="font-bold text-white hover:underline cursor-pointer"
            >
              {albumData.artist}
            </span>
            <span>•</span>
            <span>{albumData.year}</span>
            <span>•</span>
            <span>{tracks.length} songs, {formatTotalDuration(totalSeconds)}</span>
          </div>
        </div>
      </div>

      {/* ── Action Buttons ── */}
      <div className="px-6 sm:px-8 py-5 flex items-center gap-5">
        <button
          onClick={handlePlayAlbum}
          disabled={tracks.length === 0}
          className="w-14 h-14 rounded-full bg-white hover:bg-neutral-200 hover:scale-105 active:scale-95 disabled:opacity-40 text-black flex items-center justify-center shadow-xl transition-all cursor-pointer"
          title={isThisAlbumPlaying ? 'Pause' : 'Play Album'}
        >
          {isThisAlbumPlaying ? (
            <Pause className="w-6 h-6 fill-black text-black" />
          ) : (
            <Play className="w-6 h-6 fill-black text-black ml-0.5" />
          )}
        </button>
      </div>

      {/* ── Album Tracklist Table ── */}
      <div className="px-6 sm:px-8">
        {isLoading ? (
          <div className="flex items-center justify-center py-20 gap-3 text-neutral-400">
            <Loader2 className="w-6 h-6 animate-spin text-white" />
            <span className="text-sm">Loading album tracks...</span>
          </div>
        ) : tracks.length > 0 ? (
          <div className="space-y-1">
            {/* Table Header */}
            <div className="grid grid-cols-[2.5rem_1fr_auto] sm:grid-cols-[2.5rem_1fr_auto] px-3 pb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500 border-b border-white/[0.06]">
              <span className="text-center">#</span>
              <span>Title</span>
              <span className="flex items-center justify-end pr-8">
                <Clock className="w-3.5 h-3.5" />
              </span>
            </div>

            {/* Track Rows */}
            {tracks.map((track, idx) => {
              const isCur = currentTrack?.id === track.id;
              const isCurPlaying = isCur && isPlaying;

              return (
                <div
                  key={track.id || idx}
                  onClick={() => handlePlayTrack(track)}
                  className={`group grid grid-cols-[2.5rem_1fr_auto] items-center px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                    isCur
                      ? 'bg-white/10 text-white font-semibold'
                      : 'hover:bg-white/[0.06] text-neutral-200'
                  }`}
                >
                  {/* Track Number / Play Icon */}
                  <div className="flex items-center justify-center text-xs font-mono">
                    {isCurPlaying ? (
                      <span className="flex items-end gap-0.5 h-3">
                        <span className="w-0.5 bg-white animate-pulse h-full rounded-full" />
                        <span className="w-0.5 bg-white animate-pulse h-2 rounded-full" style={{ animationDelay: '.15s' }} />
                        <span className="w-0.5 bg-white animate-pulse h-2.5 rounded-full" style={{ animationDelay: '.3s' }} />
                      </span>
                    ) : (
                      <>
                        <span className={`group-hover:hidden ${isCur ? 'text-white font-bold' : 'text-neutral-500'}`}>
                          {track.trackNumber || idx + 1}
                        </span>
                        <Play className="w-3.5 h-3.5 text-white fill-white hidden group-hover:block ml-0.5" />
                      </>
                    )}
                  </div>

                  {/* Title & Artist */}
                  <div className="min-w-0 pr-4">
                    <p className={`text-sm truncate leading-tight ${isCur ? 'text-white font-bold' : 'text-white'}`}>
                      {track.title}
                    </p>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">
                      {track.artist}
                    </p>
                  </div>

                  {/* Duration, 3-dots */}
                  <div className="flex items-center gap-3 justify-self-end text-neutral-400">
                    <span className="text-xs font-mono tabular-nums w-10 text-right">
                      {track.formattedDuration}
                    </span>

                    <TrackMenu
                      track={track}
                      onNavigateArtist={onNavigateArtist}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-neutral-400 py-10 text-center">
            No tracks found for this album.
          </p>
        )}
      </div>

    </div>
  );
}
