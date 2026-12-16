/**
 * Live Music Search Engine
 * Searches iTunes API for rich metadata (600x600 artwork, official title, artist, album, full duration)
 * and resolves YouTube Video IDs for full-length, unconstrained audio playback.
 */

import { formatTime } from '../utils/formatTime.js';
import { fetchDeezer } from './deezerApi.js';
import { INITIAL_PLAYLISTS, INITIAL_TRACKS } from '../data/initialTracks.js';
import { KNOWN_ARTISTS } from './artistService.js';

const searchCache = new Map();
const videoIdCache = new Map();
const artistSearchCache = new Map();
const artistAvatarCache = new Map();
let chartArtistsCache = null;
let chartTracksCache = null;

/**
 * Format duration in seconds to mm:ss
 */
function formatSeconds(secs) {
  if (!secs || isNaN(secs)) return '0:00';
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Resolve YouTube Video ID & candidate alternates for 100% resilient audio playback
 */
export async function resolveYouTubeDetails(artist, title, duration = null) {
  const durKey = duration ? Math.round(duration) : 'any';
  const key = `${(artist || '').toLowerCase()}:::${(title || '').toLowerCase()}:::${durKey}`;
  if (videoIdCache.has(key)) {
    const cached = videoIdCache.get(key);
    return typeof cached === 'object' && cached !== null
      ? cached
      : { videoId: cached, allIds: [cached] };
  }

  try {
    const q = `${artist} ${title} official audio`;
    const durParam = duration ? `&duration=${Math.round(duration)}` : '';
    const artistParam = `&artist=${encodeURIComponent(artist || '')}`;
    const titleParam = `&title=${encodeURIComponent(title || '')}`;
    const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:5173';
    const res = await fetch(`${baseUrl}/api/yt-resolve?q=${encodeURIComponent(q)}${durParam}${artistParam}${titleParam}`);
    if (res.ok) {
      const data = await res.json();
      if (data.videoId) {
        const result = {
          videoId: data.videoId,
          allIds: data.allIds && data.allIds.length > 0 ? data.allIds : [data.videoId],
        };
        videoIdCache.set(key, result);
        return result;
      }
    }
  } catch (err) {
    console.warn('[searchService] yt-resolve fetch error:', err);
  }

  return null;
}

export async function resolveYouTubeVideoId(artist, title, duration = null) {
  const details = await resolveYouTubeDetails(artist, title, duration);
  return details?.videoId || null;
}

/**
 * Search iTunes Store for full-track metadata with 600x600 high-res artwork
 */
async function searchITunes(query, limit = 25) {
  const isJunkQuery = /(?:karaoke|tribute|cover)/i.test(query);
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`iTunes search error: ${res.status}`);
  const data = await res.json();

  if (!data.results || !Array.isArray(data.results)) {
    return [];
  }

  return data.results
    .filter((item) => {
      if (!item.trackName || !item.artistName) return false;
      if (!isJunkQuery) {
        const text = `${item.trackName} ${item.artistName} ${item.collectionName || ''}`;
        if (/(?:karaoke|tribute|originally performed|made famous by|backing track|in the style of|ringtone)/i.test(text)) {
          return false;
        }
      }
      // Strict disambiguation: exclude Latin Christian music that belongs to the other Marino
      if (query.toLowerCase().trim() === 'marino') {
        if (item.artistName && item.artistName.toLowerCase() === 'marino' && item.artistId && Number(item.artistId) !== 1458831421) {
          return false;
        }
        if (/(?:tribulacion|tribulación|dios|senor|señor|lista|evangelio|espiritu|santo|gloria|aleluya|himnos|oracion|oración|pueblo|tocado|amado)/i.test(`${item.trackName} ${item.collectionName || ''}`)) {
          return false;
        }
      }
      return true;
    })
    .map((item, idx) => {
      const durSec = Math.round((item.trackTimeMillis || 180000) / 1000);
      const highResCover = item.artworkUrl100
        ? item.artworkUrl100.replace('100x100bb', '600x600bb')
        : 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg';

      return {
        id: `itunes-${item.trackId}`,
        title: item.trackName,
        artist: item.artistName,
        artistId: item.artistId,
        album: item.collectionName || 'Single',
        albumId: item.collectionId ? String(item.collectionId) : null,
        duration: durSec,
        formattedDuration: formatSeconds(durSec),
        cover: highResCover,
        genre: item.primaryGenreName || 'Music',
        year: item.releaseDate ? new Date(item.releaseDate).getFullYear() : 2024,
        color: '#ffffff',
        source: 'youtube',
        preview: item.previewUrl || null,
        isFullLength: true,
        isExplicit: item.trackExplicitness === 'explicit',
        rank: Math.max(150000, 920000 - idx * 22000), // Preserves Apple Music hit hierarchy
      };
    });
}

