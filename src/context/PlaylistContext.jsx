import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { INITIAL_PLAYLISTS, INITIAL_TRACKS } from '../data/initialTracks';
import { useAuth } from './AuthContext';
import { recordTasteSignal } from '../services/curatorEngine.js';

const PlaylistContext = createContext(null);
const STORAGE_KEY = 'vynity_local_playlists';
const LIKED_STORAGE_KEY = 'vynity_liked_track_ids';
const SAVED_TRACKS_KEY = 'vynity_saved_tracks';
const FOLLOWED_ARTISTS_KEY = 'vynity_followed_artists';

export const PlaylistProvider = ({ children }) => {
  const { user, token } = useAuth();

  const authFetch = useCallback(
    (url, options = {}) => {
      const activeToken = token || (typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null);
      const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
      };
      return fetch(url, {
        credentials: 'include',
        ...options,
        headers,
      });
    },
    [token]
  );

  // Followed artists with verified portraits
  const [followedArtists, setFollowedArtists] = useState(() => {
    try {
      const stored = localStorage.getItem(FOLLOWED_ARTISTS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });
  // Load playlists from localStorage or default (without liked-songs)
  const [playlists, setPlaylists] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed.filter((p) => p && p.id !== 'liked-songs' && !p.isLikedPlaylist);
        }
      }
    } catch (e) {
      console.error('Failed reading playlists from localStorage:', e);
    }
    return [];
  });

  // Liked tracks set
  const [likedTrackIds, setLikedTrackIds] = useState(() => {
    try {
      const stored = localStorage.getItem(LIKED_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
    } catch (e) {
      console.error('Failed reading liked tracks from localStorage:', e);
    }
    return [];
  });

  // Track objects dictionary (persists search tracks so liked & playlist tracks never disappear)
  const [savedTracksMap, setSavedTracksMap] = useState(() => {
    const initialMap = {};
    INITIAL_TRACKS.forEach((t) => {
      initialMap[t.id] = t;
    });

    try {
      const stored = localStorage.getItem(SAVED_TRACKS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return { ...initialMap, ...parsed };
      }
    } catch (e) {
      console.error('Failed reading saved tracks map:', e);
    }
    return initialMap;
  });

  // Toast notification state
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2500);
  }, []);

  // Sync playlists to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(playlists));
    } catch (e) {
      console.error('Failed saving playlists to localStorage:', e);
    }
  }, [playlists]);

  // Sync liked track IDs to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(likedTrackIds));
    } catch (e) {
      console.error('Failed saving liked tracks to localStorage:', e);
    }
  }, [likedTrackIds]);

  // Sync saved tracks dictionary to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SAVED_TRACKS_KEY, JSON.stringify(savedTracksMap));
    } catch (e) {
      console.error('Failed saving tracks map to localStorage:', e);
    }
  }, [savedTracksMap]);

  // Sync followed artists to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(FOLLOWED_ARTISTS_KEY, JSON.stringify(followedArtists));
    } catch (e) {
      console.error('Failed saving followed artists to localStorage:', e);
    }
  }, [followedArtists]);

  // Check if an artist is followed
  const isArtistFollowed = useCallback(
    (name, id = null) => {
      const cleanName = (name || '').trim().toLowerCase();
      return followedArtists.some(
        (a) =>
          (id && a.id === id) ||
          (cleanName && a.name && a.name.trim().toLowerCase() === cleanName)
      );
    },
    [followedArtists]
  );

  // Toggle follow status for an artist
  const toggleFollowArtist = useCallback(
    (artist) => {
      if (!artist || !artist.name) return;
      const cleanName = artist.name.trim().toLowerCase();
      const isAlreadyFollowed = followedArtists.some(
        (a) =>
          (artist.id && a.id === artist.id) ||
          (a.name && a.name.trim().toLowerCase() === cleanName)
      );
      const shouldFollow = !isAlreadyFollowed;

      setFollowedArtists((prev) => {
        if (!shouldFollow) {
          showToast(`Unfollowed ${artist.name}`);
          return prev.filter(
            (a) =>
              !(
                (artist.id && a.id === artist.id) ||
                (a.name && a.name.trim().toLowerCase() === cleanName)
              )
          );
        } else {
          showToast(`Following ${artist.name}`);
          return [
            {
              id: artist.id || `artist-${Date.now()}`,
              name: artist.name.trim(),
              photo: artist.photo || null,
              followedAt: Date.now(),
            },
            ...prev,
          ];
        }
      });

      // Persist to SQLite backend
      authFetch('/api/user/artists/follow', {
        method: 'POST',
        body: JSON.stringify({
          artistName: artist.name.trim(),
          artistId: artist.id || null,
          photo: artist.photo || null,
          follow: shouldFollow,
        }),
      }).catch(() => {});
    },
    [followedArtists, showToast, authFetch]
  );

  // Check if a track is liked
  const isLiked = useCallback(
    (trackId) => {
      return likedTrackIds.includes(trackId);
    },
    [likedTrackIds]
  );

  // Toggle like (persists full track metadata into savedTracksMap)
  const toggleLike = useCallback(
    (track) => {
      if (!track) return;

      // Always save the track object so it can be replayed from Liked Songs
      setSavedTracksMap((prev) => ({
        ...prev,
        [track.id]: track,
      }));

      setLikedTrackIds((prev) => {
        const exists = prev.includes(track.id);
        if (exists) {
          showToast(`Removed "${track.title}" from Liked Songs`);
          return prev.filter((id) => id !== track.id);
        } else {
          showToast(`Saved "${track.title}" to Liked Songs`);
          try {
            recordTasteSignal(track, 'like');
          } catch {}
          return [track.id, ...prev];
        }
      });
    },
    [showToast]
  );

  const resetLibraryToGuest = useCallback(() => {
    setPlaylists([]);
    setLikedTrackIds([]);
    setFollowedArtists([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LIKED_STORAGE_KEY);
      localStorage.removeItem(FOLLOWED_ARTISTS_KEY);
      localStorage.removeItem(SAVED_TRACKS_KEY);
      localStorage.removeItem('vynity_local_playlists');
      localStorage.removeItem('vynity_playlists');
      localStorage.removeItem('vynity_liked_track_ids');
      localStorage.removeItem('vynity_saved_tracks');
      localStorage.removeItem('vynity_followed_artists');
    } catch {}
  }, []);

  // Listen for instant auth logout across the entire window
  useEffect(() => {
    const handleLogout = () => {
      resetLibraryToGuest();
    };
    window.addEventListener('vynity_auth_logout', handleLogout);
    return () => window.removeEventListener('vynity_auth_logout', handleLogout);
  }, [resetLibraryToGuest]);

  // Sync with cloud backend on mount and when authentication user changes
  useEffect(() => {
    if (!user) {
      // Preserve guest playlists and followed artists in localStorage on refresh
      return;
    }

    const syncCloudPlaylists = async () => {
      try {
        const res = await authFetch('/api/user/playlists');
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.playlists)) {
            setPlaylists((localPlaylists) => {
              const map = new Map();
              localPlaylists.forEach((p) => { if (p && p.id) map.set(p.id, p); });
              data.playlists.forEach((p) => {
                if (p && p.id) {
                  map.set(p.id, {
                    ...p,
                    tracks: Array.isArray(p.tracks) ? p.tracks : [],
                  });
                }
              });
              const merged = Array.from(map.values());
              try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
              } catch {}
              return merged;
            });
          }
        }
      } catch {}
    };

    const syncCloudArtists = async () => {
      try {
        const res = await authFetch('/api/user/artists');
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.artists)) {
            setFollowedArtists((prev) => {
              const map = new Map();
              prev.forEach((a) => { if (a && a.name) map.set(a.name.toLowerCase(), a); });
              data.artists.forEach((a) => {
                if (a && a.name) {
                  const existing = map.get(a.name.toLowerCase());
                  map.set(a.name.toLowerCase(), {
                    id: a.id || existing?.id,
                    name: a.name,
                    photo: a.photo || existing?.photo || null,
                    followedAt: existing?.followedAt || Date.now(),
                  });
                }
              });
              const merged = Array.from(map.values());
              try {
                localStorage.setItem(FOLLOWED_ARTISTS_KEY, JSON.stringify(merged));
              } catch {}
              return merged;
            });
          }
        }
      } catch {}
    };

    syncCloudPlaylists();
    syncCloudArtists();
  }, [user?.id, resetLibraryToGuest, authFetch]);

  // Create Playlist (Defaults to Private)
  const createPlaylist = useCallback(
    (name, description = '', visibility = 'private', cover = null) => {
      const trimmed = name.trim();
      if (!trimmed) return null;

      const newId = `playlist-${Date.now()}`;
      const isPublic = visibility === 'public';
      const newPlaylist = {
        id: newId,
        name: trimmed,
        description: description.trim() || 'Custom playlist created in Vynity.',
        cover: cover || null,
        tracks: [],
        visibility: visibility || 'private',
        is_public: isPublic,
        excludeFromTaste: false,
      };

      setPlaylists((prev) => [newPlaylist, ...prev]);
      showToast('Added to Your Library.');

      // Sync to cloud backend if logged in
      authFetch('/api/playlist/create', {
        method: 'POST',
        body: JSON.stringify({
          id: newId,
          title: trimmed,
          description: newPlaylist.description,
          cover: cover || null,
          visibility,
          tracks: [],
        }),
      }).catch(() => {});

      return newPlaylist;
    },
    [showToast, authFetch]
  );

  // Update Playlist Metadata (Name, Description, Cover, Visibility)
  const updatePlaylist = useCallback(
    (playlistId, updates = {}) => {
      if (!playlistId) return;
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (pl.id === playlistId) {
            return { ...pl, ...updates };
          }
          return pl;
        });
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });

      // Sync to server backend
      authFetch('/api/playlist/update', {
        method: 'POST',
        body: JSON.stringify({ playlistId, ...updates }),
      }).catch(() => {});
    },
    [authFetch]
  );

  // Update Playlist Cover directly
  const updatePlaylistCover = useCallback(
    (playlistId, coverUrl) => {
      updatePlaylist(playlistId, { cover: coverUrl });
      showToast('Playlist artwork updated.');
    },
    [updatePlaylist, showToast]
  );

  // Delete Playlist
  const deletePlaylist = useCallback(
    (playlistId) => {
      if (playlistId === 'liked-songs') return;
      setPlaylists((prev) => {
        const target = prev.find((p) => p.id === playlistId);
        if (target) {
          showToast('Removed from Your Library.');
        }
        return prev.filter((p) => p.id !== playlistId);
      });

      // Sync deletion to cloud backend
      authFetch('/api/playlist/delete', {
        method: 'POST',
        body: JSON.stringify({ playlistId }),
      }).catch(() => {});
    },
    [showToast, authFetch]
  );

  // Add track to playlist (persists full track metadata)
  const addTrackToPlaylist = useCallback(
    (playlistId, track) => {
      if (!playlistId || !track) return;

      const trackObj = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        cover: track.cover || '',
        duration: track.duration || 0,
        source: track.source || 'youtube',
        videoId: track.videoId || null,
        url: track.url || null,
        scUrl: track.scUrl || null,
      };

      setSavedTracksMap((prev) => ({
        ...prev,
        [track.id]: trackObj,
      }));

      setPlaylists((prev) => {
        return prev.map((p) => {
          if (p.id === playlistId) {
            const currentTracks = Array.isArray(p.tracks) ? p.tracks : [];
            const exists = currentTracks.some((t) => {
              const id = typeof t === 'string' ? t : t?.id;
              return id === track.id;
            });

            if (exists) {
              showToast(`"${track.title}" is already in "${p.name}"`);
              return p;
            }

            try {
              recordTasteSignal(track, 'playlist_add');
            } catch {}

            showToast(`Added "${track.title}" to "${p.name}"`);
            return {
              ...p,
              cover: p.cover || track.cover,
              tracks: [...currentTracks, trackObj],
            };
          }
          return p;
        });
      });

      // Sync addition to cloud backend
      fetch('/api/playlist/add-track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistId, track: trackObj }),
      }).catch(() => {});
    },
    [showToast]
  );

  // Remove track from playlist
  const removeTrackFromPlaylist = useCallback(
    (playlistId, trackId) => {
      setPlaylists((prev) => {
        return prev.map((p) => {
          if (p.id === playlistId) {
            const remaining = (p.tracks || []).filter((item) => {
              const id = typeof item === 'string' ? item : item?.id;
              return id !== trackId;
            });
            const firstCover = remaining.length > 0
              ? (typeof remaining[0] === 'object' ? remaining[0].cover : savedTracksMap[remaining[0]]?.cover)
              : null;
            return {
              ...p,
              cover: firstCover || p.cover,
              tracks: remaining,
            };
          }
          return p;
        });
      });
      showToast('Removed from playlist.');

      // Sync removal to cloud backend
      fetch('/api/playlist/remove-track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistId, trackId }),
      }).catch(() => {});
    },
    [showToast, savedTracksMap]
  );

  // Import full Spotify / YouTube / Apple Music playlist
  const importSpotifyPlaylist = useCallback(
    (spotifyData) => {
      if (!spotifyData || !spotifyData.tracks || !spotifyData.tracks.length) return null;

      const newTracksMap = {};
      const fullTrackObjects = [];

      spotifyData.tracks.forEach((track, idx) => {
        const fullTrack = {
          ...track,
          id: track.id || `track-${idx}-${Date.now().toString(36)}`,
          title: track.title || 'Unknown Track',
          artist: track.artist || 'Unknown Artist',
          album: track.album || spotifyData.title,
          cover: track.cover || spotifyData.cover || 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg',
          duration: track.duration || 0,
        };
        newTracksMap[fullTrack.id] = fullTrack;
        fullTrackObjects.push(fullTrack);
      });

      // Persist full track objects to library map
      setSavedTracksMap((prev) => ({
        ...prev,
        ...newTracksMap,
      }));

      const newPlaylist = {
        id: `spotify-${spotifyData.type || 'playlist'}-${spotifyData.id || Date.now()}`,
        name: spotifyData.title || 'Imported Playlist',
        description:
          spotifyData.description || `Imported playlist (${fullTrackObjects.length} tracks)`,
        cover:
          spotifyData.cover ||
          fullTrackObjects[0]?.cover ||
          'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f6/15/d0/f615d0ab-e0c4-575d-907e-1cc084642357/24UMGIM61704.rgb.jpg/600x600bb.jpg',
        tracks: fullTrackObjects, // Store complete track objects!
        visibility: 'private',
        is_public: false,
        isSpotifyImport: true,
        spotifyId: spotifyData.id,
        spotifyType: spotifyData.type || 'playlist',
        excludeFromTaste: true, // Imported playlists are quarantined from taste profile by default
      };

      setPlaylists((prev) => [newPlaylist, ...prev.filter((p) => p.id !== newPlaylist.id)]);
      showToast(`Imported "${newPlaylist.name}" (${fullTrackObjects.length} tracks) • Saved as Private`);

      // Sync imported playlist and all tracks to cloud backend
      fetch('/api/playlist/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: newPlaylist.id,
          title: newPlaylist.name,
          description: newPlaylist.description,
          cover: newPlaylist.cover,
          visibility: 'private',
          tracks: fullTrackObjects,
        }),
      }).catch(() => {});

      // Asynchronously resolve authentic album artwork for any tracks still using the playlist cover
      if (spotifyData.type !== 'album') {
        spotifyData.tracks.forEach((track) => {
          if (!track.cover || track.cover === spotifyData.cover) {
            const q = `${track.artist} ${track.title}`.trim();
            fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=1`)
              .then((r) => r.json())
              .then((d) => {
                const art = d.results?.[0]?.artworkUrl100?.replace('100x100bb', '600x600bb');
                if (art) {
                  setSavedTracksMap((prev) => ({
                    ...prev,
                    [track.id]: {
                      ...(prev[track.id] || track),
                      cover: art,
                    },
                  }));
                }
              })
              .catch(() => {});
          }
        });
      }

      return newPlaylist;
    },
    [showToast]
  );

  // Set 3-tier playlist visibility: 'private' | 'unlisted' | 'public'
  const setPlaylistVisibility = useCallback(
    (playlistId, nextVisibility) => {
      const validVisibility = ['private', 'unlisted', 'public'].includes(nextVisibility)
        ? nextVisibility
        : 'private';
      const isPublic = validVisibility === 'public';
      let targetPlaylist = null;

      setPlaylists((prev) => {
        const updated = prev.map((p) => {
          if (p.id === playlistId) {
            targetPlaylist = { ...p, visibility: validVisibility, is_public: isPublic };
            return targetPlaylist;
          }
          return p;
        });
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        } catch {}
        return updated;
      });

      // Synchronize with backend
      if (targetPlaylist) {
        const fullTracks = (targetPlaylist.tracks || []).map((item) => {
          if (typeof item === 'object' && item !== null) return item;
          return savedTracksMap[item] || { id: item };
        }).filter(Boolean);

        fetch('/api/playlist/set-visibility', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playlistId,
            visibility: validVisibility,
            isPublic,
            playlist: {
              ...targetPlaylist,
              tracks: fullTracks,
            },
          }),
        }).catch(() => {});
      }

      if (validVisibility === 'public') {
        showToast('Playlist is now Public (visible on your profile & search)');
      } else if (validVisibility === 'unlisted') {
        showToast('Playlist is now Unlisted (accessible via link only)');
      } else {
        showToast('Playlist is now Private (only you can see it)');
      }

      return validVisibility;
    },
    [savedTracksMap, showToast]
  );

  // Toggle Playlist Public vs Private visibility (Cycle: private -> public -> private)
  const togglePlaylistPublic = useCallback(
    (playlistId, explicitValue) => {
      const current = playlists.find((p) => p.id === playlistId);
      const isCurrentlyPublic = current?.visibility === 'public' || Boolean(current?.is_public);
      const next = typeof explicitValue === 'boolean' ? (explicitValue ? 'public' : 'private') : (isCurrentlyPublic ? 'private' : 'public');
      setPlaylistVisibility(playlistId, next);
      return next === 'public';
    },
    [playlists, setPlaylistVisibility]
  );

  // Helper to resolve full track objects for any playlist or liked songs (bulletproof)
  const getPlaylistTracks = useCallback(
    (playlistId) => {
      if (playlistId === 'liked-songs') {
        return likedTrackIds
          .map((item) => (typeof item === 'object' && item !== null ? item : savedTracksMap[item]))
          .filter(Boolean);
      }
      const found = playlists.find((p) => p.id === playlistId);
      if (!found || !Array.isArray(found.tracks)) return [];

      return found.tracks
        .map((item) => {
          if (typeof item === 'object' && item !== null && (item.title || item.name)) {
            return item;
          }
          const id = typeof item === 'string' ? item : item?.id;
          return savedTracksMap[id] || (typeof item === 'object' ? item : null);
        })
        .filter((t) => t && (t.title || t.name));
    },
    [playlists, likedTrackIds, savedTracksMap]
  );

  return (
    <PlaylistContext.Provider
      value={{
        playlists,
        likedTrackIds,
        followedArtists,
        toastMessage,
        isLiked,
        toggleLike,
        isLikedTrack: isLiked,
        toggleLikeTrack: toggleLike,
        createPlaylist,
        updatePlaylist,
        updatePlaylistCover,
        deletePlaylist,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        importSpotifyPlaylist,
        getPlaylistTracks,
        isArtistFollowed,
        toggleFollowArtist,
        setPlaylistVisibility,
        togglePlaylistPublic,
        resetLibraryToGuest,
        showToast,
      }}
    >
      {children}
    </PlaylistContext.Provider>
  );
};

export const usePlaylists = () => {
  const context = useContext(PlaylistContext);
  if (!context) {
    throw new Error('usePlaylists must be used within a PlaylistProvider');
  }
  return context;
};
