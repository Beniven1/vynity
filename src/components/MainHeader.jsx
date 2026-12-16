import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Share2,
  Settings,
  LogOut,
  User,
  Play,
  Plus,
  Check,
  CornerDownLeft,
  BadgeCheck,
  Mic2,
  Music2,
  Loader2,
  Download,
} from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { useAudio } from '../context/AudioContext';
import { useAuth } from '../context/AuthContext';
import VynityLogo from './VynityLogo';
import {
  searchLiveMusic,
  searchLiveArtists,
  resolveArtistAvatar,
  getRecentSearches,
  addRecentSearch,
  removeRecentSearch,
  clearRecentSearches,
  recordTrackSearchClick,
} from '../services/searchService';
import { identifySurroundingAudio } from '../services/audioIdentifyService';

export default function MainHeader({
  currentView,
  searchQuery,
  setSearchQuery,
  canBack,
  canFwd,
  onBack,
  onFwd,
  onNavigate,
  onNavigateArtist,
  onOpenSettings,
}) {
  const { showToast, playlists, isArtistFollowed, toggleFollowArtist, addTrackToPlaylist } = usePlaylists();
  const { playTrack, currentTrack, isPlaying, togglePlay } = useAudio();
  const { user, openAuthModal, logout } = useAuth();

  const [userName, setUserName] = useState(() => {
    return user ? (user.displayName || user.username) : 'Guest';
  });

  useEffect(() => {
    if (user) {
      setUserName(user.displayName || user.username);
    } else {
      setUserName('Guest');
    }
  }, [user]);

  const initial = user ? (user.displayName || user.username)[0].toUpperCase() : 'G';

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  // ── Instant Search Dropdown State (Matching Spotify Screenshot 1) ──
  const [isSearchPopupOpen, setIsSearchPopupOpen] = useState(false);
  const [popupSongs, setPopupSongs] = useState([]);
  const [popupArtists, setPopupArtists] = useState([]);
  const [popupUsers, setPopupUsers] = useState([]);
  const [isPopupSearching, setIsPopupSearching] = useState(false);
  const [recentSearches, setRecentSearches] = useState(() => getRecentSearches());
  const [isHeaderListening, setIsHeaderListening] = useState(false);
  const searchContainerRef = useRef(null);
  const debounceTimerRef = useRef(null);

  const handleHeaderListen = (e) => {
    e.stopPropagation();
    if (isHeaderListening) return;
    setIsHeaderListening(true);
    showToast('Listening for music around you...');
    identifySurroundingAudio((statusType, message, track) => {
      if (statusType === 'success' && track) {
        showToast(`Identified: ${track.artist} - ${track.title}`);
        setSearchQuery(`${track.artist} - ${track.title}`);
        handleExecuteSearch(`${track.artist} - ${track.title}`);
        setIsHeaderListening(false);
      } else if (statusType === 'no_match' || statusType === 'denied' || statusType === 'error') {
        showToast(message);
        setIsHeaderListening(false);
      }
    });
  };

  // Sync recent searches on external changes
  useEffect(() => {
    const handleRecentsChange = () => {
      setRecentSearches(getRecentSearches());
    };
    window.addEventListener('vynity_recent_searches_change', handleRecentsChange);
    return () => {
      window.removeEventListener('vynity_recent_searches_change', handleRecentsChange);
    };
  }, []);

  // Automatically fetch & backfill authentic artist photos (guarded against re-render loops)
  const resolvedAvatarsRef = useRef(new Set());
  useEffect(() => {
    const missing = recentSearches.filter(
      (item) => item.type === 'artist' && !item.avatar && (item.title || item.name) && !resolvedAvatarsRef.current.has(item.title || item.name)
    );
    if (missing.length > 0) {
      missing.forEach(async (art) => {
        const name = art.title || art.name;
        resolvedAvatarsRef.current.add(name);
        try {
          const pic = await resolveArtistAvatar(name);
          if (pic) {
            addRecentSearch({
              ...art,
              avatar: pic,
            });
          }
        } catch {}
      });
    }
  }, [recentSearches]);

  // Close popups on click outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setIsSearchPopupOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Live search inside popup
  useEffect(() => {
    const raw = searchQuery || '';
    const isSpecialSearch = raw === ' ' || raw === '@' || (raw.length > 0 && raw.trim() === '');
    const clean = isSpecialSearch ? raw : raw.trim();
    if (!clean && !isSpecialSearch) {
      setPopupSongs([]);
      setPopupArtists([]);
      setPopupUsers([]);
      setIsPopupSearching(false);
      return;
    }

    setIsPopupSearching(true);
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(async () => {
      try {
        const isUserSearchOnly = clean === '@' || clean.startsWith('@') || isSpecialSearch;
        const [songs, artists, usersRes] = await Promise.all([
          isUserSearchOnly ? Promise.resolve([]) : searchLiveMusic(clean).catch(() => []),
          isUserSearchOnly ? Promise.resolve([]) : searchLiveArtists(clean).catch(() => []),
          fetch(`/api/users/search?q=${encodeURIComponent(clean === '@' ? '' : clean.replace(/^@/, ''))}`)
            .then((r) => (r.ok ? r.json() : { users: [] }))
            .then((d) => d.users || [])
            .catch(() => []),
        ]);
        setPopupSongs(songs.slice(0, 4));
        setPopupArtists(artists.slice(0, 2));
        setPopupUsers(usersRes.slice(0, 4));
      } catch {
        setPopupSongs([]);
        setPopupArtists([]);
        setPopupUsers([]);
      } finally {
        setIsPopupSearching(false);
      }
    }, 180);

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [searchQuery]);

  const handleExecuteSearch = (queryToUse = searchQuery) => {
    const raw = queryToUse || '';
    const isSpecial = raw === ' ' || raw === '@' || (raw.length > 0 && raw.trim() === '');
    const q = isSpecial ? raw : raw.trim();
    if (!q && !isSpecial) return;
    addRecentSearch({
      type: 'query',
      id: `q-${q.toLowerCase()}`,
      title: q,
      query: q,
    });
    setSearchQuery(q);
    setIsSearchPopupOpen(false);
    if (onNavigate) onNavigate('search');
  };

  const handleSelectSong = (song) => {
    addRecentSearch({
      type: 'song',
      id: song.id,
      title: song.title,
      artist: song.artist,
      cover: song.cover,
      track: song,
    });
    if (searchQuery) {
      recordTrackSearchClick(searchQuery, song);
    }
    playTrack(song, [song], 'Instant Search');
    setIsSearchPopupOpen(false);
  };

  const handleSelectArtist = async (artist) => {
    let resolvedAvatar = artist.avatar;
    if (!resolvedAvatar) {
      resolvedAvatar = await resolveArtistAvatar(artist.name);
    }
    addRecentSearch({
      type: 'artist',
      id: artist.id || `art-${artist.name}`,
      title: artist.name,
      name: artist.name,
      avatar: resolvedAvatar,
    });
    setIsSearchPopupOpen(false);
    if (onNavigateArtist) {
      onNavigateArtist(artist.name, artist.id);
    } else if (onNavigate) {
      onNavigate('artist', null, artist.name, null, artist.id);
    }
  };

  const handleShareProfile = () => {
    setIsDropdownOpen(false);
    const link = `https://vynity.app/user/${userName.toLowerCase()}`;
    try {
      navigator.clipboard.writeText(link);
    } catch {}
    showToast('Profile link copied to clipboard!');
  };

  const handleOpenSettings = () => {
    setIsDropdownOpen(false);
    if (onOpenSettings) {
      onOpenSettings();
    } else if (onNavigate) {
      onNavigate('settings');
    }
  };

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between px-4 sm:px-6 h-14 sm:h-16 border-b border-white/[0.06] bg-[#000000]/95 backdrop-blur-md flex-shrink-0 select-none">
      
      {/* ── Left: Back / Forward Buttons ── */}
      <div className="flex items-center gap-2">
        <button
          onClick={onBack}
          disabled={!canBack}
          className="w-8 h-8 flex items-center justify-center rounded-full bg-black/40 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none text-white transition-colors cursor-pointer"
          title="Go back"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          onClick={onFwd}
          disabled={!canFwd}
          className="w-8 h-8 flex items-center justify-center rounded-full bg-black/40 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none text-white transition-colors cursor-pointer"
          title="Go forward"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* ── Mobile Brand Center (Pure Logo Icon Only) ── */}
      <div
        onClick={() => onNavigate && onNavigate('home')}
        className="md:hidden flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
        title="Home"
      >
        <VynityLogo className="w-8 h-8" variant="badge" />
      </div>

      {/* ── Center: Search Bar with Instant Spotify Dropdown Overlay (Desktop Only) ── */}
      <div className="hidden md:block relative w-80 sm:w-[420px] max-w-lg" ref={searchContainerRef}>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onFocus={() => setIsSearchPopupOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchPopupOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleExecuteSearch();
              } else if (e.key === 'Escape') {
                setIsSearchPopupOpen(false);
              }
            }}
            placeholder="What do you want to play?"
            className="w-full bg-[#1f1f1f] hover:bg-[#282828] focus:bg-[#282828] border border-transparent focus:border-white/20 rounded-full pl-10 pr-16 py-2.5 text-xs sm:text-sm text-white placeholder-[#b3b3b3] focus:outline-none transition-all shadow-inner"
          />
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setPopupSongs([]);
                  setPopupArtists([]);
                }}
                className="text-neutral-400 hover:text-white text-xs p-1 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={handleHeaderListen}
              className={`p-1 rounded-full cursor-pointer transition-colors ${
                isHeaderListening ? 'bg-[#1ed760] text-black animate-pulse' : 'text-neutral-400 hover:text-white'
              }`}
              title="Identify music with Shazam"
            >
              <Mic2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* ── Spotify Instant Dropdown Popup (Matching Image 1 & 2) ── */}
        {isSearchPopupOpen && (
          <div className="absolute left-0 right-0 top-12 mt-1 bg-[#282828] text-white rounded-xl shadow-2xl border border-white/10 overflow-hidden z-50 animate-fade-in max-h-[460px] overflow-y-auto custom-scrollbar select-none">
            {/* CASE A: USER IS TYPING QUERY */}
            {searchQuery.trim() ? (
              <div className="py-1">
                {/* 1. Full Query Row */}
                <div
                  onClick={() => handleExecuteSearch()}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/10 cursor-pointer transition-colors text-xs font-semibold text-white group"
                >
                  <Search className="w-4 h-4 text-neutral-400 group-hover:text-white flex-shrink-0" />
                  <span className="truncate flex-1">{searchQuery}</span>
                </div>

                {isPopupSearching && popupSongs.length === 0 ? (
                  <div className="flex items-center justify-center py-6 text-neutral-400 gap-2 text-xs">
                    <Loader2 className="w-4 h-4 animate-spin text-white" />
                    <span>Searching...</span>
                  </div>
                ) : null}

                {/* 2. Live Song Results */}
                {popupSongs.map((song) => {
                  const isCur = currentTrack?.id === song.id;
                  const isCurPlaying = isCur && isPlaying;

                  return (
                    <div
                      key={`pop-song-${song.id}`}
                      onClick={() => handleSelectSong(song)}
                      className="group flex items-center justify-between px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded bg-[#181818] overflow-hidden flex-shrink-0 relative shadow-sm border border-white/5">
                          {song.cover ? (
                            <img src={song.cover} alt={song.title} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-neutral-500">
                              <Music2 className="w-4 h-4" />
                            </div>
                          )}
                          <div className={`absolute inset-0 bg-black/40 flex items-center justify-center transition-opacity ${
                            isCurPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}>
                            <Play className="w-3.5 h-3.5 fill-white text-white ml-0.5" />
                          </div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className={`text-xs font-bold truncate ${isCur ? 'text-white font-extrabold' : 'text-white'}`}>
                            {song.title}
                          </p>
                          <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                            Song • {song.artist}
                          </p>
                        </div>
                      </div>

                      {/* Add Button */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (playlists.length > 0) {
                            addTrackToPlaylist(playlists[0].id, song);
                          } else {
                            showToast('Added to Liked Songs');
                          }
                        }}
                        className="p-1.5 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                        title="Add to library"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}

                {/* 3. Live Artist Results */}
                {popupArtists.map((artist) => {
                  const isFollowed = isArtistFollowed(artist.name, artist.id);

                  return (
                    <div
                      key={`pop-art-${artist.id || artist.name}`}
                      onClick={() => handleSelectArtist(artist)}
                      className="group flex items-center justify-between px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors gap-3 border-t border-white/5"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-full overflow-hidden bg-neutral-800 flex-shrink-0 shadow-sm border border-white/10">
                          {artist.avatar ? (
                            <img src={artist.avatar} alt={artist.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full bg-white/10 flex items-center justify-center text-white font-bold text-xs">
                              {artist.name ? artist.name[0].toUpperCase() : 'A'}
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-white truncate">{artist.name}</p>
                            <BadgeCheck className="w-3.5 h-3.5 fill-blue-500 text-black flex-shrink-0" />
                          </div>
                          <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                            Artist
                          </p>
                        </div>
                      </div>

                      {/* Follow Button */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFollowArtist({
                            id: artist.id,
                            name: artist.name,
                            photo: artist.avatar,
                          });
                        }}
                        className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
                          isFollowed
                            ? 'border border-white text-white bg-white/15'
                            : 'border border-white/20 text-white hover:border-white'
                        }`}
                      >
                        {isFollowed ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}

                {/* 4. Live Profile / User Results */}
                {popupUsers.map((u) => (
                  <div
                    key={`pop-usr-${u.id}`}
                    onClick={() => {
                      setIsSearchPopupOpen(false);
                      if (onNavigate) onNavigate('user_profile', null, null, null, null, u.username || u.id);
                    }}
                    className="group flex items-center justify-between px-3 py-2 hover:bg-white/10 cursor-pointer transition-colors gap-3 border-t border-white/5"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div
                        className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white font-bold text-xs flex-shrink-0 shadow-sm border border-white/10"
                        style={{ backgroundColor: u.avatarColor || '#10b981' }}
                      >
                        {u.avatarUrl ? (
                          <img src={u.avatarUrl} alt={u.username} className="w-full h-full object-cover" />
                        ) : (
                          (u.username || 'U')[0].toUpperCase()
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{u.displayName || u.username}</p>
                        <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                          Profile • @{u.username}
                        </p>
                      </div>
                    </div>

                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-white/10 text-neutral-300">
                      Profile
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              /* CASE B: EMPTY QUERY -> SHOW RECENT SEARCHES */
              <div className="py-2">
                <div className="flex items-center justify-between px-4 py-1.5 mb-1">
                  <span className="text-xs font-bold text-white tracking-tight">Recent searches</span>
                  {recentSearches.length > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        clearRecentSearches();
                        setRecentSearches([]);
                      }}
                      className="text-[11px] font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {recentSearches.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-neutral-400">
                    Search for artists, songs, or playlists.
                  </div>
                ) : (
                  recentSearches.slice(0, 7).map((item) => (
                    <div
                      key={`recent-${item.id || item.title}`}
                      onClick={() => {
                        if (item.type === 'song' && item.track) {
                          handleSelectSong(item.track);
                        } else if (item.type === 'artist') {
                          handleSelectArtist(item);
                        } else {
                          handleExecuteSearch(item.query || item.title);
                        }
                      }}
                      className="group flex items-center justify-between px-4 py-2 hover:bg-white/10 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {item.type === 'artist' ? (
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-neutral-800 flex-shrink-0">
                            {item.avatar ? (
                              <img src={item.avatar} alt={item.title} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full bg-white/10 flex items-center justify-center text-white font-bold text-xs">
                                {item.title?.[0]?.toUpperCase() || 'A'}
                              </div>
                            )}
                          </div>
                        ) : item.type === 'song' && item.cover ? (
                          <img src={item.cover} alt={item.title} className="w-8 h-8 rounded object-cover flex-shrink-0" />
                        ) : (
                          <Search className="w-4 h-4 text-neutral-400 flex-shrink-0" />
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-white truncate">{item.title}</p>
                          {item.artist && (
                            <p className="text-[10px] text-neutral-400 truncate">Song • {item.artist}</p>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          removeRecentSearch(item.id || item.title);
                          setRecentSearches(getRecentSearches());
                        }}
                        className="p-1 rounded-full text-neutral-500 hover:text-white transition-colors cursor-pointer"
                        title="Remove from recents"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Right: User Profile Avatar (opens Settings) ── */}
      <div className="flex items-center gap-2.5 relative" ref={dropdownRef}>

        {/* User Avatar Circle or Log In / Sign Up Buttons (Matching Spotify Screenshot 1) */}
        {user ? (
          <button
            onClick={handleOpenSettings}
            className="w-9 h-9 rounded-full hover:scale-105 active:scale-95 flex items-center justify-center text-white font-extrabold text-xs shadow-md transition-all cursor-pointer border overflow-hidden"
            style={{
              backgroundColor: user.avatarColor || '#10b981',
              borderColor: isDropdownOpen ? '#ffffff' : 'rgba(255,255,255,0.1)',
            }}
            title={user.displayName || user.username}
          >
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.displayName || user.username}
                className="w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            ) : (
              initial
            )}
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <button
              onClick={() => openAuthModal('register')}
              className="text-neutral-400 hover:text-white font-bold text-xs transition-colors cursor-pointer px-2 py-1"
            >
              Sign up
            </button>
            <button
              onClick={() => openAuthModal('login')}
              className="px-6 py-2 rounded-full bg-white hover:bg-neutral-200 text-black font-bold text-xs transition-transform hover:scale-105 active:scale-95 shadow-md cursor-pointer"
            >
              Log in
            </button>
          </div>
        )}

        {/* ── Focused Profile Menu ── */}
        {isDropdownOpen && user && (
          <div className="absolute right-0 top-12 w-56 bg-[#242424] text-white rounded-xl shadow-2xl border border-white/10 py-2 z-50 animate-fade-in text-xs font-semibold">
            {/* User Header */}
            <div className="px-4 py-2.5 border-b border-white/10 flex items-center gap-3">
              <div
                className="w-8 h-8 rounded-full text-white font-black flex items-center justify-center text-xs flex-shrink-0 overflow-hidden"
                style={{ backgroundColor: user.avatarColor || '#10b981' }}
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.displayName || user.username}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  initial
                )}
              </div>
              <div className="min-w-0">
                <p className="font-bold text-white truncate text-sm">{user.displayName || user.username}</p>
                <p className="text-[10px] text-neutral-400 font-mono truncate">
                  @{user.username}
                </p>
              </div>
            </div>

            <div className="pt-1.5 pb-1">
              {/* Account / Settings */}
              <button
                onClick={() => {
                  setIsDropdownOpen(false);
                  openAuthModal();
                }}
                className="w-full flex items-center gap-2.5 px-4 py-2 hover:bg-white/10 text-left transition-colors cursor-pointer text-neutral-200 hover:text-white"
              >
                <User className="w-3.5 h-3.5 text-neutral-400" />
                <span>Account Info</span>
              </button>

              <button
                onClick={handleOpenSettings}
                className="w-full flex items-center gap-2.5 px-4 py-2 hover:bg-white/10 text-left transition-colors cursor-pointer text-neutral-200 hover:text-white"
              >
                <Settings className="w-3.5 h-3.5 text-neutral-400" />
                <span>Preferences</span>
              </button>

              <div className="my-1 border-t border-white/10" />

              {/* Log Out */}
              <button
                onClick={async () => {
                  setIsDropdownOpen(false);
                  await logout();
                  showToast('Signed out of Vynity');
                }}
                className="w-full flex items-center gap-2.5 px-4 py-2 hover:bg-white/10 text-left transition-colors cursor-pointer text-red-400/90 hover:text-red-300"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        )}

      </div>

    </header>
  );
}