/**
 * Search Deezer catalog with intelligent inverted index ranking
 */
async function searchDeezerTracks(query, limit = 30) {
  try {
    const data = await fetchDeezer(`/search?q=${encodeURIComponent(query)}&order=RANKING&limit=${limit}`);
    if (!data || !data.data || !Array.isArray(data.data)) return [];
    return data.data.map((t) => ({
      id: `dz-${t.id}`,
      title: t.title_short || t.title,
      artist: t.artist?.name || 'Unknown Artist',
      artistId: t.artist?.id || null,
      album: t.album?.title || 'Single',
      albumId: t.album?.id ? `dz-${t.album.id}` : null,
      cover: t.album?.cover_xl || t.album?.cover_big || t.album?.cover_medium,
      duration: t.duration,
      formattedDuration: formatSeconds(t.duration),
      preview: t.preview || null,
      rank: t.rank || 0,
      isExplicit: !!t.explicit_lyrics,
      color: '#ffffff',
      source: 'youtube',
      isFullLength: true,
    }));
  } catch (err) {
    console.warn('[SearchService] Deezer search failed:', err);
    return [];
  }
}

const cleanTokenStr = (s) => (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();

function normalizeSlang(s) {
  return cleanTokenStr(s)
    .replace(/\bgurls\b/g, 'girls')
    .replace(/\bgirls\b/g, 'girls')
    .replace(/\bu\b/g, 'you')
    .replace(/\bur\b/g, 'your')
    .replace(/\bpt\b/g, 'part')
    .replace(/\bfeat\b/g, '')
    .replace(/\bft\b/g, '');
}

/**
 * Google-grade multi-token relevance scoring function with stream popularity rank weighting
 */
function scoreSearchResult(track, query) {
  const rawQ = (query || '').toLowerCase().trim();
  const qNorm = normalizeSlang(rawQ);
  const qTokens = qNorm.split(/\s+/).filter(Boolean);

  const rawTitle = (track.title || '').toLowerCase();
  const rawArtist = (track.artist || '').toLowerCase();
  const rawAlbum = (track.album || '').toLowerCase();

  const titleNorm = normalizeSlang(rawTitle);
  const artistNorm = normalizeSlang(rawArtist);

  let score = 0;

  // Severe penalty for karaoke / tribute / covers unless explicitly requested
  const isJunk = /(?:karaoke|tribute|originally performed|made famous by|backing track|in the style of|ringtone)/i.test(
    `${rawTitle} ${rawArtist}`
  );
  if (isJunk && !/(?:karaoke|tribute|cover)/i.test(rawQ)) {
    score -= 5000;
  }

  // 1. Artist exact / prefix matches (crucial when user searches an artist like "Sarcastic Sounds" or "Drake")
  if (artistNorm === qNorm) {
    score += 2600;
  } else if (artistNorm.startsWith(qNorm)) {
    score += rawQ.length <= 3 ? 600 : 1400;
  } else if (artistNorm.includes(qNorm)) {
    score += rawQ.length <= 3 ? 300 : 900;
  }

  // 2. Title exact / prefix matches (handles slang: "california girls" <-> "california gurls")
  if (titleNorm === qNorm) {
    score += 2600;
  } else if (titleNorm.startsWith(qNorm)) {
    score += rawQ.length <= 3 ? 2400 : 1600;
  } else if (titleNorm.includes(qNorm)) {
    score += 800;
  }

  // 3. Multi-token coverage across title & artist
  let matchedTokens = 0;
  let inTitle = 0;
  let inArtist = 0;
  for (const t of qTokens) {
    const hasT = titleNorm.includes(t);
    const hasA = artistNorm.includes(t);
    if (hasT) { inTitle++; score += 250; }
    if (hasA) { inArtist++; score += 200; }
    if (hasT || hasA) matchedTokens++;
  }

  // All query words are accounted for
  if (matchedTokens === qTokens.length && qTokens.length > 0) {
    score += 2500;
  }

  // Query spans both artist and song title (High precision match)
  if (inTitle > 0 && inArtist > 0) {
    score += 4000;
  }

  // 4. Global Stream Popularity Rank from Deezer/iTunes (0 to 1,000,000)
  // Ensures world-famous original tracks beat random bedroom covers
  if (track.rank) {
    const popularityWeight = rawQ.length <= 3 ? 3600 : 2000;
    score += Math.round((track.rank / 1000000) * popularityWeight);
  }

  // 4b. Audius & Audiomack Indie Discovery Boost
  if (track.source === 'audius' || track.source === 'audiomack') {
    score += 2000;
  }

  // 5. Authoritative Lyric Query Boost (When user searches song lyrics instead of song title)
  if (track.lyricSnippet || track.fromGenius) {
    let snippetTokens = 0;
    const snippetNorm = normalizeSlang((track.lyricSnippet || '').toLowerCase());
    for (const t of qTokens) {
      if (snippetNorm.includes(t)) snippetTokens++;
    }
    // If title didn't match directly, this is a full-text lyric query — boost to top
    if (inTitle === 0 && inArtist === 0) {
      score += 3200 + snippetTokens * 400;
    } else {
      score += 1200 + snippetTokens * 200;
    }
  }

  return score;
}

export async function searchSoundCloudTracks(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];
  try {
    const res = await fetch(`/api/soundcloud-search?q=${encodeURIComponent(trimmed)}`);
    if (res.ok) {
      const data = await res.json();
      return data.tracks || [];
    }
  } catch {}
  return [];
}

