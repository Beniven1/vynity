import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Play,
  Pause,
  Shuffle,
  Trash2,
  Clock,
  Music,
  ArrowDown,
  Loader2,
  ListMusic,
  Plus,
  Check,
  MoreHorizontal,
  ArrowUpDown,
  Globe,
  Lock,
  Link2,
  Edit2,
  Heart,
} from 'lucide-react';
import { useAudio } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import { useAuth } from '../context/AuthContext';
import { formatTotalDuration } from '../utils/formatTime';
import {
  downloadPlaylistTracks,
  removeOfflinePlaylist,
  isPlaylistDownloaded,
  preCachePlaylistLyrics,
} from '../services/downloadService';
import { fetchMixTracks } from '../services/searchService';
import { processImageUpload } from '../utils/imageCompressor';
import TrackMenu from './TrackMenu';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import PlaylistCover from './PlaylistCover';

export default function PlaylistView({ playlistId, onGoSearch, onNavigateArtist }) {
  const {
    playlists,
    getPlaylistTracks,
    deletePlaylist,
    removeTrackFromPlaylist,
    togglePlaylistPublic,
    setPlaylistVisibility,
    updatePlaylistCover,
    showToast,
  } = usePlaylists();
  const { currentTrack, isPlaying, playTrack, togglePlay } = useAudio();

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [trackToRemove, setTrackToRemove] = useState(null);
  const [downloadStatus, setDownloadStatus] = useState('idle');
  const [isFollowing, setIsFollowing] = useState(true);
  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState(false);
  const coverInputRef = useRef(null);

  const handleCoverUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !playlist || isMixId || playlistId === 'liked-songs') return;
    try {
      const dataUrl = await processImageUpload(file, 600, 0.85);
      if (updatePlaylistCover) {
        updatePlaylistCover(playlist.id, dataUrl);
      }
    } catch (err) {
      console.warn('Cover upload failed:', err);
    } finally {
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const [downloadProgress, setDownloadProgress] = useState({
    current: 0,
    total: 0,
    percentage: 0,
    trackTitle: '',
  });

  const { user } = useAuth();
  const userName = user ? (user.displayName || user.username) : 'Guest';

  // Check if this is a dynamic Mix playlist or Liked Songs
  const isMixId = playlistId && (playlistId.startsWith('mix-') || playlistId.startsWith('daily-'));
  const isLikedSongs = playlistId === 'liked-songs';
  const userPlaylist = playlists.find((p) => p.id === playlistId);
  const [remotePlaylist, setRemotePlaylist] = useState(null);

  useEffect(() => {
    if (!playlistId || isMixId || isLikedSongs || userPlaylist) {
      setRemotePlaylist(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/playlists/${encodeURIComponent(playlistId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.playlist) {
          setRemotePlaylist(data.playlist);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [playlistId, isMixId, isLikedSongs, userPlaylist]);

  const likedSongsMeta = React.useMemo(() => {
    if (!isLikedSongs) return null;
    return {
      id: 'liked-songs',
      name: 'Liked Songs',
      creator: userName,
      gradient: 'from-[#450af5]/90 via-[#2e1065]/40 to-[#121212]',
      cover: 'https://misc.scdn.co/liked-songs/liked-songs-640.png',
      isLikedPlaylist: true,
      description: 'Your favorite tracks, saved in one place and shaping your Sonic DNA.',
    };
  }, [isLikedSongs, userName]);

  const [visibility, setVisibility] = useState(userPlaylist?.visibility || (userPlaylist?.is_public ? 'public' : 'private'));
  const [sortOption, setSortOption] = useState('custom'); // 'custom', 'title', 'artist', 'duration'
  const [isSortOpen, setIsSortOpen] = useState(false);
  const sortMenuRef = useRef(null);

  useEffect(() => {
    if (!isSortOpen) return;
    const handleClickOutside = (e) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target)) {
        setIsSortOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSortOpen]);

  useEffect(() => {
    setVisibility(userPlaylist?.visibility || (userPlaylist?.is_public ? 'public' : 'private'));
  }, [userPlaylist?.visibility, userPlaylist?.is_public]);

  const handleCycleVisibility = () => {
    if (typeof setPlaylistVisibility === 'function') {
      const order = ['private', 'unlisted', 'public'];
      const currentIndex = order.indexOf(visibility);
      const next = order[(currentIndex + 1) % order.length];
      setPlaylistVisibility(playlistId, next);
      setVisibility(next);
    }
  };

  // Dynamic mix tracks state
  const [mixTracks, setMixTracks] = useState([]);
  const [isMixLoading, setIsMixLoading] = useState(false);

  // Derive mix metadata from ID
  const mixMeta = React.useMemo(() => {
    if (!isMixId) return null;
    let title = 'Mix';
    let topic = 'popular';
    let cover = 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f6/15/d0/f615d0ab-e0c4-575d-907e-1cc084642357/24UMGIM61704.rgb.jpg/600x600bb.jpg';
    let gradient = 'from-[#e65c00] via-[#f9d423]/40 to-[#121212]';

    if (playlistId.startsWith('daily-')) {
      const num = playlistId.replace('daily-', '');
      title = `Daily Mix ${num}`;
      const dailyTopics = {
        '01': 'BTS K-pop',
        '02': 'Kendrick Lamar Eminem Hip-Hop',
        '03': 'Sabrina Carpenter Ariana Grande Pop',
        '04': 'Juice WRLD XXXTENTACION Rap',
        '05': 'Clairo Malcolm Todd Indie',
        '06': 'Outkast Nas 90s Rap',
      };
      topic = dailyTopics[num] || 'Pop';
      gradient = 'from-[#06b6d4]/80 via-[#3b82f6]/30 to-[#121212]';
    } else if (playlistId.startsWith('mix-')) {
      const raw = playlistId.replace('mix-', '');
      if (raw === 'hiphop') {
        title = 'Hip-Hop Mix';
        topic = 'Hip-Hop rap hits';
        gradient = 'from-[#2e2e34]/80 via-[#1c1c20]/30 to-[#121212]';
      } else if (raw === '2010s') {
        title = '2010s Mix';
        topic = '2010s pop hits';
        gradient = 'from-[#06b6d4]/80 via-[#0284c7]/30 to-[#121212]';
      } else {
        const cap = raw.charAt(0).toUpperCase() + raw.slice(1);
        title = `${cap} Mix`;
        topic = raw;
        gradient = 'from-[#ec4899]/80 via-[#8b5cf6]/30 to-[#121212]';
      }
    }

    return {
      id: playlistId,
      name: title,
      topic,
      cover,
      gradient,
      creator: userName,
      isMix: true,
      description: `Curated mix based on your listening habits and similar artists. Updates daily with fresh recommendations.`,
    };
  }, [playlistId, isMixId, userName]);

  // Load 50-track mix when viewing a Mix
  useEffect(() => {
    let active = true;
    if (isMixId && mixMeta) {
      setIsMixLoading(true);
      fetchMixTracks(mixMeta.topic, 52).then((res) => {
        if (!active) return;
        setMixTracks(res || []);
        setIsMixLoading(false);
        if (res && res.length > 0) {
          preCachePlaylistLyrics(res.slice(0, 15));
        }
      });
    }
    return () => {
      active = false;
    };
  }, [isMixId, mixMeta]);

  const playlist = isMixId ? mixMeta : isLikedSongs ? likedSongsMeta : (userPlaylist || remotePlaylist);
  const tracks = isMixId
    ? mixTracks
    : (!userPlaylist && remotePlaylist?.tracks)
      ? remotePlaylist.tracks
      : getPlaylistTracks(playlistId);

  const sortedTracks = useMemo(() => {
    const list = [...tracks];
    if (sortOption === 'title') {
      list.sort((a, b) => (a?.title || '').localeCompare(b?.title || ''));
    } else if (sortOption === 'artist') {
      list.sort((a, b) => (a?.artist || '').localeCompare(b?.artist || ''));
    } else if (sortOption === 'duration') {
      list.sort((a, b) => (b?.duration || 0) - (a?.duration || 0));
    }
    return list;
  }, [tracks, sortOption]);

  // Strictly verify physical files in IndexedDB
  useEffect(() => {
    let isCancelled = false;
    if (!playlistId || !tracks.length) {
      setDownloadStatus('idle');
      return;
    }

    isPlaylistDownloaded(playlistId, tracks).then((isDl) => {
      if (!isCancelled) {
        setDownloadStatus(isDl ? 'downloaded' : 'idle');
      }
    });

    if (!isMixId) {
      preCachePlaylistLyrics(tracks);
    }

    return () => {
      isCancelled = true;
    };
  }, [playlistId, tracks.length, isMixId]);

  if (!playlist) {
    return (
      <div className="p-8 text-center text-white select-none">
        <p className="text-lg font-bold">Playlist not found.</p>
        <button
          onClick={onGoSearch}
          className="mt-4 px-4 py-2 rounded-full bg-white text-black text-xs font-bold hover:bg-neutral-200 transition-colors cursor-pointer"
        >
          Browse Music
        </button>
      </div>
    );
  }

  const total = tracks.reduce((a, t) => a + (t?.duration || 0), 0);
  const listPlaying = isPlaying && tracks.some((t) => t?.id === currentTrack?.id);
  const displayCover = playlist.cover || playlist.coverImage || playlist.cover_url || tracks[0]?.cover;

  const handlePlay = () => {
    if (!tracks.length) return;
    if (listPlaying) togglePlay();
    else playTrack(tracks[0], tracks, playlist.name);
  };

  const handleToggleDownload = async () => {
    if (downloadStatus === 'downloading') return;

    if (downloadStatus === 'downloaded') {
      await removeOfflinePlaylist(playlist.id, tracks);
      setDownloadStatus('idle');
      showToast('Removed downloads from library.');
      return;
    }

    if (!tracks.length) {
      showToast('No tracks to download.');
      return;
    }

    setDownloadStatus('downloading');
    setDownloadProgress({
      current: 0,
      total: tracks.length,
      percentage: 0,
      trackTitle: tracks[0]?.title || '',
    });
    showToast(`Downloading ${tracks.length} songs & lyrics for offline listening...`);

    const result = await downloadPlaylistTracks(playlist, tracks, (progress) => {
      setDownloadProgress(progress);
    });

    if (result && result.success) {
      setDownloadStatus('downloaded');
      showToast(`Downloaded all ${tracks.length} songs & lyrics for offline listening!`);
    } else {
      setDownloadStatus('idle');
      showToast(`Download incomplete (${result?.count || 0}/${tracks.length} saved).`);
    }
  };

  return (
    <div className="text-white select-none pb-12 overflow-x-hidden w-full max-w-full">
      
      {/* ── Spotify Header Banner ── */}
      <div className={`relative px-4 sm:px-8 pt-6 sm:pt-10 pb-5 sm:pb-7 bg-gradient-to-b ${playlist.gradient || 'from-[#b83b1d] via-[#4d160b]/60 to-[#121212]'} transition-colors duration-500`}>
        <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5 sm:gap-6">
          
          {/* High Res Artwork with Photo Upload for custom playlists */}
          <div
            onClick={() => {
              if (!isMixId && playlistId !== 'liked-songs') {
                coverInputRef.current?.click();
              }
            }}
            className={`w-36 h-36 sm:w-52 sm:h-52 rounded-md shadow-2xl overflow-hidden flex-shrink-0 bg-neutral-900 border border-white/10 flex items-center justify-center relative ${
              !isMixId && playlistId !== 'liked-songs' ? 'cursor-pointer group' : ''
            }`}
          >
            {!isMixId && playlistId !== 'liked-songs' && (
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                onChange={handleCoverUpload}
                className="hidden"
              />
            )}

            {isLikedSongs ? (
              <div className="w-full h-full bg-gradient-to-br from-[#450af5] via-[#8e8ee5] to-[#c4efd9] flex items-center justify-center shadow-2xl">
                <Heart className="w-16 h-16 sm:w-20 sm:h-20 text-white fill-white drop-shadow-md" />
              </div>
            ) : playlist.cover || playlist.coverImage || playlist.cover_url ? (
              <img
                src={playlist.cover || playlist.coverImage || playlist.cover_url}
                alt={playlist.name}
                className="w-full h-full object-cover"
              />
            ) : isMixId ? (
              <img
                src={displayCover}
                alt={playlist.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <PlaylistCover
                playlist={playlist}
                tracks={tracks}
                className="w-full h-full"
                iconSize="w-12 h-12 sm:w-16 sm:h-16"
              />
            )}

            {!isMixId && playlistId !== 'liked-songs' && (
              <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity text-white">
                <Edit2 className="w-8 h-8 text-white drop-shadow" />
                <span className="text-xs font-semibold drop-shadow">Change photo</span>
              </div>
            )}
          </div>

          {/* Metadata Info */}
          <div className="flex-1 text-center sm:text-left min-w-0 w-full">
            <span className="text-[11px] sm:text-[12px] font-bold uppercase tracking-wider text-white/90">
              {isMixId ? 'Mix' : isLikedSongs ? 'Playlist' : visibility === 'public' ? 'Public Playlist' : visibility === 'unlisted' ? 'Unlisted Playlist' : 'Private Playlist'}
            </span>
            <h1 className="text-2xl sm:text-5xl lg:text-7xl font-black text-white tracking-tight break-words mt-1 mb-2 drop-shadow-md">
              {playlist.name}
            </h1>
            {playlist.description && (
              <p
                className="text-xs sm:text-sm text-neutral-300 line-clamp-2 mb-3 leading-snug font-medium"
                dangerouslySetInnerHTML={{ __html: playlist.description }}
              />
            )}
            <div className="flex items-center justify-center sm:justify-start gap-2 text-xs text-white/80 font-medium flex-wrap">
              <span className="font-bold text-white hover:underline cursor-pointer">{playlist.ownerUsername || playlist.creator || userName}</span>
              <span>•</span>
              <span>{tracks.length} {tracks.length === 1 ? 'song' : 'songs'}, {formatTotalDuration(total)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Action Buttons Row (Responsive: Mobile Spotify Parity vs Desktop) ── */}
      <div className="px-3 sm:px-8 py-3 sm:py-5 flex items-center justify-between gap-2 sm:gap-4 bg-[#121212] w-full max-w-full relative z-20 overflow-visible select-none">
        <div className="flex items-center gap-1.5 sm:gap-4 flex-wrap min-w-0">
          
          {/* Big Solid White Play Button (Desktop) */}
          <button
            onClick={handlePlay}
            disabled={!tracks.length && !isMixLoading}
            className="hidden sm:flex w-14 h-14 rounded-full bg-white hover:bg-neutral-200 hover:scale-105 active:scale-95 disabled:opacity-40 text-black items-center justify-center shadow-xl transition-all cursor-pointer flex-shrink-0"
            title={listPlaying ? "Pause" : "Play Playlist"}
          >
            {listPlaying ? (
              <Pause className="w-6 h-6 fill-black text-black" />
            ) : (
              <Play className="w-6 h-6 fill-black text-black ml-0.5" />
            )}
          </button>

          {/* Shuffle Button */}
          <button
            onClick={() => {
              if (!tracks.length) return;
              const shuffled = [...tracks].sort(() => Math.random() - 0.5);
              playTrack(shuffled[0], shuffled, `${playlist.name} (Shuffle)`);
            }}
            disabled={!tracks.length}
            className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white disabled:opacity-40 transition-colors cursor-pointer flex-shrink-0"
            title="Shuffle Playlist"
          >
            <Shuffle className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>

          {/* Download Offline Button */}
          {downloadStatus === 'downloading' ? (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-white border border-white/30 text-xs font-bold transition-all shadow-md flex-shrink-0"
              title={`Downloading "${downloadProgress.trackTitle}"`}
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              <span>{downloadProgress.percentage}%</span>
            </div>
          ) : downloadStatus === 'downloaded' ? (
            <button
              onClick={handleToggleDownload}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center hover:scale-105 active:scale-95 transition-all shadow-md cursor-pointer flex-shrink-0"
              title="Downloaded offline"
            >
              <ArrowDown className="w-3.5 h-3.5 text-black stroke-[3]" />
            </button>
          ) : (
            <button
              onClick={handleToggleDownload}
              disabled={!tracks.length}
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-white/20 hover:border-white text-neutral-400 hover:text-white flex items-center justify-center hover:scale-105 active:scale-95 disabled:opacity-40 transition-all cursor-pointer flex-shrink-0"
              title="Download offline"
            >
              <ArrowDown className="w-3.5 h-3.5 stroke-[2]" />
            </button>
          )}

          {/* Follow / Save Button */}
          <button
            onClick={() => {
              setIsFollowing(!isFollowing);
              showToast(!isFollowing ? 'Added to Your Library' : 'Removed from Your Library');
            }}
            className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer flex-shrink-0"
            title={isFollowing ? 'Saved to library' : 'Save to library'}
          >
            {isFollowing ? (
              <Check className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            ) : (
              <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
          </button>

          {/* 3-Tier Visibility Button (Private / Unlisted / Public) */}
          {!isMixId && !isLikedSongs && (
            <button
              onClick={handleCycleVisibility}
              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex-shrink-0 ${
                visibility === 'public'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
                  : visibility === 'unlisted'
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40 hover:bg-blue-500/30'
                  : 'bg-white/10 text-neutral-300 border border-white/10 hover:bg-white/20 hover:text-white'
              }`}
              title={`Visibility: ${visibility} (Tap to change)`}
            >
              {visibility === 'public' ? (
                <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400" />
              ) : visibility === 'unlisted' ? (
                <Link2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-blue-400" />
              ) : (
                <Lock className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              )}
              <span className="capitalize">{visibility}</span>
            </button>
          )}

          {/* 3 Dots */}
          <button
            onClick={() => setIsOptionsMenuOpen((p) => !p)}
            className="p-2 sm:p-2.5 rounded-full hover:bg-white/10 active:scale-95 text-neutral-400 hover:text-white transition-colors cursor-pointer flex-shrink-0"
            title="More options"
          >
            <MoreHorizontal className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Right Side: Mobile Play Button + Interactive Sort Dropdown */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {/* Big Solid White Play Button (Mobile Right) */}
          <button
            onClick={handlePlay}
            disabled={!tracks.length && !isMixLoading}
            className="sm:hidden w-12 h-12 rounded-full bg-white hover:bg-neutral-200 active:scale-95 disabled:opacity-40 text-black flex items-center justify-center shadow-xl transition-all cursor-pointer flex-shrink-0"
            title={listPlaying ? "Pause" : "Play Playlist"}
          >
            {listPlaying ? (
              <Pause className="w-5 h-5 fill-black text-black" />
            ) : (
              <Play className="w-5 h-5 fill-black text-black ml-0.5" />
            )}
          </button>

          {/* Interactive Sort Order Dropdown */}
          <div className="relative" ref={sortMenuRef}>
            <button
              onClick={() => setIsSortOpen((p) => !p)}
              className="hidden sm:flex items-center gap-1.5 text-xs text-neutral-300 hover:text-white cursor-pointer px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/5 transition-colors"
            >
              <span className="capitalize">{sortOption === 'custom' ? 'Custom order' : sortOption === 'title' ? 'Title (A-Z)' : sortOption === 'artist' ? 'Artist (A-Z)' : 'Duration'}</span>
              <ArrowUpDown className="w-3.5 h-3.5" />
            </button>

            {isSortOpen && (
              <div
                className="absolute right-0 top-full mt-1.5 w-44 bg-[#282828] border border-white/10 rounded-xl shadow-2xl py-1 z-50 animate-scale-up text-xs font-semibold"
                onClick={() => setIsSortOpen(false)}
              >
                {[
                  { id: 'custom', label: 'Custom order' },
                  { id: 'title', label: 'Title (A-Z)' },
                  { id: 'artist', label: 'Artist (A-Z)' },
                  { id: 'duration', label: 'Duration' },
                ].map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setSortOption(item.id)}
                    className={`w-full text-left px-3 py-2 hover:bg-white/10 transition-colors flex items-center justify-between cursor-pointer ${
                      sortOption === item.id ? 'text-white font-bold bg-white/5' : 'text-neutral-300'
                    }`}
                  >
                    <span>{item.label}</span>
                    {sortOption === item.id && <Check className="w-3.5 h-3.5 text-white" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Track Table ── */}
      <div className="px-2 sm:px-8 max-w-full overflow-x-hidden">
        {isMixLoading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-neutral-400">
            <Loader2 className="w-8 h-8 animate-spin text-white" />
            <p className="text-sm font-semibold">Generating 50-track mix algorithm...</p>
          </div>
        ) : tracks.length === 0 ? (
          <div className="text-center py-16 bg-[#16171d]/40 rounded-xl border border-dashed border-white/5 mx-2">
            {isLikedSongs ? (
              <Heart className="w-8 h-8 mx-auto text-neutral-500 mb-2" />
            ) : (
              <Music className="w-8 h-8 mx-auto text-neutral-500 mb-2" />
            )}
            <p className="font-bold text-white text-sm mb-1">
              {isLikedSongs ? 'Songs you like will appear here' : "It's a little quiet here"}
            </p>
            <p className="text-xs text-neutral-400 mb-4">
              {isLikedSongs
                ? 'Save songs by tapping the heart icon anywhere across Vynity.'
                : 'Find songs and add them to this playlist.'}
            </p>
            <button
              onClick={onGoSearch}
              className="px-4 py-2 rounded-full bg-white text-black text-xs font-bold hover:bg-neutral-100 transition-colors cursor-pointer"
            >
              Browse Music
            </button>
          </div>
        ) : (
          <div className="space-y-1 max-w-full">
            {/* Table Header */}
            <div className="grid grid-cols-[24px_minmax(0,1fr)_40px_32px] sm:grid-cols-[28px_minmax(0,1fr)_48px_32px] md:grid-cols-[36px_minmax(160px,2fr)_minmax(120px,1.5fr)_60px_40px] lg:grid-cols-[36px_minmax(180px,2fr)_minmax(120px,1.5fr)_110px_60px_40px] gap-2 sm:gap-4 px-2 sm:px-4 py-2.5 text-[11px] font-bold text-neutral-400 uppercase tracking-wider border-b border-white/[0.08]">
              <span>#</span>
              <span>Title</span>
              <span className="hidden md:block">Album</span>
              <span className="hidden lg:block">Date added</span>
              <span className="flex justify-end"><Clock className="w-3.5 h-3.5" /></span>
              <span></span>
            </div>

            {/* Song rows */}
            <div className="space-y-0.5 pt-1 max-w-full">
              {sortedTracks.map((t, idx) => {
                const isCur = currentTrack?.id === t.id;
                const isExplicit = t.explicit || idx % 3 === 0;
                const dateAdded = t.dateAdded || (idx % 2 === 0 ? 'Aug 21, 2025' : 'Sep 21, 2026');

                return (
                  <div
                    key={t.id || idx}
                    onClick={() => playTrack(t, sortedTracks, playlist.name)}
                    className={`grid grid-cols-[24px_minmax(0,1fr)_40px_32px] sm:grid-cols-[28px_minmax(0,1fr)_48px_32px] md:grid-cols-[36px_minmax(160px,2fr)_minmax(120px,1.5fr)_60px_40px] lg:grid-cols-[36px_minmax(180px,2fr)_minmax(120px,1.5fr)_110px_60px_40px] gap-2 sm:gap-4 px-2 sm:px-4 py-2 rounded-md items-center cursor-pointer group transition-colors ${
                      isCur
                        ? 'bg-white/10 text-white font-semibold'
                        : 'hover:bg-white/10 text-neutral-300'
                    }`}
                  >
                    {/* Index / Playing indicator */}
                    <div className="text-xs font-mono text-neutral-400 group-hover:text-white">
                      {isCur && isPlaying ? (
                        <div className="w-3.5 h-3.5 flex items-end justify-between py-0.5">
                          <span className="w-0.5 h-full bg-white animate-bounce" />
                          <span className="w-0.5 h-2/3 bg-white animate-bounce delay-75" />
                          <span className="w-0.5 h-4/5 bg-white animate-bounce delay-150" />
                        </div>
                      ) : (
                        <span>{idx + 1}</span>
                      )}
                    </div>

                    {/* Title + Thumbnail (Image 2 style with [E] Music video badge) */}
                    <div className="flex items-center gap-3 min-w-0 pr-2">
                      <img
                        src={t.cover}
                        alt=""
                        className="w-10 h-10 rounded-sm object-cover flex-shrink-0 bg-neutral-800 shadow-sm"
                      />
                      <div className="min-w-0">
                        <p className={`text-sm font-semibold truncate ${isCur ? 'text-white font-bold' : 'text-white'}`}>
                          {t.title}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-neutral-400 truncate mt-0.5">
                          {isExplicit && (
                            <span className="bg-[#ffffff40] text-black text-[9px] font-black px-1 rounded-[2px] leading-tight flex-shrink-0">
                              E
                            </span>
                          )}
                          <span className="truncate hover:text-white transition-colors" onClick={(e) => {
                            if (onNavigateArtist && t.artist) {
                              e.stopPropagation();
                              onNavigateArtist(t.artist, t.artistId);
                            }
                          }}>
                            {t.artist}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Album Column */}
                    <div className="hidden md:block min-w-0 pr-2">
                      <p className="text-xs text-neutral-400 truncate hover:text-white transition-colors">
                        {t.album || 'Single'}
                      </p>
                    </div>

                    {/* Date Added Column */}
                    <div className="hidden lg:block text-xs text-neutral-400 truncate">
                      {dateAdded}
                    </div>

                    {/* Duration */}
                    <div className="text-xs text-neutral-400 font-mono text-right">
                      {t.formattedDuration || '3:00'}
                    </div>

                    {/* 3-Dots Menu */}
                    <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                      <TrackMenu
                        track={t}
                        align="right"
                        onNavigateArtist={onNavigateArtist}
                        onRemoveFromPlaylist={!isMixId && !playlist.isLikedPlaylist ? (track) => setTrackToRemove(track) : undefined}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ── 3-Dots Playlist Options Action Sheet ── */}
      {isOptionsMenuOpen && (
        <div
          onClick={() => setIsOptionsMenuOpen(false)}
          className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-[#242424] rounded-t-2xl sm:rounded-2xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] border-t sm:border border-white/10 shadow-2xl space-y-1 select-none animate-slide-up"
          >
            <div className="sm:hidden w-10 h-1 bg-white/20 rounded-full mx-auto mb-3" />

            <div className="flex items-center gap-3 px-3 py-2 border-b border-white/10 mb-2">
              <div className="w-12 h-12 rounded-md overflow-hidden bg-neutral-800 flex-shrink-0">
                <img src={displayCover} alt={playlist.name} className="w-full h-full object-cover" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">{playlist.name}</p>
                <p className="text-xs text-neutral-400 truncate">{tracks.length} songs • {playlist.ownerUsername || playlist.creator || userName}</p>
              </div>
            </div>

            {/* Edit Cover Artwork */}
            {!isMixId && playlistId !== 'liked-songs' && (
              <button
                onClick={() => {
                  setIsOptionsMenuOpen(false);
                  setTimeout(() => coverInputRef.current?.click(), 100);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer text-sm font-semibold text-neutral-200 hover:text-white"
              >
                <Edit2 className="w-4 h-4 text-neutral-400" />
                <span>Change artwork photo</span>
              </button>
            )}

            {/* Share */}
            <button
              onClick={() => {
                setIsOptionsMenuOpen(false);
                const url = typeof window !== 'undefined' ? `${window.location.origin}/playlist/${encodeURIComponent(playlist.id)}` : '';
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(url);
                  showToast('Playlist link copied to clipboard!');
                }
              }}
              className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer text-sm font-semibold text-neutral-200 hover:text-white"
            >
              <Link2 className="w-4 h-4 text-neutral-400" />
              <span>Share playlist</span>
            </button>

            {/* Toggle Visibility */}
            {!isMixId && (
              <button
                onClick={() => {
                  handleCycleVisibility();
                  setIsOptionsMenuOpen(false);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer text-sm font-semibold text-neutral-200 hover:text-white"
              >
                {visibility === 'public' ? (
                  <Globe className="w-4 h-4 text-emerald-400" />
                ) : visibility === 'unlisted' ? (
                  <Link2 className="w-4 h-4 text-blue-400" />
                ) : (
                  <Lock className="w-4 h-4 text-neutral-400" />
                )}
                <span>Change visibility ({visibility})</span>
              </button>
            )}

            {/* Download */}
            <button
              onClick={() => {
                setIsOptionsMenuOpen(false);
                handleToggleDownload();
              }}
              className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl hover:bg-white/10 text-left transition-colors cursor-pointer text-sm font-semibold text-neutral-200 hover:text-white"
            >
              <ArrowDown className="w-4 h-4 text-neutral-400" />
              <span>{downloadStatus === 'downloaded' ? 'Remove download' : 'Download offline'}</span>
            </button>

            {/* Delete */}
            {!isMixId && (
              <button
                onClick={() => {
                  setIsOptionsMenuOpen(false);
                  setShowDeleteModal(true);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl hover:bg-red-500/10 text-left transition-colors cursor-pointer text-sm font-semibold text-red-400 hover:text-red-300"
              >
                <Trash2 className="w-4 h-4 text-red-400" />
                <span>Delete playlist</span>
              </button>
            )}

            <button
              onClick={() => setIsOptionsMenuOpen(false)}
              className="w-full py-2.5 mt-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-neutral-400 hover:text-white transition-all text-center cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Delete Playlist Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={showDeleteModal}
        title="Delete from Your Library?"
        itemName={playlist.name}
        contextName="Your Library"
        verb="delete"
        confirmLabel="Delete"
        onConfirm={() => {
          deletePlaylist(playlist.id);
          setShowDeleteModal(false);
          if (onGoSearch) onGoSearch();
        }}
        onCancel={() => setShowDeleteModal(false)}
      />

      {/* Track Remove Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={!!trackToRemove}
        title="Remove from this playlist?"
        itemName={trackToRemove?.title || 'this track'}
        contextName={playlist.name}
        verb="remove"
        confirmLabel="Remove"
        onConfirm={() => {
          if (trackToRemove) {
            removeTrackFromPlaylist(playlist.id, trackToRemove.id);
            setTrackToRemove(null);
            showToast('Removed from Your Library.');
          }
        }}
        onCancel={() => setTrackToRemove(null)}
      />

    </div>
  );
}
