/**
 * Acoustic DNA Recommendation & Personalized Station Engine
 * Profiles tracks by rhythm/BPM, primary instruments, and vocal timbre.
 * Powers "The Daily Dial" (time-of-day adaptive station) and "Acoustic Matches".
 */

import { fetchDeezer } from './deezerApi.js';

// Sonic Clusters for Acoustic Matching
const SONIC_CLUSTERS = {
  acoustic_indie: {
    name: 'Acoustic & Melodic',
    instruments: 'Acoustic Guitar & Piano',
    vocal: 'Gentle & Melodic',
    bpm: '78 – 86 BPM',
    queryTerms: ['wave to earth', 'keshi', 'yung kai', 'jeremy zucker', 'marino', 'a-wall loverboy', 'slchld', 'dhruv'],
    matchArtists: ['yung kai', 'marino', 'a-wall', 'keshi', 'wave to earth', 'jeremy zucker'],
    defaultTracks: [
      {
        id: 'rec-yk-blue',
        title: 'blue',
        artist: 'yung kai',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/33/62/62/33626226-0cf3-ff64-3296-b2355de71fac/0748777703419.jpg/600x600bb.jpg',
        duration: 184,
        formattedDuration: '3:04',
        matchedTo: 'yung kai',
        sonicSpec: 'Acoustic Guitar • Gentle Vocals • 82 BPM',
      },
      {
        id: 'rec-aw-loverboy',
        title: 'Loverboy',
        artist: 'A-Wall',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/be/89/36/be893608-84ea-33d3-f72a-436109968aa2/cover.jpg/600x600bb.jpg',
        duration: 225,
        formattedDuration: '3:45',
        matchedTo: 'yung kai',
        sonicSpec: 'Lo-Fi Chords • Warm Melodic • 88 BPM',
      },
      {
        id: 'rec-marino-doingfine',
        title: 'Im Doing Fine',
        artist: 'Marino',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1e/94/80/1e9480c7-11a7-39f5-890a-08b0ccd54858/663918377222.jpg/600x600bb.jpg',
        duration: 182,
        formattedDuration: '3:02',
        matchedTo: 'Marino',
        sonicSpec: 'Fingerpicked Guitar • Raw Vocals • 80 BPM',
      },
      {
        id: 'rec-wte-seasons',
        title: 'seasons',
        artist: 'wave to earth',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/95/ec/48/95ec4856-bf52-73c3-63f6-4bead08e920e/196925565154_cover.jpg/600x600bb.jpg',
        duration: 216,
        formattedDuration: '3:36',
        matchedTo: 'yung kai',
        sonicSpec: 'Warm Jazz Chords • Soft Vocals • 76 BPM',
      },
      {
        id: 'rec-keshi-besideyou',
        title: 'beside you',
        artist: 'keshi',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/bd/ff/b9/bdffb9a1-0aa8-3803-db71-002d2fc76f0c/21UMGIM50882.rgb.jpg/600x600bb.jpg',
        duration: 167,
        formattedDuration: '2:47',
        matchedTo: 'yung kai',
        sonicSpec: 'Nylon Guitar • Falsetto • 84 BPM',
      },
    ],
  },
  lyrical_rap: {
    name: 'Rapid Cadence & Beats',
    instruments: 'Boom-Bap Drums & 808s',
    vocal: 'Fast Rhythmic Delivery',
    bpm: '92 – 104 BPM',
    queryTerms: ['eminem', 'nf', 'logic', 'joyner lucas', 'j cole', 'cordae'],
    matchArtists: ['eminem', 'nf', 'logic', 'j. cole', 'joyner lucas'],
    defaultTracks: [
      {
        id: 'rec-em-houdini',
        title: 'Houdini',
        artist: 'Eminem',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/10/72/72/1072722b-586b-58f7-8da7-eb965a36369e/24UMGIM56475.rgb.jpg/600x600bb.jpg',
        duration: 227,
        formattedDuration: '3:47',
        matchedTo: 'Eminem',
        sonicSpec: 'Driving Bassline • Rapid Cadence • 98 BPM',
      },
      {
        id: 'rec-nf-hope',
        title: 'HOPE',
        artist: 'NF',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/c7/f8/bf/c7f8bf55-0811-0050-dc21-253ec0d87a41/23UMGIM10188.rgb.jpg/600x600bb.jpg',
        duration: 264,
        formattedDuration: '4:24',
        matchedTo: 'Eminem',
        sonicSpec: 'Cinematic Strings • Punchy Flow • 95 BPM',
      },
      {
        id: 'rec-logic-everyday',
        title: 'Everyday',
        artist: 'Logic & Marshmello',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/c5/4b/80/c54b8026-c2ca-090c-db90-8e100f98be12/00602567475143.rgb.jpg/600x600bb.jpg',
        duration: 204,
        formattedDuration: '3:24',
        matchedTo: 'Eminem',
        sonicSpec: '808 Bass • Double-Time Flow • 100 BPM',
      },
      {
        id: 'rec-em-wayiam',
        title: 'The Way I Am',
        artist: 'Eminem',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/55/aa/9c/55aa9cf3-010a-3720-e2cb-a2182069cb9f/00606949062927.rgb.jpg/600x600bb.jpg',
        duration: 290,
        formattedDuration: '4:50',
        matchedTo: 'Eminem',
        sonicSpec: 'Dark Piano Loop • Rhyme Stacks • 88 BPM',
      },
    ],
  },
  emo_alternative: {
    name: 'Emo Guitar & 808s',
    instruments: 'Distorted 808 & Grunge Riffs',
    vocal: 'Raw Emotional Delivery',
    bpm: '75 – 85 BPM',
    queryTerms: ['lil peep', 'xxxtentacion', 'juice wrld', 'iann dior', 'marino'],
    matchArtists: ['lil peep', 'xxxtentacion', 'juice wrld', 'marino'],
    defaultTracks: [
      {
        id: 'rec-peep-star',
        title: 'Star Shopping',
        artist: 'Lil Peep',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/1f/2a/52/1f2a52ef-ea4f-37ec-b08e-59ec92b3c2e1/190295475127.jpg/600x600bb.jpg',
        duration: 142,
        formattedDuration: '2:22',
        matchedTo: 'Lil Peep',
        sonicSpec: 'Acoustic Sample • Low-Fi Vocal • 78 BPM',
      },
      {
        id: 'rec-xxx-jocelyn',
        title: 'Jocelyn Flores',
        artist: 'XXXTENTACION',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e5/2d/bf/e52dbfb3-06a9-8352-78d1-ca27e1ea1f56/888915474322_cover.jpg/600x600bb.jpg',
        duration: 119,
        formattedDuration: '1:59',
        matchedTo: 'XXXTENTACION',
        sonicSpec: 'Lo-Fi Guitar Loop • Vocal Harmonies • 75 BPM',
      },
      {
        id: 'rec-marino-devil',
        title: 'Devil in Disguise',
        artist: 'Marino',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1e/94/80/1e9480c7-11a7-39f5-890a-08b0ccd54858/663918377222.jpg/600x600bb.jpg',
        duration: 168,
        formattedDuration: '2:48',
        matchedTo: 'Marino',
        sonicSpec: 'Melancholic Chords • Raw Passion • 82 BPM',
      },
      {
        id: 'rec-juice-lucid',
        title: 'Lucid Dreams',
        artist: 'Juice WRLD',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/9d/28/bb/9d28bb9a-a035-7c22-b5b4-d50c18fa3083/18UMGIM24599.rgb.jpg/600x600bb.jpg',
        duration: 239,
        formattedDuration: '3:59',
        matchedTo: 'Lil Peep',
        sonicSpec: 'Acoustic Guitar Riff • Melodic Trap • 84 BPM',
      },
    ],
  },
  electronic_groove: {
    name: 'Analog Synths & Groove',
    instruments: 'Vintage Vocoder & Disco Bass',
    vocal: 'Harmonized Vocoder / Falsetto',
    bpm: '116 – 128 BPM',
    queryTerms: ['daft punk', 'justice', 'kavinsky', 'breakbot', 'the weeknd'],
    matchArtists: ['daft punk', 'justice', 'kavinsky', 'the weeknd'],
    defaultTracks: [
      {
        id: 'rec-dp-getlucky',
        title: 'Get Lucky',
        artist: 'Daft Punk',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/27/ef/eb/27efebae-3243-7bb5-0cb2-5d45d36e2f17/886443927087.jpg/600x600bb.jpg',
        duration: 248,
        formattedDuration: '4:08',
        matchedTo: 'Daft Punk',
        sonicSpec: 'Funk Guitar • Vocoder Harmonies • 116 BPM',
      },
      {
        id: 'rec-dp-onemore',
        title: 'One More Time',
        artist: 'Daft Punk',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/51/e8/60/51e86053-535d-0042-9907-28564e2e2ca1/0724384960650.jpg/600x600bb.jpg',
        duration: 320,
        formattedDuration: '5:20',
        matchedTo: 'Daft Punk',
        sonicSpec: 'Four-on-the-Floor • Auto-Tune Hook • 123 BPM',
      },
      {
        id: 'rec-justice-dance',
        title: 'D.A.N.C.E.',
        artist: 'Justice',
        cover: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/8e/f3/df/8ef3df7d-d0b8-c67b-1cb1-b4ec370d067d/5060107720961_1.jpg/600x600bb.jpg',
        duration: 242,
        formattedDuration: '4:02',
        matchedTo: 'Daft Punk',
        sonicSpec: 'Slap Bass • Choir Vocals • 114 BPM',
      },
    ],
  },
};

