import React, { useState, useEffect } from 'react';
import {
  Play,
  Pause,
  Loader2,
  BadgeCheck,
  X,
  Sparkles,
  Sliders,
  Check,
} from 'lucide-react';
import { useAudio } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import {
  fetchArtistBio,
  fetchArtistTracks,
  fetchArtistAlbums,
  KNOWN_ARTISTS,
} from '../services/artistService';
import { resolveArtistAvatar } from '../services/searchService';
import TrackMenu from './TrackMenu';
import ArtistProfileEditModal from './ArtistProfileEditModal';

export default function ArtistProfileView({
  artistName,
  artistId,
  onBack,
  onSelectAlbum,
}) {
  const { currentTrack, isPlaying, playTrack, togglePlay } = useAudio();
  const { isArtistFollowed, toggleFollowArtist } = usePlaylists();

  const [artistTracks, setArtistTracks] = useState([]);
  const [officialAlbums, setOfficialAlbums] = useState([]);
  const [artistBioData, setArtistBioData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const isFollowing = isArtistFollowed(artistName, artistId);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [discographyFilter, setDiscographyFilter] = useState('all'); // 'all', 'album', 'single'
  const [isVerifiedOnVynity, setIsVerifiedOnVynity] = useState(false);
  const [artistMeta, setArtistMeta] = useState(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Fetch true verification status & curation metadata from Vynity database
  const loadArtistMeta = () => {
    if (!artistName) return;
    fetch(`/api/artist/meta?artistName=${encodeURIComponent(artistName)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setIsVerifiedOnVynity(!!data.isVerified);
          setArtistMeta(data.meta || null);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadArtistMeta();
  }, [artistName]);

  useEffect(() => {
    if (!artistName) return;
    let isCancelled = false;

    // Check instant cached tracks from persistent storage
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(`vynity_artist_tracks_${artistName.toLowerCase().trim()}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setArtistTracks(parsed);
            setIsLoading(false);
          }
        }
      }
    } catch {}

    // 1. Fetch verified biography & portrait
    fetchArtistBio(artistId, artistName)
      .then((bio) => {
        if (!isCancelled && bio) {
          setArtistBioData(bio);
        }
      })
      .catch(() => {});

    // 2. Fetch official albums
    fetchArtistAlbums(artistId, artistName)
      .then((albums) => {
        if (!isCancelled && albums) {
          setOfficialAlbums(albums);
        }
      })
      .catch(() => {});

    // 3. Fetch top tracks
    fetchArtistTracks(artistId, artistName)
      .then((tracks) => {
        if (!isCancelled) {
          if (tracks && tracks.length > 0) {
            setArtistTracks(tracks);
          }
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!isCancelled) setIsLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [artistName, artistId]);

  const topTrack = artistTracks[0];
  const cleanName = (artistName || '').trim().toLowerCase();
  const knownPhoto = KNOWN_ARTISTS[cleanName]?.photo;
  const heroImage = artistMeta?.photoUrl || artistBioData?.photo || knownPhoto || topTrack?.cover || null;

  const isCurrentArtistPlaying =
    isPlaying && currentTrack && artistTracks.some((t) => t.id === currentTrack.id);

  const handlePlayArtist = () => {
    if (artistTracks.length === 0) return;
    if (isCurrentArtistPlaying) {
      togglePlay();
    } else {
      playTrack(artistTracks[0], artistTracks, `${artistName} Popular`);
    }
  };

  const handlePlaySong = (track) => {
    if (currentTrack?.id === track.id) {
      togglePlay();
    } else {
      playTrack(track, artistTracks, `${artistName} Popular`);
    }
  };

  const hiddenList = artistMeta?.hiddenAlbums || [];
  const filteredAlbums = officialAlbums
    .filter((alb) => !hiddenList.includes(alb.name || alb.title))
    .filter((alb) => {
      if (discographyFilter === 'album') return alb.recordType === 'album';
      if (discographyFilter === 'single') return alb.recordType === 'single' || alb.recordType === 'ep';
      return true;
    });

  return (
    <div className="text-white pb-32 animate-fade-in">
      
      {/* ── Giant Spotify Hero Banner (Face & Shoulders Centered, No Forehead Crop) ── */}
      <div className="relative h-80 sm:h-[440px] w-full overflow-hidden flex flex-col justify-end p-6 sm:p-10 mb-6 bg-[#121316]">
        <div className="absolute inset-0 z-0">
          {heroImage ? (
            <img
              src={heroImage}
              alt={artistName}
              onError={(e) => {
                if (knownPhoto && e.target.src !== knownPhoto) {
                  e.target.src = knownPhoto;
                } else if (topTrack?.cover && e.target.src !== topTrack.cover) {
                  e.target.src = topTrack.cover;
                } else {
                  resolveArtistAvatar(artistName).then((url) => {
                    if (url && e.target) e.target.src = url;
                    else e.target.style.display = 'none';
                  }).catch(() => {
                    e.target.style.display = 'none';
                  });
                }
              }}
              className="w-full h-full object-cover object-[center_35%] opacity-85 transition-opacity duration-300"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#242630] to-[#0c0d10]" />
          )}
          {/* Smooth Spotify bottom gradient */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0c0d10] via-[#0c0d10]/40 to-transparent" />
        </div>

        <div className="relative z-10 space-y-3 max-w-4xl">
          <div className="flex items-center gap-1.5 text-neutral-400">
            <span className="text-xs font-bold uppercase tracking-wider text-neutral-300">
              Artist
            </span>
          </div>

          <h1 className="text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-black text-white tracking-tight leading-none drop-shadow-lg">
            {artistName}
          </h1>
        </div>
      </div>

      {/* ── Spotify Action Row (Play Button, Follow) ── */}
      <div className="px-6 sm:px-8 mb-8 flex items-center gap-4 sm:gap-6 flex-wrap">
        <button
          onClick={handlePlayArtist}
          disabled={artistTracks.length === 0}
          className="w-14 h-14 rounded-full bg-white hover:bg-neutral-200 hover:scale-105 active:scale-95 text-black flex items-center justify-center shadow-xl transition-all disabled:opacity-40 cursor-pointer"
          title={isCurrentArtistPlaying ? 'Pause' : `Play ${artistName}`}
        >
          {isCurrentArtistPlaying ? (
            <Pause className="w-6 h-6 fill-black text-black" />
          ) : (
            <Play className="w-6 h-6 fill-black text-black ml-0.5" />
          )}
        </button>

        <button
          onClick={() =>
            toggleFollowArtist({
              id: artistId,
              name: artistName,
              photo: heroImage,
            })
          }
          className={`px-5 py-2 rounded-full border text-xs font-bold uppercase tracking-wider transition-all hover:scale-105 cursor-pointer ${
            isFollowing
              ? 'border-white text-white bg-white/15'
              : 'border-white/30 text-white hover:border-white'
          }`}
        >
          {isFollowing ? 'Following' : 'Follow'}
        </button>
      </div>

      {/* ── Popular Section (Top 5-10 Songs with Authentic Spotify Play Counts) ── */}
      <div className="px-6 sm:px-8 mb-12">
        <h2 className="text-2xl font-bold tracking-tight text-white mb-4">Popular</h2>

        {isLoading ? (
          <div className="flex items-center justify-center py-12 gap-3 text-neutral-400">
            <Loader2 className="w-6 h-6 animate-spin text-white" />
            <p className="text-sm">Loading tracks...</p>
          </div>
        ) : artistTracks.length === 0 ? (
          <div className="py-8 text-neutral-400 text-sm">
            No popular tracks found for {artistName}.
          </div>
        ) : (
          <div className="space-y-1">
            {artistTracks.slice(0, 10).map((track, idx) => {
              const isCur = currentTrack?.id === track.id;
              const isCurPlaying = isCur && isPlaying;

              return (
                <div
                  key={track.id || idx}
                  onClick={() => handlePlaySong(track)}
                  className={`group flex items-center gap-4 px-3 py-2.5 rounded-lg transition-colors cursor-pointer ${
                    isCur
                      ? 'bg-white/10 text-white font-semibold'
                      : 'hover:bg-white/[0.06] text-neutral-200'
                  }`}
                >
                  {/* Track Index or Play button or Equalizer animation */}
                  <div className="w-6 text-center text-xs text-neutral-400 font-mono flex items-center justify-center flex-shrink-0">
                    {isCurPlaying ? (
                      <span className="flex items-end gap-0.5 h-3">
                        <span className="w-0.5 bg-white animate-pulse h-full rounded-full" />
                        <span className="w-0.5 bg-white animate-pulse h-2 rounded-full" style={{ animationDelay: '.15s' }} />
                        <span className="w-0.5 bg-white animate-pulse h-2.5 rounded-full" style={{ animationDelay: '.3s' }} />
                      </span>
                    ) : (
                      <>
                        <span className="group-hover:hidden">{idx + 1}</span>
                        <Play className="w-3.5 h-3.5 text-white fill-white hidden group-hover:block ml-0.5" />
                      </>
                    )}
                  </div>

                  {/* Artwork */}
                  <div className="w-11 h-11 rounded-md overflow-hidden bg-neutral-900 flex-shrink-0 border border-white/5 shadow-sm">
                    {track.cover ? (
                      <img
                        src={track.cover}
                        alt={track.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#1e2029] flex items-center justify-center text-xs font-bold">
                        ♪
                      </div>
                    )}
                  </div>

                  {/* Title */}
                  <div className="flex-1 min-w-0 pr-4">
                    <p className={`text-sm truncate leading-tight ${isCur ? 'text-white font-bold' : 'text-white'}`}>
                      {track.title}
                    </p>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">
                      {track.album}
                    </p>
                  </div>

                  {/* Realistic Spotify Play Count */}
                  <span className="hidden sm:block text-xs font-mono text-neutral-400 tabular-nums flex-shrink-0 w-32 text-right">
                    {track.playCount}
                  </span>

                  {/* Duration */}
                  <span className="text-xs font-mono text-neutral-400 tabular-nums flex-shrink-0 w-12 text-right">
                    {track.formattedDuration}
                  </span>

                  {/* 3 Dots Track Menu */}
                  <TrackMenu track={track} />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Discography Section (Albums & Singles) ── */}
      {officialAlbums.length > 0 && (
        <div className="px-6 sm:px-8 mb-12 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-2xl font-bold tracking-tight text-white">Discography</h2>

            {/* Filter pills: [ All ] [ Albums ] [ Singles and EPs ] */}
            <div className="flex items-center gap-2">
              {[
                { id: 'all', label: 'All Releases' },
                { id: 'album', label: 'Albums' },
                { id: 'single', label: 'Singles & EPs' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setDiscographyFilter(tab.id)}
                  className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all ${
                    discographyFilter === tab.id
                      ? 'bg-white text-black'
                      : 'bg-white/10 hover:bg-white/15 text-neutral-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5">
            {filteredAlbums.map((alb) => (
              <div
                key={alb.id}
                onClick={() => onSelectAlbum && onSelectAlbum(alb)}
                className="group bg-[#141519] hover:bg-[#1a1c23] p-3.5 rounded-xl cursor-pointer transition-all border border-white/[0.04] shadow-md flex flex-col space-y-3"
              >
                <div className="relative aspect-square rounded-lg overflow-hidden bg-neutral-900 shadow-md">
                  {alb.cover ? (
                    <img
                      src={alb.cover}
                      alt={alb.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-[#1e2029] flex items-center justify-center text-sm font-bold">
                      {alb.name.slice(0, 2)}
                    </div>
                  )}

                  {/* Hover Floating Play Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectAlbum && onSelectAlbum(alb);
                    }}
                    className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all shadow-xl hover:scale-105 active:scale-95 cursor-pointer"
                    title={`Open ${alb.name}`}
                  >
                    <Play className="w-4 h-4 fill-black text-black ml-0.5" />
                  </button>
                </div>

                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white group-hover:underline truncate">
                    {alb.name}
                  </p>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {alb.year} • {alb.recordType === 'single' ? 'Single' : 'Album'}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom Artist Bio from Studio (Only shown if artist customized their own bio) */}
      {artistMeta?.bio && (
        <div className="px-6 sm:px-8 max-w-4xl pt-2 pb-6">
          <div className="bg-white/5 border border-white/10 rounded-2xl p-6 text-sm text-neutral-300 leading-relaxed">
            <p className="text-xs uppercase tracking-wider font-bold text-neutral-400 mb-2">Artist Message</p>
            <p className="whitespace-pre-wrap">{artistMeta.bio}</p>
          </div>
        </div>
      )}

      {/* Artist Profile Curation & Verification Modal */}
      {isEditModalOpen && (
        <ArtistProfileEditModal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          artistName={artistName}
          initialBio={artistMeta?.bio || artistBioData?.bio || ''}
          initialPhoto={artistMeta?.photoUrl || heroImage || ''}
          albums={officialAlbums}
          hiddenAlbums={artistMeta?.hiddenAlbums || []}
          isVerified={isVerifiedOnVynity}
          onSaved={() => {
            loadArtistMeta();
          }}
        />
      )}

    </div>
  );
}
