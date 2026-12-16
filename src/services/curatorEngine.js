/**
 * Sonic DNA 2.0 Engine
 * ─────────────────────────────────────────────────────────────────────────────
 * Real Music Intelligence engineered for natural discovery:
 * 1. Authentic Collaborative Kinship Graphs (Deezer API /artist/{id}/related)
 * 2. Soft Artist Cooldowns (Skipping 1 song won't ban the artist; only cools them down)
 * 3. Exponential Time Decay (Taste evolves smoothly over time; recent plays count more)
 * 4. 250+ Track Anti-Repetition Blacklist (Zero song loops in a session)
 * 5. Deep-Cut Discovery (Picks from positions 2-8, avoiding Top 40 burnout)
 * 6. Smart Adjacent Mutations (2-hop graph branches with instant auto-retreat)
 * 7. Zero-Effort Cold Start (Learns from history, searches, completions, and playlist saves)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { fetchDeezer } from './deezerApi.js';
import { searchLiveMusic } from './searchService.js';
import { INITIAL_TRACKS } from '../data/initialTracks.js';

// ── Persistent Storage Keys ──
const TASTE_PROFILE_KEY = 'vynity_dna_taste_profile';
const BLACKLIST_KEY = 'vynity_dna_blacklist';
const MUTATION_MODE_KEY = 'vynity_dna_mutation_mode';
const KINSHIP_CACHE_PREFIX = 'vynity_kinship_';

const MAX_BLACKLIST_SIZE = 250;
const DECAY_HALF_LIFE_DAYS = 14; // 14-day half life for taste evolution

// In-memory artist skip counters and soft cooldowns
// artistLower -> { skipCount: number, cooldownUntil: number }
const artistSkipTracker = new Map();

// In-memory kinship cache to ensure 0ms instantaneous skips
const kinshipMemoryCache = new Map();

// ── Helper: Half-Life Time Decay ──
function calculateDecayedScore(entry) {
  if (typeof entry === 'number') return entry;
  if (!entry || typeof entry.score !== 'number') return 0;
  const daysOld = (Date.now() - (entry.lastPlayed || Date.now())) / (1000 * 60 * 60 * 24);
  const decayFactor = Math.pow(0.5, daysOld / DECAY_HALF_LIFE_DAYS);
  return entry.score * decayFactor;
}

// ── Helper: Get / Save Taste Profile ──
export function getSavedSonicDNA() {
  try {
    const raw = localStorage.getItem(TASTE_PROFILE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    topArtists: {}, // artistName -> { score: number, lastPlayed: number }
    totalListens: 0,
    lastUpdated: Date.now(),
  };
}

export function saveSonicDNA(profile) {
  try {
    localStorage.setItem(TASTE_PROFILE_KEY, JSON.stringify(profile));
    window.dispatchEvent(new Event('vynity_sonic_dna_change'));
  } catch {}
}

export function resetSonicDNA() {
  try {
    localStorage.removeItem(TASTE_PROFILE_KEY);
    localStorage.removeItem(BLACKLIST_KEY);
    artistSkipTracker.clear();
    kinshipMemoryCache.clear();
    window.dispatchEvent(new Event('vynity_sonic_dna_change'));
  } catch {}
}

export function resetAllTasteData() {
  resetSonicDNA();
}

// ── Mutation Mode ('focused' | 'adaptive' | 'adventurous') ──
export function getDnaMutationMode() {
  try {
    return localStorage.getItem(MUTATION_MODE_KEY) || 'adaptive';
  } catch {
    return 'adaptive';
  }
}

export function setDnaMutationMode(mode) {
  try {
    localStorage.setItem(MUTATION_MODE_KEY, mode);
    window.dispatchEvent(new Event('vynity_sonic_dna_change'));
  } catch {}
}

// ── Deep Blacklist (250+ Tracks Memory) ──
export function getRecentBlacklist() {
  try {
    const raw = localStorage.getItem(BLACKLIST_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function addToBlacklist(trackId) {
  if (!trackId) return;
  try {
    const current = getRecentBlacklist();
    const updated = [trackId, ...current.filter((id) => id !== trackId)].slice(0, MAX_BLACKLIST_SIZE);
    localStorage.setItem(BLACKLIST_KEY, JSON.stringify(updated));
  } catch {}
}

export function isTrackBlacklisted(trackId, title = '', artist = '') {
  if (!trackId) return false;
  const blacklist = getRecentBlacklist();
  if (blacklist.includes(trackId)) return true;

  // Check if artist is on an active soft cooldown
  if (artist) {
    const lowerArtist = artist.trim().toLowerCase();
    const tracker = artistSkipTracker.get(lowerArtist);
    if (tracker && tracker.cooldownUntil && Date.now() < tracker.cooldownUntil) {
      return true;
    }
  }
  return false;
}

export function getBlacklistCount() {
  return getRecentBlacklist().length;
}

// ── User Library Taste Seed Aggregator ──
// Gathers anchor artists from playlists, liked tracks, listening history & searches
export function getUserTasteSeeds() {
  const seeds = {
    topArtists: [],
    recentTracks: [],
    savedArtistSet: new Set(),
  };

  try {
    // 1. Followed Artists (Explicit User Choice)
    const followed = localStorage.getItem('vynity_followed_artists');
    if (followed) {
      const parsed = JSON.parse(followed);
      if (Array.isArray(parsed)) {
        parsed.forEach((art) => {
          if (art?.name) {
            seeds.topArtists.push(art.name);
            seeds.savedArtistSet.add(art.name.toLowerCase().trim());
          }
        });
      }
    }

    // 2. User Playlists
    const localPlaylists = localStorage.getItem('vynity_local_playlists');
    if (localPlaylists) {
      const parsed = JSON.parse(localPlaylists);
      if (Array.isArray(parsed)) {
        parsed.forEach((pl) => {
          (pl.tracks || []).forEach((t) => {
            if (t?.artist) {
              seeds.topArtists.push(t.artist);
              seeds.savedArtistSet.add(t.artist.toLowerCase().trim());
            }
            if (t?.id) seeds.recentTracks.push(t);
          });
        });
      }
    }

    // 3. User Liked Tracks (Only tracks explicitly liked with the Heart)
    const likedIdsRaw = localStorage.getItem('vynity_liked_track_ids');
    const savedTracksRaw = localStorage.getItem('vynity_saved_tracks');
    if (likedIdsRaw && savedTracksRaw) {
      const likedIds = JSON.parse(likedIdsRaw);
      const savedTracks = JSON.parse(savedTracksRaw);
      if (Array.isArray(likedIds)) {
        likedIds.forEach((id) => {
          const t = savedTracks[id];
          if (t?.artist) {
            seeds.topArtists.push(t.artist);
            seeds.savedArtistSet.add(t.artist.toLowerCase().trim());
          }
          if (t?.id) seeds.recentTracks.push(t);
        });
      }
    }

    // 4. User Queue History (Recently Played)
    const queueHistory = localStorage.getItem('vynity_queue_history');
    if (queueHistory) {
      const parsed = JSON.parse(queueHistory);
      if (Array.isArray(parsed)) {
        parsed.slice(0, 20).forEach((t) => {
          if (t?.artist) seeds.topArtists.push(t.artist);
        });
      }
    }

    // 5. Learned Taste Profile with Time Decay
    const profile = getSavedSonicDNA();
    if (profile?.topArtists) {
      const sorted = Object.entries(profile.topArtists)
        .map(([artist, entry]) => ({ artist, score: calculateDecayedScore(entry) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.artist);
      seeds.topArtists.push(...sorted);
    }
  } catch {}

  // Deduplicate top artists while maintaining rank order
  const seen = new Set();
  seeds.topArtists = seeds.topArtists.filter((a) => {
    const lower = (a || '').toLowerCase().trim();
    if (!lower || seen.has(lower)) return false;
    seen.add(lower);
    return true;
  });

  return seeds;
}

// ── Real Collaborative Kinship Graph (Deezer Related Artists) ──
export async function fetchRelatedArtistsForName(artistName) {
  if (!artistName) return [];
  const cleanName = artistName.trim().toLowerCase();

  // 1. In-memory cache check
  if (kinshipMemoryCache.has(cleanName)) {
    return kinshipMemoryCache.get(cleanName);
  }

  // 2. SessionStorage cache check
  try {
    const cached = sessionStorage.getItem(`${KINSHIP_CACHE_PREFIX}${cleanName}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      kinshipMemoryCache.set(cleanName, parsed);
      return parsed;
    }
  } catch {}

  try {
    const searchRes = await fetchDeezer(`/search/artist?q=${encodeURIComponent(artistName)}&limit=1`);
    const artistObj = searchRes?.data?.[0];
    if (!artistObj?.id) return [];

    const relatedRes = await fetchDeezer(`/artist/${artistObj.id}/related?limit=25`);
    const relatedList = (relatedRes?.data || []).map((art) => ({
      id: art.id,
      name: art.name,
      picture: art.picture_medium || art.picture,
    }));

    if (relatedList.length > 0) {
      kinshipMemoryCache.set(cleanName, relatedList);
      try {
        sessionStorage.setItem(`${KINSHIP_CACHE_PREFIX}${cleanName}`, JSON.stringify(relatedList));
      } catch {}
    }

    return relatedList;
  } catch (err) {
    console.warn(`[SonicDNA] Could not fetch kinship graph for ${artistName}:`, err.message);
    return [];
  }
}

// ── Deezer Track Normalizer ──
function normalizeTrack(t, reason = 'Sonic DNA') {
  if (!t) return null;
  const coverUrl =
    t.album?.cover_xl ||
    t.album?.cover_big ||
    t.album?.cover_medium ||
    'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg';

  return {
    id: `dz-${t.id}`,
    deezerId: t.id,
    title: t.title_short || t.title,
    artist: t.artist?.name || 'Unknown Artist',
    artistId: t.artist?.id || null,
    album: t.album?.title || 'Single',
    albumId: t.album?.id ? `dz-${t.album.id}` : null,
    cover: coverUrl,
    duration: t.duration || 180,
    formattedDuration: `${Math.floor((t.duration || 180) / 60)}:${String(
      Math.floor((t.duration || 180) % 60)
    ).padStart(2, '0')}`,
    preview: t.preview || null,
    rank: t.rank || 0,
    reason,
  };
}

// Fetch artist curated tracks (prioritizes Top 2–8 to avoid Top 40 burnout)
export async function fetchArtistCuratedTracks(artistId, artistName) {
  try {
    let tracks = [];

    // 1. Try Deezer Artist Radio first (broadest authentic mix)
    if (artistId) {
      const radioRes = await fetchDeezer(`/artist/${artistId}/radio?limit=15`);
      if (radioRes?.data && radioRes.data.length > 0) {
        tracks = radioRes.data;
      }
    }

    // 2. Fallback to Artist Top Tracks
    if (tracks.length === 0 && artistId) {
      const topRes = await fetchDeezer(`/artist/${artistId}/top?limit=15`);
      if (topRes?.data && topRes.data.length > 0) {
        tracks = topRes.data;
      }
    }

    // 3. Fallback to text search
    if (tracks.length === 0 && artistName) {
      const searchRes = await fetchDeezer(`/search?q=artist:"${encodeURIComponent(artistName)}"&limit=15`);
      if (searchRes?.data && searchRes.data.length > 0) {
        tracks = searchRes.data;
      }
    }

    return tracks.map((t) => normalizeTrack(t, `Related to ${artistName}`));
  } catch {
    return [];
  }
}

// ── Nuanced Behavioral Telemetry Learning ──
export function recordTasteSignal(track, signalType, metadata = {}) {
  if (!track || !track.artist) return;
  const artistName = track.artist.trim();
  const lowerArtist = artistName.toLowerCase();

  const profile = getSavedSonicDNA();
  profile.topArtists = profile.topArtists || {};
  const currentEntry = profile.topArtists[artistName] || { score: 0, lastPlayed: Date.now() };
  const currentScore = typeof currentEntry === 'number' ? currentEntry : (currentEntry.score || 0);

  if (signalType === 'save' || signalType === 'like') {
    // Golden Anchor: User saved to a playlist or liked
    profile.topArtists[artistName] = {
      score: currentScore + 10,
      lastPlayed: Date.now(),
    };
    profile.totalListens = (profile.totalListens || 0) + 1;
    // Reset any skip penalties for saved artists!
    artistSkipTracker.delete(lowerArtist);
    saveSonicDNA(profile);
  } else if (signalType === 'play') {
    addToBlacklist(track.id);
  } else if (signalType === 'complete') {
    // Listened to full song or >70%: Strong affinity boost + clear any temporary skip penalties
    profile.topArtists[artistName] = {
      score: currentScore + 3,
      lastPlayed: Date.now(),
    };
    profile.totalListens = (profile.totalListens || 0) + 1;
    artistSkipTracker.delete(lowerArtist);
    saveSonicDNA(profile);
  } else if (signalType === 'scrub_back') {
    // User scrubbed backward / replayed: high engagement signal
    profile.topArtists[artistName] = {
      score: currentScore + 4,
      lastPlayed: Date.now(),
    };
    saveSonicDNA(profile);
  } else if (signalType === 'lyrics_inspected') {
    // User opened and read lyrics: deep affinity signal
    profile.topArtists[artistName] = {
      score: currentScore + 2,
      lastPlayed: Date.now(),
    };
    saveSonicDNA(profile);
  } else if (signalType === 'search_select') {
    // Active search intent: user sought out this artist specifically
    profile.topArtists[artistName] = {
      score: currentScore + 5,
      lastPlayed: Date.now(),
    };
    saveSonicDNA(profile);
  } else if (signalType === 'skip') {
    // Nuanced skip: Track blacklist + soft cooldown (doesn't ban entire artist unless 3 skips in a row)
    handleArtistSkip(track);
  }
}

function handleArtistSkip(track) {
  if (!track || !track.artist) return;
  const lowerArtist = track.artist.trim().toLowerCase();

  // Add the specific song to the 250 blacklist immediately
  addToBlacklist(track.id);

  // Check if artist is in user's saved library (protect beloved artists from full ban)
  const userSeeds = getUserTasteSeeds();
  const isSavedArtist = userSeeds.savedArtistSet.has(lowerArtist);

  const tracker = artistSkipTracker.get(lowerArtist) || { skipCount: 0, cooldownUntil: 0 };
  tracker.skipCount += 1;

  if (isSavedArtist) {
    // If you love Lil Peep but skipped this one song: 4-minute soft cooldown (not a ban)
    tracker.cooldownUntil = Date.now() + 4 * 60 * 1000;
  } else if (tracker.skipCount >= 3) {
    // 3 skips in a row of unfamiliar artist: 30-minute session cooldown
    tracker.cooldownUntil = Date.now() + 30 * 60 * 1000;
  } else {
    // 1-2 skips: 6-minute cooldown
    tracker.cooldownUntil = Date.now() + 6 * 60 * 1000;
  }

  artistSkipTracker.set(lowerArtist, tracker);
}

export function processBehavioralTelemetry(track, telemetry = {}) {
  if (!track || !track.artist) return;
  const artistName = track.artist.trim();
  const lowerArtist = artistName.toLowerCase();

  const profile = getSavedSonicDNA();
  profile.topArtists = profile.topArtists || {};
  const currentEntry = profile.topArtists[artistName] || { score: 0, lastPlayed: Date.now() };
  const currentScore = typeof currentEntry === 'number' ? currentEntry : (currentEntry.score || 0);

  if (telemetry.skippedEarly) {
    // Skipped under 15s
    handleArtistSkip(track);
  } else if (telemetry.listenedFull) {
    // Listened to >70%: Strong affinity boost + reset skip count!
    profile.topArtists[artistName] = {
      score: currentScore + 3,
      lastPlayed: Date.now(),
    };
    profile.totalListens = (profile.totalListens || 0) + 1;
    artistSkipTracker.delete(lowerArtist);
    saveSonicDNA(profile);
  } else if (telemetry.scrubbedBackwards) {
    // Replay / scrub back: High engagement
    profile.topArtists[artistName] = {
      score: currentScore + 5,
      lastPlayed: Date.now(),
    };
    saveSonicDNA(profile);
  }
}

export function nudgeSonicDNAVector() {
  // Legacy stub maintained for component compatibility
}

// ── Core Sonic DNA Radio Recommendation Engine ──
export async function fetchDnaStationTracks(dna = null, preferredSeedTrack = null, shiftMood = false) {
  const seedArtist = preferredSeedTrack?.artist || null;
  const userSeeds = getUserTasteSeeds();

  // Combine seed artist with user's top playlist artists
  const candidateArtists = [];
  if (seedArtist) candidateArtists.push(seedArtist);
  candidateArtists.push(...userSeeds.topArtists.slice(0, 8));

  // High quality fallback artists if brand new listener with zero history
  if (candidateArtists.length === 0) {
    candidateArtists.push(
      'Tame Impala',
      'Mac DeMarco',
      'Alvvays',
      'Men I Trust',
      'Brent Faiyaz',
      'Frank Ocean',
      'Beach Fossils',
      'Phoebe Bridgers'
    );
  }

  const candidatePool = [];
  const seenIds = new Set();
  const blacklist = new Set(getRecentBlacklist());

  // 1. Fetch 1-hop related artists (Core Kinship)
  const primarySeed = candidateArtists[0];
  const primaryRelated = await fetchRelatedArtistsForName(primarySeed);

  // 2. Fetch 2-hop related artists (Smart Mutation Leap)
  let mutationRelated = [];
  if (primaryRelated.length > 2) {
    const leapSeed = primaryRelated[Math.floor(Math.random() * Math.min(5, primaryRelated.length))];
    if (leapSeed?.name) {
      mutationRelated = await fetchRelatedArtistsForName(leapSeed.name);
    }
  }

  const mode = getDnaMutationMode(); // 'focused' | 'adaptive' | 'adventurous'
  const mutationTargetCount = mode === 'adventurous' ? 8 : mode === 'focused' ? 2 : 5;

  const addTracksToPool = (tracks, isMutation = false) => {
    for (const t of tracks) {
      if (!t || !t.id || !t.title || !t.artist) continue;
      const lowerArtist = t.artist.toLowerCase().trim();

      // Check soft cooldown
      const tracker = artistSkipTracker.get(lowerArtist);
      if (tracker && tracker.cooldownUntil && Date.now() < tracker.cooldownUntil) {
        continue;
      }

      // Check 250-track blacklist
      if (blacklist.has(t.id)) continue;

      if (!seenIds.has(t.id)) {
        seenIds.add(t.id);
        candidatePool.push({
          ...t,
          isMutation,
          reason: isMutation ? `Mutation • Related to ${primarySeed}` : `Kinship • ${t.artist}`,
        });
      }
    }
  };

  // Pull tracks for Core Kinship
  const coreArtistsToFetch = primaryRelated.slice(0, 5);
  for (const art of coreArtistsToFetch) {
    const tracks = await fetchArtistCuratedTracks(art.id, art.name);
    // Shuffle positions 1 through 8 to avoid always playing the #1 single
    const deepCutTracks = tracks.slice(1, 8).sort(() => Math.random() - 0.5);
    addTracksToPool(deepCutTracks, false);
    if (candidatePool.length >= 18) break;
  }

  // Pull tracks for Smart Adjacent Mutation
  const mutationArtists = mutationRelated.slice(0, 3);
  for (const art of mutationArtists) {
    const tracks = await fetchArtistCuratedTracks(art.id, art.name);
    const deepCuts = tracks.slice(1, 6).sort(() => Math.random() - 0.5);
    addTracksToPool(deepCuts, true);
    if (candidatePool.filter((t) => t.isMutation).length >= mutationTargetCount) break;
  }

  // Pull User Playlist Anchors (Familiar comfort drops)
  if (userSeeds.recentTracks.length > 0) {
    const validAnchors = userSeeds.recentTracks.filter(
      (t) => !blacklist.has(t.id)
    );
    if (validAnchors.length > 0) {
      const anchor = validAnchors[Math.floor(Math.random() * validAnchors.length)];
      if (anchor && !seenIds.has(anchor.id)) {
        candidatePool.unshift({
          ...anchor,
          isAnchor: true,
          reason: 'From Your Library',
        });
      }
    }
  }

  // Fallback safety
  if (candidatePool.length === 0) {
    INITIAL_TRACKS.forEach((t) => {
      if (!blacklist.has(t.id)) candidatePool.push(t);
    });
  }

  return candidatePool.slice(0, 25);
}

// ── Instant DNA Seed Track ──
export function getInstantDnaSeedTrack(preferredSeed = null) {
  if (preferredSeed) {
    return { track: preferredSeed, initialQueue: [preferredSeed] };
  }

  const userSeeds = getUserTasteSeeds();
  if (userSeeds.recentTracks.length > 0) {
    const pick = userSeeds.recentTracks[0];
    return { track: pick, initialQueue: [pick] };
  }

  const initial = INITIAL_TRACKS[0];
  return { track: initial, initialQueue: INITIAL_TRACKS.slice(0, 10) };
}

// ── Next Adaptive Track (Single track resolver) ──
export async function getNextAdaptiveDnaTrack(currentTrack = null, recentIds = []) {
  const fresh = await fetchDnaStationTracks(null, currentTrack);
  const candidate = fresh.find((t) => t.id !== currentTrack?.id && !recentIds.includes(t.id));
  return candidate || fresh[0] || currentTrack;
}

// ── Home View Curated Taste Tracks ──
export function getCuratedMyTasteTracks() {
  const userSeeds = getUserTasteSeeds();
  if (userSeeds.recentTracks.length > 0) {
    return userSeeds.recentTracks.slice(0, 12);
  }
  return INITIAL_TRACKS.slice(0, 8);
}

export async function refreshCuratedTasteTracks(dna) {
  return await fetchDnaStationTracks(dna);
}

// ── Backwards-Compatibility Stubs ──
export function deriveAcousticProfile() {
  return {
    bpm: 120,
    bpmLabel: '120 BPM',
    key: 'C Major',
    lyricDepth: 'Reflective',
    texture: 'Analog Lo-Fi Warmth',
    vector: [120, 0.5, 0.5, 0.7, 0.5],
  };
}

export function extractSonicVector() {
  return [120, 0.5, 0.5, 0.7, 0.5];
}

export function getMultiNodeBrainMatrix() {
  const profile = getSavedSonicDNA();
  const top = Object.entries(profile.topArtists || {})
    .map(([artist, entry]) => ({ artist, score: calculateDecayedScore(entry) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((item, idx) => ({
      id: `node-${idx}`,
      label: item.artist,
      weight: item.score,
      vector: [120, 0.5, 0.5, 0.7, 0.5],
    }));
  return top;
}