export async function searchAudiusTracks(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];
  try {
    const res = await fetch(`/api/audius-search?q=${encodeURIComponent(trimmed)}`);
    if (res.ok) {
      const data = await res.json();
      return data.tracks || [];
    }
  } catch {}
  return [];
}

export async function searchAudiomackTracks(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];
  try {
    const res = await fetch(`/api/search/audiomack?q=${encodeURIComponent(trimmed)}&limit=15`);
    if (res.ok) {
      const data = await res.json();
      return data.tracks || [];
    }
  } catch {}
  return [];
}

/**
 * Search official Albums from Deezer
 */
export async function searchLiveAlbums(query, limit = 15) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];
  try {
    const data = await fetchDeezer(`/search/album?q=${encodeURIComponent(trimmed)}&limit=${limit}`);
    if (!data || !data.data || !Array.isArray(data.data)) return [];
    return data.data.map((a) => ({
      id: `dz-album-${a.id}`,
      albumId: `dz-${a.id}`,
      title: a.title,
      name: a.title,
      artist: a.artist?.name || 'Artist',
      artistId: a.artist?.id || null,
      cover: a.cover_xl || a.cover_big || a.cover_medium,
      coverImage: a.cover_xl || a.cover_big || a.cover_medium,
      trackCount: a.nb_tracks || 0,
      recordType: a.record_type || 'Album',
    }));
  } catch (err) {
    console.warn('[SearchService] Album search error:', err);
    return [];
  }
}

/**
 * Search user-created and community public playlists
 * (Excludes pre-baked demo playlists — only real user/community public playlists)
 */
