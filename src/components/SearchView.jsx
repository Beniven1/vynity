import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Play,
  Pause,
  Loader2,
  Music,
  X,
  Search,
  Clock,
  Plus,
  History,
  Mic,
} from 'lucide-react';
import { useAudio } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import {
  searchLiveMusic,
  searchLiveArtists,
  searchLiveAlbums,
  searchLivePlaylists,
  getRecentSearches,
  removeRecentSearch,
  clearRecentSearches,
  addRecentSearch,
  resolveArtistAvatar,
  recordTrackSearchClick,
} from '../services/searchService';
import { KNOWN_ARTISTS } from '../services/artistService';
import { identifySurroundingAudio } from '../services/audioIdentifyService';
import TrackMenu from './TrackMenu';
import AddToPlaylistModal from './AddToPlaylistModal';

const FILTER_TABS = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'albums', label: 'Albums' },
  { id: 'profiles', label: 'Profiles' },
];

export default function SearchView({
  searchQuery,
  setSearchQuery,
  onNavigateArtist,
  onNavigate,
  onSelectAlbum,
  onSelectPlaylist,
}) {
  const {
    tracks: localTracks = [],
    currentTrack,
    isPlaying,
    playTrack,
    togglePlay,
  } = useAudio();

  const { isArtistFollowed, toggleFollowArtist } = usePlaylists() || {};

  const [liveResults, setLiveResults] = useState([]);
  const [liveArtists, setLiveArtists] = useState([]);
  const [liveUsers, setLiveUsers] = useState([]);
  const [liveAlbums, setLiveAlbums] = useState([]);
  const [livePlaylists, setLivePlaylists] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [filterType, setFilterType] = useState('all');
  const [recentSearches, setRecentSearches] = useState(() => getRecentSearches());
  const [hoveredRowId, setHoveredRowId] = useState(null);
  const [modalTrack, setModalTrack] = useState(null);
  const [isAddToPlaylistOpen, setIsAddToPlaylistOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);

  const debounceTimerRef = useRef(null);

  useEffect(() => {
    const handleRecentsChange = () => {
      setRecentSearches(getRecentSearches());
    };
    window.addEventListener('vynity_recent_searches_change', handleRecentsChange);
    return () => {
      window.removeEventListener('vynity_recent_searches_change', handleRecentsChange);
    };
  }, []);

  const rawQuery = searchQuery || '';
  const isOnlyWhitespace = rawQuery.length > 0 && rawQuery.trim() === '';
  const cleanQuery = isOnlyWhitespace ? rawQuery : rawQuery.trim();

  const handleStartListening = () => {
    if (isListening) return;
    setIsListening(true);
    identifySurroundingAudio((statusType, message, track) => {
      if (statusType === 'success' && track) {
        setSearchQuery(`${track.artist} - ${track.title}`);
        setTimeout(() => setIsListening(false), 1500);
      } else if (statusType === 'no_match' || statusType === 'denied' || statusType === 'error') {
        setTimeout(() => setIsListening(false), 2000);
      }
    });
  };

  // Request sequence tracking to discard stale searches
  const searchSeqRef = useRef(0);

  // Multi-engine live search with tab prioritization & uncoupled async streaming
  useEffect(() => {
    if (!cleanQuery) {
      setLiveResults([]);
      setLiveArtists([]);
      setLiveUsers([]);
      setLiveAlbums([]);
      setLivePlaylists([]);
      setIsSearching(false);
      return;
    }

    const currentSeq = ++searchSeqRef.current;
    const qLower = cleanQuery.toLowerCase();

    // 1. Instant local match
    const localMatches = (localTracks || []).filter((t) => {
      const title = (t?.title || '').toLowerCase();
      const artist = (t?.artist || '').toLowerCase();
      const album = (t?.album || '').toLowerCase();
      return title.includes(qLower) || artist.includes(qLower) || album.includes(qLower);
    });

    if (filterType !== 'profiles') {
      setLiveResults(localMatches);
    }
    setIsSearching(true);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Fast-path: If user specifically clicked 'Profiles', typed a handle starting with '@', or searched a space, search profiles immediately with NO debounce delay
    if (filterType === 'profiles' || cleanQuery.startsWith('@') || isOnlyWhitespace) {
      const targetQuery = cleanQuery.startsWith('@') ? cleanQuery.slice(1) : cleanQuery;
      fetch(`/api/users/search?q=${encodeURIComponent(targetQuery)}`)
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d) => {
          if (searchSeqRef.current === currentSeq) {
            setLiveUsers(d.users || []);
            setIsSearching(false);
          }
        })
        .catch(() => {
          if (searchSeqRef.current === currentSeq) setIsSearching(false);
        });
      if (filterType === 'profiles' || isOnlyWhitespace) return;
    }

    // Normal multi-engine search: Uncoupled streaming so users & artists load in ~15ms without waiting for heavy music scrapers
    debounceTimerRef.current = setTimeout(() => {
      // Stream 1: Users (Super fast < 15ms)
      fetch(`/api/users/search?q=${encodeURIComponent(cleanQuery)}`)
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d) => {
          if (searchSeqRef.current === currentSeq) {
            setLiveUsers(d.users || []);
          }
        })
        .catch(() => {});

      // Stream 2: Artists
      if (filterType === 'all' || filterType === 'artists') {
        searchLiveArtists(cleanQuery)
          .then((artists) => {
            if (searchSeqRef.current === currentSeq && artists) {
              setLiveArtists(artists);
            }
          })
          .catch(() => {});
      }

      // Stream 3: Albums & Playlists
      if (filterType === 'all' || filterType === 'albums') {
        searchLiveAlbums(cleanQuery)
          .then((albums) => {
            if (searchSeqRef.current === currentSeq && albums) {
              setLiveAlbums(albums);
            }
          })
          .catch(() => {});
      }
      if (filterType === 'all' || filterType === 'playlists') {
        searchLivePlaylists(cleanQuery)
          .then((playlists) => {
            if (searchSeqRef.current === currentSeq && playlists) {
              setLivePlaylists(playlists);
            }
          })
          .catch(() => {});
      }

      // Stream 4: Live Music / Tracks (Scraper)
      if (filterType === 'all' || filterType === 'songs') {
        searchLiveMusic(cleanQuery)
          .then((musicResults) => {
            if (searchSeqRef.current !== currentSeq) return;

            if (musicResults && musicResults.length > 0) {
              const seen = new Set();
              const merged = [];
              for (const item of [...localMatches, ...musicResults]) {
                const key = `${(item?.title || '').toLowerCase()}:::${(item?.artist || '').toLowerCase()}`;
                if (!seen.has(key)) {
                  seen.add(key);
                  merged.push(item);
                }
              }
              setLiveResults(merged);

              // Predictive Pre-Buffer: Silently pre-resolve top search tracks so clicking is instant (<100ms)
              merged.slice(0, 3).forEach((item) => {
                if (item && !item.videoId && item.artist && item.title) {
                  fetch(
                    `/api/yt-resolve?q=${encodeURIComponent(item.artist + ' ' + item.title)}&artist=${encodeURIComponent(item.artist)}&title=${encodeURIComponent(item.title)}&duration=${item.duration || 0}`
                  )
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
            } else if (localMatches.length === 0) {
              setLiveResults([]);
            }
          })
          .catch((err) => {
            console.warn('Live music search error:', err);
          })
          .finally(() => {
            if (searchSeqRef.current === currentSeq) {
              setIsSearching(false);
            }
          });
      } else {
        setIsSearching(false);
      }
    }, 180);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [cleanQuery, localTracks, filterType]);

  const handlePlay = (track, explicitList = null) => {
    addRecentSearch({
      type: 'song',
      id: track.id,
      title: track.title,
      artist: track.artist,
      cover: track.cover,
      track,
    });
    if (currentTrack?.id === track.id) {
      togglePlay();
    } else {
      if (cleanQuery) {
        recordTrackSearchClick(cleanQuery, track);
      }
      const pool = explicitList || (liveResults.length > 0 ? liveResults : localTracks);
      const ctxName = cleanQuery ? `Search: ${cleanQuery}` : 'Popular Right Now';
      playTrack(track, pool, ctxName);
    }
  };

  const handlePlayArtist = (artist) => {
    addRecentSearch({
      type: 'artist',
      id: `art-${artist.name}`,
      title: artist.name,
      name: artist.name,
      avatar: artist.avatar,
    });
    if (onNavigateArtist) {
      onNavigateArtist(artist.name, artist.id);
    }
  };

  // Determine intelligent Top Result (Artist vs Song)
  const topResult = useMemo(() => {
    if (!cleanQuery) return null;
    const qLower = cleanQuery.toLowerCase();
    const firstArtist = liveArtists[0];
    const firstSong = liveResults[0];

    // If top artist matches query closely, prioritize Artist as top result (matching Spotify)
    if (firstArtist) {
      const artName = firstArtist.name.toLowerCase();
      if (artName === qLower || artName.startsWith(qLower) || qLower.startsWith(artName)) {
        return { type: 'artist', data: firstArtist };
      }
    }

    if (firstSong) {
      return { type: 'song', data: firstSong };
    }

    if (firstArtist) {
      return { type: 'artist', data: firstArtist };
    }

    return null;
  }, [cleanQuery, liveArtists, liveResults]);

  const topSongs = useMemo(() => {
    return liveResults.slice(0, 4);
  }, [liveResults]);

  return (
    <div className="p-4 sm:p-8 space-y-6 text-white select-none pb-32 max-w-7xl mx-auto animate-fade-in">
      
      {/* ── Mobile Search Bar Only (On desktop, the top navigation header already contains the search bar) ── */}
      <div className="space-y-3 md:hidden">
        <h1 className="text-2xl font-black text-white tracking-tight">Search</h1>
        <div className="relative">
          <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="What do you want to play?"
            className="w-full bg-[#242424] hover:bg-[#2a2a2a] focus:bg-[#2a2a2a] border border-transparent focus:border-white/30 rounded-xl pl-12 pr-20 py-3 text-sm font-semibold text-white placeholder-neutral-400 focus:outline-none transition-all shadow-md"
          />
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="text-neutral-400 hover:text-white p-1 cursor-pointer"
                title="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={handleStartListening}
              className={`p-1.5 rounded-full cursor-pointer transition-colors ${
                isListening ? 'bg-[#1ed760] text-black' : 'text-neutral-400 hover:text-white'
              }`}
              title="Identify music with Shazam"
            >
              <Mic className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ── Spotify Authentic Filter Tabs (only when searching) ── */}
      {cleanQuery && (
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none py-1">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilterType(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                filterType === tab.id
                  ? 'bg-white text-black shadow-md'
                  : 'bg-[#242424] hover:bg-[#2a2a2a] text-white hover:text-white border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* ── MAIN CONTENT AREA ── */}
      {cleanQuery ? (
        liveResults.length > 0 || liveArtists.length > 0 || liveUsers.length > 0 || liveAlbums.length > 0 || livePlaylists.length > 0 ? (
          <div className="space-y-8">

            {/* ══════════════════════════════════════════════════════════
                TAB 1: ALL (Authentic Spotify Desktop Search Layout)
               ══════════════════════════════════════════════════════════ */}
            {filterType === 'all' && (
              <div className="space-y-8">
                {/* Top Section: Top Result + Songs (Top 4) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  
                  {/* Top Result Card */}
                  {topResult && (
                    <div className="lg:col-span-5 flex flex-col">
                      <h2 className="text-xl font-bold tracking-tight text-white mb-3">Top result</h2>
                      <div
                        onClick={() => {
                          if (topResult.type === 'artist') {
                            handlePlayArtist(topResult.data);
                          } else {
                            handlePlay(topResult.data);
                          }
                        }}
                        className="group relative flex-1 p-5 sm:p-6 rounded-xl bg-[#181818] hover:bg-[#282828] transition-all cursor-pointer shadow-lg flex flex-col justify-between"
                      >
                        <div className="space-y-4">
                          {/* Artwork / Portrait */}
                          {topResult.type === 'artist' ? (
                            <div className="relative w-24 h-24 sm:w-28 sm:h-28">
                              <div className="w-full h-full rounded-full overflow-hidden shadow-2xl bg-neutral-900 border border-white/5 flex items-center justify-center">
                                {topResult.data.avatar ? (
                                  <img
                                    src={topResult.data.avatar}
                                    alt={topResult.data.name}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                ) : (
                                  <span className="text-2xl font-bold text-white uppercase">
                                    {topResult.data.name?.slice(0, 1)}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-md overflow-hidden shadow-2xl bg-neutral-900 border border-white/5">
                              <img
                                src={topResult.data.cover}
                                alt={topResult.data.title}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            </div>
                          )}

                          {/* Titles */}
                          <div className="space-y-1 min-w-0">
                            <h3 className="text-2xl sm:text-3xl font-black text-white truncate group-hover:underline">
                              {topResult.type === 'artist' ? topResult.data.name : topResult.data.title}
                            </h3>
                            <p className="text-xs sm:text-sm text-neutral-400 truncate">
                              {topResult.type === 'artist' ? (
                                <span className="font-semibold text-neutral-300">Artist</span>
                              ) : (
                                <>
                                  <span className="font-semibold text-neutral-300">Song • </span>
                                  <span
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (onNavigateArtist) {
                                        onNavigateArtist(topResult.data.artist, topResult.data.artistId);
                                      }
                                    }}
                                    className="hover:text-white hover:underline cursor-pointer"
                                  >
                                    {topResult.data.artist}
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        {/* Bottom Row: Follow Button (if artist) + Floating Spotify Green Play Button */}
                        <div className="flex items-center justify-between pt-4 mt-2">
                          {topResult.type === 'artist' && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                if (toggleFollowArtist) {
                                  toggleFollowArtist(topResult.data.name, topResult.data.id);
                                }
                              }}
                              className={`px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider transition-all cursor-pointer ${
                                isArtistFollowed && isArtistFollowed(topResult.data.name, topResult.data.id)
                                  ? 'border border-white/60 text-white hover:border-white'
                                  : 'border border-white/30 text-white hover:border-white hover:scale-105'
                              }`}
                            >
                              {isArtistFollowed && isArtistFollowed(topResult.data.name, topResult.data.id)
                                ? 'Following'
                                : 'Follow'}
                            </button>
                          )}

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              if (topResult.type === 'artist') {
                                handlePlayArtist(topResult.data);
                              } else {
                                handlePlay(topResult.data);
                              }
                            }}
                            className={`ml-auto w-12 h-12 rounded-full bg-white hover:bg-neutral-200 hover:scale-105 active:scale-95 text-black flex items-center justify-center shadow-2xl transition-all duration-200 ${
                              topResult.type === 'song' && currentTrack?.id === topResult.data.id && isPlaying
                                ? 'opacity-100 scale-100'
                                : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                            }`}
                            title="Play"
                          >
                            {topResult.type === 'song' && currentTrack?.id === topResult.data.id && isPlaying ? (
                              <Pause className="w-5 h-5 fill-black text-black" />
                            ) : (
                              <Play className="w-5 h-5 fill-black text-black ml-0.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Songs List (Top 4 Matches, Spotify Desktop Layout) */}
                  <div className={topResult ? 'lg:col-span-7 flex flex-col' : 'lg:col-span-12 flex flex-col'}>
                    <h2 className="text-xl font-bold tracking-tight text-white mb-3">Songs</h2>
                    <div className="space-y-1">
                      {topSongs.map((track) => {
                        const isCur = currentTrack?.id === track.id;
                        const isCurPlaying = isCur && isPlaying;

                        return (
                          <div
                            key={track.id}
                            onClick={() => handlePlay(track)}
                            onMouseEnter={() => setHoveredRowId(track.id)}
                            onMouseLeave={() => setHoveredRowId(null)}
                            className={`group flex items-center gap-3 px-3 py-2 rounded-md transition-colors cursor-pointer ${
                              isCur
                                ? 'bg-white/10 text-white font-semibold'
                                : 'hover:bg-[#282828] text-neutral-200'
                            }`}
                          >
                            {/* Thumbnail + Play Overlay */}
                            <div className="relative w-10 h-10 rounded overflow-hidden flex-shrink-0 bg-neutral-900 border border-white/5">
                              <img
                                src={track.cover}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePlay(track);
                                }}
                                className={`absolute inset-0 bg-black/60 flex items-center justify-center transition-opacity ${
                                  isCurPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                }`}
                              >
                                {isCurPlaying ? (
                                  <Pause className="w-4 h-4 text-white fill-white" />
                                ) : (
                                  <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                                )}
                              </button>
                            </div>

                            {/* Title & Artist */}
                            <div className="flex-1 min-w-0">
                              <p className={`text-sm truncate leading-tight ${isCur ? 'text-white font-extrabold' : 'text-white font-semibold'}`}>
                                {track.title}
                              </p>
                              {track.lyricSnippet && (
                                <p className="text-[11px] text-neutral-300 italic truncate opacity-90 mt-0.5">
                                  "{track.lyricSnippet}"
                                </p>
                              )}
                              <div className="flex items-center gap-1.5 text-xs text-neutral-400 truncate mt-0.5">
                                {track.isExplicit && (
                                  <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[2px] bg-neutral-400 text-black text-[9px] font-black flex-shrink-0">
                                    E
                                  </span>
                                )}
                                <span
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (onNavigateArtist) {
                                      onNavigateArtist(track.artist, track.artistId);
                                    }
                                  }}
                                  className="hover:text-white hover:underline cursor-pointer truncate"
                                >
                                  {track.artist}
                                </span>
                              </div>
                            </div>

                            {/* Subtle "Song" Label (Authentic Spotify Desktop All Tab) */}
                            <span className="hidden sm:inline text-xs text-neutral-500 font-medium px-2 flex-shrink-0">
                              Song
                            </span>

                            {/* Add to Playlist (+) button */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setModalTrack(track);
                                setIsAddToPlaylistOpen(true);
                              }}
                              className="p-1.5 text-neutral-400 hover:text-white transition-transform active:scale-90 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer flex-shrink-0"
                              title="Add to playlist"
                            >
                              <Plus className="w-4 h-4" />
                            </button>

                            {/* Duration */}
                            <span className="text-xs font-mono text-neutral-400 tabular-nums w-10 text-right flex-shrink-0">
                              {track.formattedDuration}
                            </span>

                            {/* Track Menu (⋮) */}
                            <div className="flex-shrink-0">
                              <TrackMenu
                                track={track}
                                onNavigateArtist={(name) => onNavigateArtist && onNavigateArtist(name, track.artistId)}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                </div>

                {/* Artists Section (Row of Circular Cards, Unclipped Green Play Button) */}
                {liveArtists.length > 0 && (
                  <div className="space-y-3 pt-4">
                    <h2 className="text-xl font-bold tracking-tight text-white">Artists</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                      {liveArtists.slice(0, 6).map((artist) => (
                        <div
                          key={artist.id}
                          onClick={() => handlePlayArtist(artist)}
                          className="group p-4 rounded-lg bg-[#181818] hover:bg-[#282828] transition-all cursor-pointer flex flex-col items-center text-center"
                        >
                          <div className="relative aspect-square w-full mb-3">
                            <div className="w-full h-full rounded-full overflow-hidden bg-[#202127] shadow-xl flex items-center justify-center">
                              {artist.avatar ? (
                                <img
                                  src={artist.avatar}
                                  alt={artist.name}
                                  onError={(e) => {
                                    const clean = (artist.name || '').toLowerCase().trim();
                                    const known = KNOWN_ARTISTS && KNOWN_ARTISTS[clean]?.photo;
                                    if (known && e.target.src !== known) {
                                      e.target.src = known;
                                    } else {
                                      resolveArtistAvatar(artist.name).then((url) => {
                                        if (url && e.target) e.target.src = url;
                                        else e.target.style.display = 'none';
                                      }).catch(() => {
                                        e.target.style.display = 'none';
                                      });
                                    }
                                  }}
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                              ) : (
                                <span className="text-2xl font-bold text-neutral-400 uppercase">
                                  {artist.name?.slice(0, 1)}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-sm font-bold text-white group-hover:underline truncate w-full">
                            {artist.name}
                          </p>
                          <span className="text-xs text-neutral-400 capitalize mt-0.5">
                            Artist
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Playlists Section (Single clean section for custom & public community playlists) */}
                {livePlaylists.length > 0 && (
                  <div className="space-y-3 pt-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-bold tracking-tight text-white">Playlists</h2>
                      <button
                        onClick={() => setFilterType('playlists')}
                        className="text-xs font-bold text-neutral-400 hover:text-white hover:underline cursor-pointer"
                      >
                        Show all
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                      {livePlaylists.slice(0, 6).map((pl) => (
                        <div
                          key={`all-pl-${pl.id}`}
                          onClick={() => onSelectPlaylist && onSelectPlaylist(pl.id)}
                          className="group p-3 rounded-lg bg-[#181818] hover:bg-[#282828] transition-all cursor-pointer flex flex-col space-y-2 shadow-sm"
                        >
                          <div className="relative aspect-square w-full rounded-md overflow-hidden bg-neutral-900 shadow-md">
                            <img
                              src={pl.cover}
                              alt={pl.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                            <div className="absolute right-1.5 bottom-1.5 w-9 h-9 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all z-10">
                              <Play className="w-3.5 h-3.5 fill-black text-black ml-0.5" />
                            </div>
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate group-hover:underline">
                              {pl.title}
                            </p>
                            <p className="text-xs text-neutral-400 truncate mt-0.5">
                              By {pl.creator || 'Community'}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}




                {/* People / Profiles Section */}
                {liveUsers.length > 0 && (
                  <div className="space-y-3 pt-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-xl font-bold tracking-tight text-white">Profiles</h2>
                      <span className="text-xs text-neutral-400">{liveUsers.length} profile{liveUsers.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
                      {liveUsers.map((u) => (
                        <div
                          key={u.id}
                          onClick={() => onNavigate && onNavigate('user_profile', null, null, null, null, u.id)}
                          className="group bg-[#181818] hover:bg-[#282828] p-4 rounded-xl cursor-pointer transition-all flex items-center gap-3.5 shadow-md"
                        >
                          <div className="w-12 h-12 rounded-full overflow-hidden bg-neutral-800 flex-shrink-0 border border-white/10 flex items-center justify-center font-bold text-white text-base">
                            {u.avatarUrl || u.avatar_url ? (
                              <img src={u.avatarUrl || u.avatar_url} alt={u.displayName || u.username} className="w-full h-full object-cover" />
                            ) : (
                              (u.displayName || u.username || 'U')[0].toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="text-sm font-bold text-white truncate group-hover:underline">
                                {u.displayName || u.username}
                              </p>
                              {u.isVerified || u.is_verified ? (
                                <BadgeCheck className="w-3.5 h-3.5 text-blue-400 fill-blue-500/20 flex-shrink-0" />
                              ) : null}
                            </div>
                            <p className="text-xs text-neutral-400 truncate mt-0.5">
                              @{u.username}
                            </p>
                            {u.bio && (
                              <p className="text-[11px] text-neutral-500 line-clamp-1 mt-0.5 font-normal">
                                {u.bio}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigate && onNavigate('user_profile', null, null, null, null, u.id);
                            }}
                            className="px-3 py-1 rounded-full bg-white/10 hover:bg-white text-white hover:text-black text-xs font-bold transition-all cursor-pointer flex-shrink-0"
                          >
                            Profile
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* ══════════════════════════════════════════════════════════
                TAB 2: SONGS (Authentic Spotify Desktop Song Table)
               ══════════════════════════════════════════════════════════ */}
            {filterType === 'songs' && (
              <div className="space-y-2">
                {/* Spotify Table Header */}
                <div className="grid grid-cols-12 gap-4 px-4 py-2 border-b border-white/10 text-xs font-bold text-neutral-400 uppercase tracking-wider">
                  <div className="col-span-1 text-center">#</div>
                  <div className="col-span-7 sm:col-span-6">Title</div>
                  <div className="hidden sm:block sm:col-span-3">Album</div>
                  <div className="col-span-4 sm:col-span-2 flex items-center justify-end pr-3">
                    <Clock className="w-4 h-4 text-neutral-400" />
                  </div>
                </div>

                {/* Spotify Track Rows */}
                <div className="space-y-1">
                  {liveResults.map((track, idx) => {
                    const isCur = currentTrack?.id === track.id;
                    const isCurPlaying = isCur && isPlaying;
                    const isHovered = hoveredRowId === track.id;

                    return (
                      <div
                        key={track.id || idx}
                        onClick={() => handlePlay(track)}
                        onMouseEnter={() => setHoveredRowId(track.id)}
                        onMouseLeave={() => setHoveredRowId(null)}
                        className={`grid grid-cols-12 gap-4 items-center px-4 py-2.5 rounded-md transition-colors cursor-pointer group ${
                          isCur
                            ? 'bg-white/10 text-white font-bold'
                            : 'hover:bg-[#282828] text-neutral-200'
                        }`}
                      >
                        {/* Column 1: Index / Play Icon */}
                        <div className="col-span-1 flex items-center justify-center">
                          {isHovered || isCurPlaying ? (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlay(track);
                              }}
                              className="w-5 h-5 flex items-center justify-center text-white"
                            >
                              {isCurPlaying ? (
                                <Pause className="w-4 h-4 fill-white" />
                              ) : (
                                <Play className="w-4 h-4 fill-white ml-0.5" />
                              )}
                            </button>
                          ) : (
                            <span className={`text-xs font-mono tabular-nums ${isCur ? 'text-white font-extrabold' : 'text-neutral-400'}`}>
                              {idx + 1}
                            </span>
                          )}
                        </div>

                        {/* Column 2: Title & Artist */}
                        <div className="col-span-7 sm:col-span-6 flex items-center gap-3 min-w-0">
                          <img
                            src={track.cover}
                            alt={track.title}
                            className="w-10 h-10 rounded object-cover flex-shrink-0 bg-neutral-900 border border-white/5"
                          />
                          <div className="min-w-0 flex-1">
                            <p className={`text-sm truncate font-semibold ${isCur ? 'text-white font-extrabold' : 'text-white'}`}>
                              {track.title}
                            </p>
                            {track.lyricSnippet && (
                              <p className="text-[11px] text-neutral-300 italic truncate opacity-90 mt-0.5">
                                "{track.lyricSnippet}"
                              </p>
                            )}
                            <div className="flex items-center gap-1.5 text-xs text-neutral-400 truncate mt-0.5">
                              {track.isExplicit && (
                                <span className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[2px] bg-neutral-400 text-black text-[9px] font-black flex-shrink-0">
                                  E
                                </span>
                              )}
                              <span
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (onNavigateArtist) {
                                    onNavigateArtist(track.artist, track.artistId);
                                  }
                                }}
                                className="hover:text-white hover:underline cursor-pointer truncate"
                              >
                                {track.artist}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Column 3: Album (Hidden on mobile) */}
                        <div className="hidden sm:block sm:col-span-3 min-w-0">
                          <p
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onSelectAlbum && track.albumId) {
                                onSelectAlbum(track.albumId);
                              }
                            }}
                            className="text-xs text-neutral-400 truncate hover:text-white hover:underline cursor-pointer"
                          >
                            {track.album || 'Single'}
                          </p>
                        </div>

                        {/* Column 4: Add Button + Duration + Menu */}
                        <div className="col-span-4 sm:col-span-2 flex items-center justify-end gap-2.5 pr-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setModalTrack(track);
                              setIsAddToPlaylistOpen(true);
                            }}
                            className="p-1 text-neutral-400 hover:text-white transition-transform active:scale-90 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                            title="Add to playlist"
                          >
                            <Plus className="w-4 h-4" />
                          </button>

                          <span className="text-xs font-mono text-neutral-400 tabular-nums">
                            {track.formattedDuration}
                          </span>

                          <TrackMenu
                            track={track}
                            onNavigateArtist={(name) => onNavigateArtist && onNavigateArtist(name, track.artistId)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════
                TAB 3: ARTISTS (Grid of Circular Portrait Cards, Unclipped Green Play Button)
               ══════════════════════════════════════════════════════════ */}
            {filterType === 'artists' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
                {liveArtists.map((artist) => (
                  <div
                    key={artist.id}
                    onClick={() => handlePlayArtist(artist)}
                    className="group p-4 rounded-lg bg-[#181818] hover:bg-[#282828] transition-all cursor-pointer flex flex-col items-center text-center shadow-md"
                  >
                    <div className="relative aspect-square w-full mb-4">
                      <div className="w-full h-full rounded-full overflow-hidden bg-[#202127] shadow-xl flex items-center justify-center">
                        {artist.avatar ? (
                          <img
                            src={artist.avatar}
                            alt={artist.name}
                            onError={(e) => {
                              const clean = (artist.name || '').toLowerCase().trim();
                              const known = KNOWN_ARTISTS && KNOWN_ARTISTS[clean]?.photo;
                              if (known && e.target.src !== known) {
                                e.target.src = known;
                              } else {
                                resolveArtistAvatar(artist.name).then((url) => {
                                  if (url && e.target) e.target.src = url;
                                  else e.target.style.display = 'none';
                                }).catch(() => {
                                  e.target.style.display = 'none';
                                });
                              }
                            }}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <span className="text-3xl font-bold text-neutral-400 uppercase">
                            {artist.name?.slice(0, 1)}
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-base font-bold text-white group-hover:underline truncate w-full">
                      {artist.name}
                    </p>
                    <span className="text-xs text-neutral-400 capitalize mt-1">
                      Artist
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════
                TAB 4: PLAYLISTS
               ══════════════════════════════════════════════════════════ */}
            {filterType === 'playlists' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
                {livePlaylists.map((pl) => (
                  <div
                    key={pl.id}
                    onClick={() => {
                      if (onSelectPlaylist) onSelectPlaylist(pl.id);
                    }}
                    className="group p-4 rounded-lg bg-[#181818] hover:bg-[#282828] transition-all cursor-pointer flex flex-col space-y-3"
                  >
                    <div className="relative aspect-square w-full rounded-md overflow-hidden bg-neutral-900 shadow-xl">
                      <img
                        src={pl.cover}
                        alt={pl.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center shadow-2xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200">
                        <Play className="w-4 h-4 fill-black text-black ml-0.5" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate group-hover:underline">
                        {pl.title}
                      </p>
                      <p className="text-xs text-neutral-400 truncate mt-0.5">
                        By {pl.creator}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════
                TAB 5: ALBUMS
               ══════════════════════════════════════════════════════════ */}
            {filterType === 'albums' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-6">
                {liveAlbums.map((alb) => (
                  <div
                    key={alb.id}
                    onClick={() => {
                      if (onSelectAlbum) onSelectAlbum(alb.albumId || alb.id);
                    }}
                    className="group p-4 rounded-lg bg-[#181818] hover:bg-[#282828] transition-all cursor-pointer flex flex-col space-y-3"
                  >
                    <div className="relative aspect-square w-full rounded-md overflow-hidden bg-neutral-900 shadow-xl">
                      <img
                        src={alb.cover}
                        alt={alb.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute right-2 bottom-2 w-10 h-10 rounded-full bg-white hover:bg-neutral-200 text-black flex items-center justify-center shadow-2xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200">
                        <Play className="w-4 h-4 fill-black text-black ml-0.5" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate group-hover:underline">
                        {alb.title}
                      </p>
                      <p className="text-xs text-neutral-400 truncate mt-0.5">
                        {alb.artist}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════
                TAB 6: PROFILES / PEOPLE
               ══════════════════════════════════════════════════════════ */}
            {filterType === 'profiles' && (() => {
              const displayProfiles = cleanQuery ? liveUsers : (liveUsers.length > 0 ? liveUsers : communityProfiles);
              return (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">People</h2>
                    <span className="text-xs text-neutral-400">{displayProfiles.length} profile{displayProfiles.length === 1 ? '' : 's'}</span>
                  </div>
                  {displayProfiles.length === 0 ? (
                    <div className="text-center py-16 text-neutral-400 text-sm">
                      {cleanQuery ? `No user profiles found matching "${cleanQuery}"` : 'No community profiles found'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {displayProfiles.map((u) => (
                        <div
                          key={u.id}
                          onClick={() => onNavigate && onNavigate('user_profile', null, null, null, null, u.id)}
                          className="group bg-[#181818] hover:bg-[#282828] p-5 rounded-xl cursor-pointer transition-all flex items-center gap-4 shadow-md"
                        >
                          <div
                            className="w-14 h-14 rounded-full overflow-hidden flex-shrink-0 border border-white/10 flex items-center justify-center font-bold text-white text-lg shadow-md"
                            style={{ backgroundColor: u.avatarColor || u.avatar_color || '#3b82f6' }}
                          >
                            {u.avatarUrl || u.avatar_url ? (
                              <img src={u.avatarUrl || u.avatar_url} alt={u.displayName || u.username} className="w-full h-full object-cover" />
                            ) : (
                              (u.displayName || u.username || 'U')[0].toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-white truncate group-hover:underline">
                              @{u.username}
                            </p>
                            {u.bio && (
                              <p className="text-xs text-neutral-400 line-clamp-1 mt-0.5 font-normal">
                                {u.bio}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onNavigate && onNavigate('user_profile', null, null, null, null, u.id);
                            }}
                            className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white text-white hover:text-black text-xs font-bold transition-all cursor-pointer flex-shrink-0"
                          >
                            Profile
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

          </div>
        ) : !isSearching ? (
          <div className="text-center py-20 space-y-3">
            <Music className="w-12 h-12 text-neutral-500 mx-auto stroke-[1.5]" />
            <h3 className="text-xl font-bold text-white">
              Vynity couldn't find anything for "{cleanQuery}"
            </h3>
            <p className="text-xs text-neutral-400 max-w-sm mx-auto">
              Please check your spelling or search for another artist, song, or album.
            </p>
          </div>
        ) : (
          <div className="text-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-white mx-auto mb-3" />
            <p className="text-sm font-medium text-neutral-400">Searching all music...</p>
          </div>
        )
      ) : (
        /* ── IDLE SEARCH (RECENT SEARCHES + TOP ARTISTS + TRENDING MUSIC) ── */
        <div className="space-y-8">
          
          {/* Authentic Recent Searches */}
          {recentSearches.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-white" />
                  <h2 className="text-2xl font-bold tracking-tight text-white">Recent searches</h2>
                </div>
                <button
                  onClick={() => {
                    clearRecentSearches();
                    setRecentSearches([]);
                  }}
                  className="text-xs font-bold text-neutral-400 hover:text-white hover:underline transition-colors cursor-pointer"
                >
                  Clear recent searches
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {recentSearches.slice(0, 6).map((item) => (
                  <div
                    key={`rec-card-${item.id || item.title}`}
                    onClick={() => {
                      if (item.type === 'song' && item.track) {
                        handlePlay(item.track);
                      } else if (item.type === 'artist') {
                        if (onNavigateArtist) onNavigateArtist(item.name || item.title, item.id);
                      } else {
                        setSearchQuery(item.query || item.title);
                      }
                    }}
                    className="group relative bg-[#181818] hover:bg-[#282828] p-3 rounded-lg cursor-pointer transition-all shadow-md flex flex-col items-center text-center"
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeRecentSearch(item.id || item.title);
                        setRecentSearches(getRecentSearches());
                      }}
                      className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 hover:bg-black/90 text-neutral-400 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-10 cursor-pointer"
                      title="Remove"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>

                    <div className="w-20 h-20 rounded-md overflow-hidden mb-2.5 bg-neutral-800 shadow-md flex items-center justify-center">
                      {item.type === 'artist' ? (
                        item.avatar ? (
                          <img src={item.avatar} alt={item.title} className="w-full h-full object-cover rounded-full" />
                        ) : (
                          <div className="w-full h-full rounded-full bg-white/10 flex items-center justify-center text-white font-bold text-lg">
                            {item.title?.[0]?.toUpperCase() || 'A'}
                          </div>
                        )
                      ) : item.cover ? (
                        <img src={item.cover} alt={item.title} className="w-full h-full object-cover rounded-md" />
                      ) : (
                        <Search className="w-6 h-6 text-neutral-400" />
                      )}
                    </div>

                    <p className="text-xs font-bold text-white group-hover:underline truncate w-full">
                      {item.title}
                    </p>
                    <p className="text-[10px] text-neutral-400 truncate mt-0.5 w-full capitalize">
                      {item.type === 'artist' ? 'Artist' : item.type === 'song' ? `Song • ${item.artist || ''}` : 'Search'}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* If no recent searches exist and user is idle, show a clean, elegant empty state */}
          {recentSearches.length === 0 && (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-4 animate-fade-in">
              <div className="w-16 h-16 rounded-full bg-white/[0.04] flex items-center justify-center text-neutral-500 border border-white/5">
                <Search className="w-7 h-7 stroke-[1.5]" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h3 className="text-lg font-bold text-white">Play what you love</h3>
                <p className="text-xs text-neutral-400">Search for artists, songs, podcasts, and more.</p>
              </div>
            </div>
          )}

        </div>
      )}

      {/* Add To Playlist Modal */}
      {modalTrack && (
        <AddToPlaylistModal
          track={modalTrack}
          isOpen={isAddToPlaylistOpen}
          onClose={() => {
            setIsAddToPlaylistOpen(false);
            setModalTrack(null);
          }}
        />
      )}

    </div>
  );
}