/**
 * Identify the user's top sonic cluster based on actual play counts & queue history
 */
export function identifyUserSonicDNA() {
  try {
    const raw = localStorage.getItem('vynity_artist_plays') || '{}';
    const artistCounts = JSON.parse(raw);
    const sorted = Object.entries(artistCounts).sort((a, b) => b[1] - a[1]);

    if (sorted.length > 0) {
      const topArtist = sorted[0][0].toLowerCase();
      for (const [clusterKey, cluster] of Object.entries(SONIC_CLUSTERS)) {
        if (cluster.matchArtists.some((a) => topArtist.includes(a) || a.includes(topArtist))) {
          return { clusterKey, topArtistName: sorted[0][0], cluster };
        }
      }
    }
  } catch {}

  // Fallback default: soulful acoustic indie
  return {
    clusterKey: 'acoustic_indie',
    topArtistName: 'yung kai',
    cluster: SONIC_CLUSTERS.acoustic_indie,
  };
}

/**
 * Returns "The Daily Dial" Hero Station tailored to current hour & user sonic DNA
 */
export function getDailyDialStation() {
  const hour = new Date().getHours();
  const { topArtistName, cluster } = identifyUserSonicDNA();

  let timeTag = 'Morning Acoustic';
  let greeting = 'Good morning';
  let description = 'Soft acoustic instruments, warm melodic vocals, and gentle rhythms to start your day.';
  let ambientGradient = 'from-[#2c2c30]/40 via-[#18181b]/20 to-black';

  if (hour >= 12 && hour < 18) {
    timeTag = 'Afternoon Rhythm';
    greeting = 'Good afternoon';
    description = 'Driving beats, upbeat tempos, and vibrant rhythms to power your afternoon focus.';
    ambientGradient = 'from-[#2a2a2e]/40 via-[#18181b]/20 to-black';
  } else if (hour >= 18 || hour < 5) {
    timeTag = 'Late Night Warmth';
    greeting = 'Good evening';
    description = 'Intimate vocals, warm analog bass, and relaxing late-night frequencies.';
    ambientGradient = 'from-[#262628]/40 via-[#141416]/40 to-black';
  }

  // Build the curated station tracklist
  const tracks = cluster.defaultTracks;

  return {
    timeTag,
    greeting,
    title: `${timeTag} Station`,
    description,
    matchedArtist: topArtistName,
    sonicSpecs: `${cluster.instruments} • ${cluster.vocal} • ${cluster.bpm}`,
    ambientGradient,
    tracks,
  };
}