export async function searchLivePlaylists(query, limit = 15) {
  const trimmed = (query || '').trim().toLowerCase();

  // 1. Local custom playlists from localStorage
  let localPlaylists = [];
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('vynity_local_playlists');
      if (raw) {
        const parsed = JSON.parse(raw);
        localPlaylists = (Array.isArray(parsed) ? parsed : [])
          .filter((p) => p && p.id !== 'liked-songs' && !p.isLikedPlaylist)
          .map((p) => ({
            id: p.id,
            title: p.name,
            name: p.name,
            description: p.description || 'Custom Playlist',
            creator: p.creator || 'You',
            author: p.creator || 'You',
            cover: p.cover || 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f6/15/d0/f615d0ab-e0c4-575d-907e-1cc084642357/24UMGIM61704.rgb.jpg/600x600bb.jpg',
            coverImage: p.cover || 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f6/15/d0/f615d0ab-e0c4-575d-907e-1cc084642357/24UMGIM61704.rgb.jpg/600x600bb.jpg',
            trackCount: p.tracks?.length || 0,
            tracks: p.tracks,
          }));
      }
    }
  } catch {}

  // 2. Community public playlists from SQLite backend
  let remotePublic = [];
  try {
    const searchUrl = trimmed
      ? `/api/playlists/search?q=${encodeURIComponent(trimmed)}`
      : `/api/playlists/search?limit=${limit}`;
    const res = await fetch(searchUrl);
    if (res.ok) {
      const data = await res.json();
      remotePublic = data.playlists || [];
    }
  } catch {}

  // Deduplicate pool by id
  const poolMap = new Map();
  [...localPlaylists, ...remotePublic].forEach((p) => {
    if (p && p.id && !poolMap.has(p.id)) {
      poolMap.set(p.id, p);
    }
  });
  const pool = Array.from(poolMap.values());

  if (!trimmed) {
    return pool.slice(0, limit);
  }

  const matches = pool.filter((p) => {
    const titleMatch = (p.title || '').toLowerCase().includes(trimmed);
    const descMatch = (p.description || '').toLowerCase().includes(trimmed);
    const creatorMatch = (p.creator || p.author || '').toLowerCase().includes(trimmed);
    return titleMatch || descMatch || creatorMatch;
  });

  return matches.slice(0, limit);
}

/**
 * Main live search function with multi-engine query & Google-grade ranking
 */
/**
 * Search tracks by lyrics snippet using NetEase full-text lyric indexing
 */
export async function searchByLyrics(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];
  try {
    const res = await fetch(`/api/lyrics-search?q=${encodeURIComponent(trimmed)}`);
    if (res.ok) {
      const data = await res.json();
      return data.tracks || [];
    }
  } catch {}
  return [];
}

/**
 * Record user search selection for search engine intent ranking
 */
export function recordTrackSearchClick(query, track) {
  if (!query || !track) return;
  try {
    fetch('/api/search-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: String(query).trim(),
        trackId: track.id,
        title: track.title,
        artist: track.artist,
      }),
    }).catch(() => {});
  } catch {}
}

/**
 * Multi-Engine Music Search with Studio Master Quality and Natural Alternate Versions
 */
export async function searchLiveMusic(query) {
  let trimmed = (query || '').trim();
  if (!trimmed) return [];

  // Direct Audiomack URL resolution (instant exact match for underground tracks, even with partial/truncated domain)
  const amMatch =
    trimmed.match(/(?:https?:\/\/)?(?:www\.)?(?:(?:[a-z0-9_.-]*au)?diomack\.com\/(?:embed\/)?|^)([a-zA-Z0-9_-]+)\/song\/([a-zA-Z0-9_-]+)/i) ||
    trimmed.match(/([a-zA-Z0-9_-]+)\/song\/([a-zA-Z0-9_-]+)/i);

  if (amMatch && amMatch[1] && amMatch[2]) {
    const canonicalAmUrl = `https://audiomack.com/${amMatch[1]}/song/${amMatch[2]}`;
    try {
      const amRes = await fetch(`/api/search/audiomack-resolve?url=${encodeURIComponent(canonicalAmUrl)}`);
      if (amRes.ok) {
        const amTrack = await amRes.json();
        if (amTrack && amTrack.id) {
          searchCache.set(trimmed.toLowerCase(), [amTrack]);
          searchCache.set(canonicalAmUrl.toLowerCase(), [amTrack]);
          return [amTrack];
        }
      }
    } catch (e) {
      console.warn('[SearchService] Audiomack direct resolve failed, falling back:', e);
    }
  }

  // Auto-extract track metadata if user pasted a direct music URL (Audiomack, SoundCloud, Audius)
  if (/^https?:\/\//i.test(trimmed)) {
    const am = trimmed.match(/audiomack\.com\/([^\/]+)\/song\/([^\/?#]+)/i);
    if (am) {
      const a = am[1].replace(/[-_]+/g, ' ').trim();
      const t = am[2].replace(/[-_]\d+$/g, '').replace(/[-_]+/g, ' ').trim();
      trimmed = `${a} ${t}`;
    } else {
      const sc = trimmed.match(/soundcloud\.com\/([^\/]+)\/([^\/?#]+)/i);
      if (sc && sc[2] !== 'sets') {
        const a = sc[1].replace(/[-_]+/g, ' ').trim();
        const t = sc[2].replace(/[-_]+/g, ' ').trim();
        trimmed = `${a} ${t}`;
      } else {
        const au = trimmed.match(/audius\.co\/([^\/]+)\/([^\/?#]+)/i);
        if (au) {
          const a = au[1].replace(/[-_]+/g, ' ').trim();
          const t = au[2].replace(/[-_]+/g, ' ').trim();
          trimmed = `${a} ${t}`;
        }
      }
    }
  }

  const cacheKey = trimmed.toLowerCase();
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey);
  }

  // ── Tier 1: High-Speed Server Intent Cache & Database (< 10ms on repeat) ──
  try {
    const srvRes = await fetch(`/api/search-music?q=${encodeURIComponent(trimmed)}`);
    if (srvRes.ok) {
      const srvData = await srvRes.json();
      if (Array.isArray(srvData.tracks) && srvData.tracks.length > 0) {
        searchCache.set(cacheKey, srvData.tracks);
        return srvData.tracks;
      }
    }
  } catch {}

  try {
    // Run lyric search whenever query has 2+ words (handles lyric searches that don't match the title)
    const isLyricQuery = trimmed.split(/\s+/).filter(Boolean).length >= 2;

    let uploadedMatches = [];
    try {
      const res = await fetch('/api/artist/tracks');
      if (res.ok) {
        const data = await res.json();
        if (data.tracks) {
          const qLower = trimmed.toLowerCase();
          uploadedMatches = data.tracks.filter(
            (t) => t.title.toLowerCase().includes(qLower) || t.artist.toLowerCase().includes(qLower)
          );
        }
      }
    } catch {}

    let verifiedArtistMatches = [];
    if (trimmed.toLowerCase() === 'marino') {
      try {
        const mRes = await fetch('https://itunes.apple.com/lookup?id=1458831421&entity=song&limit=50');
        if (mRes.ok) {
          const mData = await mRes.json();
          if (mData.results) {
            verifiedArtistMatches = mData.results
              .filter((r) => r.trackName && Number(r.artistId) === 1458831421)
              .map((item) => {
                const durSec = Math.round((item.trackTimeMillis || 105000) / 1000);
                return {
                  id: `itunes-${item.trackId}`,
                  title: item.trackName,
                  artist: 'Marino',
                  artistId: 1458831421,
                  album: item.collectionName || 'Single',
                  albumId: item.collectionId ? String(item.collectionId) : null,
                  duration: durSec,
                  formattedDuration: formatSeconds(durSec),
                  cover: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : null,
                  rank: 880000,
                  isFullLength: true,
                  source: 'youtube',
                };
              });
          }
        }
      } catch {}
    }

    const [ytResults, dzResults, itResults, scResults, audiusResults, amResults, lyricResults] = await Promise.all([
      fetch(`/api/yt-search?q=${encodeURIComponent(trimmed)}&limit=25`)
        .then((r) => (r.ok ? r.json() : { tracks: [] }))
        .then((d) => d.tracks || [])
        .catch(() => []),
      searchDeezerTracks(trimmed, 30).catch(() => []),
      searchITunes(trimmed, 30).catch(() => []),
      searchSoundCloudTracks(trimmed).catch(() => []),
      searchAudiusTracks(trimmed).catch(() => []),
      searchAudiomackTracks(trimmed).catch(() => []),
      isLyricQuery
        ? searchByLyrics(trimmed).catch(() => [])
        : Promise.resolve([]),
    ]);

    const map = new Map();
    // Prioritize verified sources and lyric matches, while letting slowed, sped up, and remixes flow naturally
    for (const item of [...lyricResults, ...ytResults, ...verifiedArtistMatches, ...uploadedMatches, ...dzResults, ...itResults, ...scResults, ...audiusResults, ...amResults]) {
      if (!item.title || !item.artist) continue;

      // Disambiguation: Exclude Latin religious music that belongs to the other Marino
      if (trimmed.toLowerCase() === 'marino') {
        if (item.artist && item.artist.toLowerCase() === 'marino') {
          if (item.artistId && Number(item.artistId) !== 1458831421) continue;
        }
        if (/(?:tribulacion|tribulación|dios|senor|señor|lista|evangelio|espiritu|santo|gloria|aleluya|himnos|oracion|oración|pueblo|tocado|amado|fe)/i.test(`${item.title} ${item.album || ''}`)) {
          continue;
        }
      }

      const key = `${item.title.trim().toLowerCase()}:::${item.artist.trim().toLowerCase()}`;
      if (!map.has(key)) {
        map.set(key, { ...item });
      } else {
        const existing = map.get(key);
        // Enrich existing item: keep verified videoId from YouTube, but upgrade artwork & album metadata from studio catalog
        if (!existing.videoId && item.videoId) existing.videoId = item.videoId;
        if (!existing.scUrl && item.scUrl) existing.scUrl = item.scUrl;
        if (!existing.source && item.source) existing.source = item.source;
        if (!existing.rank && item.rank) existing.rank = item.rank;
        if (!existing.isExplicit && item.isExplicit) existing.isExplicit = true;
        if (!existing.lyricSnippet && item.lyricSnippet) existing.lyricSnippet = item.lyricSnippet;
        if (item.album && item.album !== 'Single' && (!existing.album || existing.album === 'Single')) existing.album = item.album;
        if ((!existing.cover || existing.cover.includes('unsplash') || existing.cover.includes('ytimg')) && item.cover && !item.cover.includes('ytimg')) {
          existing.cover = item.cover;
        }
        map.set(key, existing);
      }
    }

    const merged = Array.from(map.values());

    // Sort: Studio Master at #1, with natural versions (remixes, slowed+reverb, acoustic) flowing naturally below
    merged.sort((a, b) => {
      const scoreA = scoreSearchResult(a, trimmed);
      const scoreB = scoreSearchResult(b, trimmed);
      return scoreB - scoreA;
    });

    searchCache.set(cacheKey, merged);
    return merged;
  } catch (err) {
    console.warn('[SearchService] Live search failed:', err);
    return [];
  }
}

/**
 * Resolve high-resolution official avatar for any artist from iTunes/Apple Music catalog
 */
export async function resolveArtistAvatar(artistName) {
  const clean = (artistName || '').trim();
  if (!clean) return null;
  const key = clean.toLowerCase();
  if (artistAvatarCache.has(key)) return artistAvatarCache.get(key);

  // 1. Instant check in KNOWN_ARTISTS registry
  if (KNOWN_ARTISTS && KNOWN_ARTISTS[key]?.photo) {
    artistAvatarCache.set(key, KNOWN_ARTISTS[key].photo);
    return KNOWN_ARTISTS[key].photo;
  }

  // 2. Query Deezer artist portrait (official 1000x1000)
  try {
    const dz = await fetchDeezer(`/search/artist?q=${encodeURIComponent(clean)}&limit=1`);
    const art = dz?.data?.[0];
    const pic = art?.picture_xl || art?.picture_big || art?.picture_medium;
    if (pic && !pic.includes('artist//')) {
      artistAvatarCache.set(key, pic);
      return pic;
    }
  } catch {}

  // 3. Fallback to iTunes track artwork (600x600 high res)
  try {
    const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=song&limit=1`);
    if (res.ok) {
      const data = await res.json();
      const first = data.results?.[0];
      if (first && first.artworkUrl100) {
        const highRes = first.artworkUrl100.replace('100x100bb', '600x600bb');
        artistAvatarCache.set(key, highRes);
        return highRes;
      }
    }
  } catch {}
  return null;
}

/**
 * Search for distinct artists (disambiguates artists with the same name like "Marino")
 */
export async function searchLiveArtists(query) {
  const trimmed = (query || '').trim();
  if (!trimmed) return [];

  const cacheKey = trimmed.toLowerCase();
  if (artistSearchCache.has(cacheKey)) {
    return artistSearchCache.get(cacheKey);
  }

  // Instant disambiguation for prominent artists (prevents Marino from mixing with Latin Marino)
  if (cacheKey === 'marino') {
    const marinoEntry = [
      {
        id: '1458831421',
        name: 'Marino',
        genre: 'Alternative / Hip-Hop',
        avatar: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1e/94/80/1e9480c7-11a7-39f5-890a-08b0ccd54858/663918377222.jpg/600x600bb.jpg',
      },
    ];
    artistSearchCache.set(cacheKey, marinoEntry);
    artistAvatarCache.set('marino', marinoEntry[0].avatar);
    return marinoEntry;
  }

  try {
    let artists = [];

    // 1. Search Deezer for distinct artists
    try {
      const dzData = await fetchDeezer(`/search/artist?q=${encodeURIComponent(trimmed)}&limit=25`);
      if (dzData && dzData.data && Array.isArray(dzData.data) && dzData.data.length > 0) {
        artists = dzData.data.map((item) => {
          const listeners = item.nb_fan ? `${Math.round(item.nb_fan * 3.8).toLocaleString()} listeners` : 'Artist';
          const rawPic = item.picture_xl || item.picture_big || item.picture_medium || item.picture || null;
          const pic = rawPic && !rawPic.includes('artist//') ? rawPic : null;
          return {
            id: item.id,
            name: item.name,
            genre: listeners,
            avatar: pic,
            nb_fan: item.nb_fan || 0,
          };
        });

        // Sort artists by exact/prefix match + global fan count (Spotify parity)
        artists.sort((a, b) => {
          const qLower = trimmed.toLowerCase();
          const aName = (a.name || '').toLowerCase();
          const bName = (b.name || '').toLowerCase();

          let scoreA = Math.log10((a.nb_fan || 0) + 1) * 10000;
          let scoreB = Math.log10((b.nb_fan || 0) + 1) * 10000;

          if (aName === qLower) scoreA += 50000;
          else if (aName.startsWith(qLower)) scoreA += 25000;
          else if (aName.includes(qLower)) scoreA += 10000;

          if (bName === qLower) scoreB += 50000;
          else if (bName.startsWith(qLower)) scoreB += 25000;
          else if (bName.includes(qLower)) scoreB += 10000;

          return scoreB - scoreA;
        });
      }
    } catch {
      // Deezer error fallback
    }

    // 2. Fallback to iTunes if Deezer returned nothing
    if (artists.length === 0) {
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&entity=musicArtist&limit=6`
      );
      if (res.ok) {
        const data = await res.json();
        if (data.results && Array.isArray(data.results)) {
          artists = data.results.map((item) => ({
            id: item.artistId,
            name: item.artistName,
            genre: item.primaryGenreName || 'Artist',
            avatar: null,
          }));
        }
      }
    }

    // 3. For any artist missing an avatar, resolve high-res artwork dynamically
    await Promise.all(
      artists.slice(0, 6).map(async (art) => {
        if (!art.avatar || art.avatar.includes('artist//')) {
          const resolved = await resolveArtistAvatar(art.name);
          if (resolved) {
            art.avatar = resolved;
          }
        }
        if (art.avatar && !art.avatar.includes('artist//')) {
          artistAvatarCache.set(art.name.toLowerCase(), art.avatar);
        }
      })
    );

    artistSearchCache.set(cacheKey, artists);
    return artists;
  } catch (err) {
    console.warn('[SearchService] Artist search failed:', err);
    return [];
  }
}

/**
 * Fetch Real Top Chart Artists from Deezer Charts (1000x1000 official portraits)
 */
export async function fetchTopChartArtists() {
  if (chartArtistsCache) return chartArtistsCache;

  try {
    const data = await fetchDeezer('/chart/0/artists');
    if (!data || !data.data || !Array.isArray(data.data)) return [];

    const list = data.data.slice(0, 10).map((a) => ({
      id: a.id,
      name: a.name,
      avatar: a.picture_xl || a.picture_big,
      genre: 'Top Artist',
    }));

    chartArtistsCache = list;
    return list;
  } catch (err) {
    console.warn('[SearchService] Top chart artists failed:', err);
    return [];
  }
}

/**
 * Fetch Real Top Chart Tracks (Deezer Global Charts)
 */
export async function fetchTopChartTracks() {
  if (chartTracksCache) return chartTracksCache;

  try {
    const data = await fetchDeezer('/chart/0/tracks');
    if (!data || !data.data || !Array.isArray(data.data)) return [];

    const list = data.data.slice(0, 15).map((t) => ({
      id: `chart-${t.id}`,
      title: t.title_short || t.title,
      artist: t.artist?.name || 'Unknown Artist',
      artistId: t.artist?.id || null,
      album: t.album?.title || 'Single',
      albumId: t.album?.id ? `dz-${t.album.id}` : null,
      cover: t.album?.cover_xl || t.album?.cover_big,
      duration: t.duration,
      formattedDuration: formatSeconds(t.duration),
      isFullLength: true,
      source: 'youtube',
    }));

    chartTracksCache = list;
    return list;
  } catch (err) {
    console.warn('[SearchService] Top chart tracks failed:', err);
    return [];
  }
}

/**
 * Fetch 50-track authentic mix playlist for any genre, mood, or artist
 */
const mixTracksCache = new Map();

export async function fetchMixTracks(topic, limit = 50) {
  const key = (topic || 'pop').toLowerCase().trim();
  if (mixTracksCache.has(key)) {
    return mixTracksCache.get(key);
  }

  try {
    const [itunesHits, deezerHits] = await Promise.all([
      searchITunes(topic, 50).catch(() => []),
      searchDeezerTracks(topic, 50).catch(() => []),
    ]);

    const seen = new Set();
    const tracks = [];

    for (const t of [...itunesHits, ...deezerHits]) {
      if (!t.title || !t.artist) continue;
      const dedupeKey = `${t.title.trim().toLowerCase()}:::${t.artist.trim().toLowerCase()}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        tracks.push(t);
        if (tracks.length >= limit) break;
      }
    }

    // If still under target, supplement with chart tracks
    if (tracks.length < 25) {
      const topHits = await fetchTopChartTracks();
      for (const t of topHits) {
        const dedupeKey = `${t.title.trim().toLowerCase()}:::${t.artist.trim().toLowerCase()}`;
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          tracks.push(t);
          if (tracks.length >= limit) break;
        }
      }
    }

    mixTracksCache.set(key, tracks);
    return tracks;
  } catch (err) {
    console.warn('[searchService] fetchMixTracks error:', err);
    return [];
  }
}

/**
 * Persistent Recent Searches API
 */
export function getRecentSearches() {
  try {
    return JSON.parse(localStorage.getItem('vynity_recent_searches') || '[]');
  } catch {
    return [];
  }
}

export function addRecentSearch(item) {
  try {
    if (!item) return;
    const cleanId = item.id || item.query || item.name || item.title;
    const cleanTitle = item.title || item.name || item.query;
    const list = getRecentSearches().filter(
      (x) =>
        x.id !== cleanId &&
        (x.title || x.name || x.query) !== cleanTitle
    );
    const updated = [{ ...item, id: cleanId, title: cleanTitle }, ...list].slice(0, 15);
    localStorage.setItem('vynity_recent_searches', JSON.stringify(updated));
    window.dispatchEvent(new Event('vynity_recent_searches_change'));
  } catch {}
}

export function removeRecentSearch(itemId) {
  try {
    const list = getRecentSearches().filter((x) => x.id !== itemId && x.query !== itemId && x.title !== itemId);
    localStorage.setItem('vynity_recent_searches', JSON.stringify(list));
    window.dispatchEvent(new Event('vynity_recent_searches_change'));
  } catch {}
}

export function clearRecentSearches() {
  try {
    localStorage.removeItem('vynity_recent_searches');
    window.dispatchEvent(new Event('vynity_recent_searches_change'));
  } catch {}
}