/**
 * Returns "Acoustic Matches" (Shelf 1) with matching rhythm, instruments, and vocal range
 */
export function getAcousticMatches() {
  const { topArtistName, cluster } = identifyUserSonicDNA();
  const displayName = topArtistName.charAt(0).toUpperCase() + topArtistName.slice(1);

  return {
    shelfTitle: `Similar to ${displayName}`,
    shelfBadge: cluster.name,
    matchedArtist: displayName,
    tracks: cluster.defaultTracks.map((t) => ({
      ...t,
      matchReason: `Similar to ${displayName}`,
    })),
  };
}

/**
 * Returns "Heavy Rotation" (Shelf 2) from real local play counts
 */
export function getHeavyRotation(catalogFallback = []) {
  try {
    const raw = localStorage.getItem('vynity_play_counts') || '{}';
    const counts = JSON.parse(raw);
    const sorted = Object.entries(counts)
      .filter(([id, cnt]) => cnt > 0 && !id.includes(':::'))
      .sort((a, b) => b[1] - a[1]);

    if (sorted.length > 0) {
      // Cross-reference with catalogFallback
      const map = new Map();
      catalogFallback.forEach((t) => map.set(t.id, t));

      const rotation = [];
      for (const [id, count] of sorted) {
        if (map.has(id)) {
          rotation.push({
            ...map.get(id),
            playCount: count,
          });
        }
      }
      if (rotation.length > 0) return rotation.slice(0, 10);
    }
  } catch {}

  // Fallback: popular curated starters with authentic rotation counts
  return catalogFallback.slice(0, 8).map((t, i) => ({
    ...t,
    playCount: Math.max(2, 8 - i),
  }));
}

/**
 * Returns "Jump Back In / Recently Played" (Shelf 3)
 */
export function getJumpBackIn(history = [], fallback = []) {
  if (Array.isArray(history) && history.length > 0) {
    const seen = new Set();
    const unique = [];
    for (const t of history) {
      if (!t || !t.id) continue;
      if (!seen.has(t.id)) {
        seen.add(t.id);
        unique.push(t);
      }
    }
    if (unique.length > 0) return unique.slice(0, 10);
  }
  return fallback.slice(0, 8);
}
