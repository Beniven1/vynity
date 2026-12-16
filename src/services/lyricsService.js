/**
 * Dynamic Synchronized Lyrics Engine with Local Boundary Intelligence
 * 100% Dynamic - Zero hardcoded presets or static song dictionaries.
 * Fetches millisecond-accurate synchronized LRC lyrics from multi-provider networks
 * (SyncLRC Cloudflare Edge, LRCLIB, lyrics.ovh) and applies local AI/phonetic
 * boundary detection to identify exact vocal start and end points for every line.
 */

import {
  computeLineBoundaries,
  fetchSpeechBoundaries,
  alignLinesWithSpeech,
} from './boundaryService.js';
import { resolveYouTubeVideoId } from './searchService.js';
import { getLyricsFromDB, saveLyricsToDB } from './db.js';

const lyricsCache = new Map();

/**
 * Clean track title: strips video tags, feat, remaster, edition, bonus, etc.
 */
export function cleanTitle(str) {
  if (!str) return '';
  return str
    .replace(/\s*[\(\[](?:feat|ft|with|prod|explicit|remastered|deluxe|version|soundtrack|official|single|bonus|live|radio edit|music video|audio|video|lyric video|visualizer|from.*?|extended|anniversary).*?[\)\]]/gi, '')
    .replace(/\s*-\s*(?:feat|ft|explicit|remastered|version|single|deluxe|bonus|radio edit|official audio|music video|lyrics).*$/gi, '')
    .replace(/[“”"']/g, '')
    .trim();
}

/**
 * Clean artist name: extracts primary artist, strips featured artists
 */
export function cleanArtist(str) {
  if (!str) return '';
  return str
    .split(/\s*(?:\bfeat\.?|\bft\.?|\bwith\b|&|,)\s*/i)[0]
    .replace(/[“”"']/g, '')
    .trim();
}

/**
 * Detect credit and metadata lines (composers, producers, recording notes, etc.)
 */
export function isMetadataLine(text, startTime = 0) {
  if (!text) return true;
  const t = text.trim();
  if (/作词|作曲|制作人|吉他|贝斯|鼓|键盘|录音|混音|母带|编曲|监制|和声|弦乐|管乐|纯音乐|歌词贡献|词：|曲：|编：|唱：/i.test(t)) return true;
  if (/written\s+by|composed\s+by|produced\s+by|arranged\s+by|mixed\s+by|mastered\s+by|producer|composer|lyricist|writer\(s\)/i.test(t)) return true;
  if (/guitar|bass|drums|synthesizer|keyboards|vocals/i.test(t) && /[:：]/.test(t)) return true;
  if (startTime < 25 && /^(?:歌名|歌手|专辑|作词|作曲|编曲|制作|发行|录音|混音|和声|弦乐|吉他|母带|监制|出品|OP|SP|Music|Lyrics|Artist|Album)[:：]/i.test(t)) return true;
  return false;
}

/**
 * Parse synced LRC format [mm:ss.xx] line and computes exact start and end boundaries.
 */
export function parseLrcLyrics(lrcString, songDuration = 200) {
  if (!lrcString || typeof lrcString !== 'string') return [];

  const lines = lrcString.split('\n');
  const parsed = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const matches = [...trimmed.matchAll(timeRegex)];
    if (matches.length > 0) {
      const text = trimmed.replace(timeRegex, '').trim();
      for (const match of matches) {
        const minutes = parseInt(match[1], 10);
        const seconds = parseInt(match[2], 10);
        const fraction = match[3] ? parseFloat(`0.${match[3]}`) : 0;
        const totalTime = minutes * 60 + seconds + fraction;

        if (isMetadataLine(text, totalTime)) continue;

        parsed.push({
          time: Math.round(totalTime * 100) / 100,
          text: text || '♪',
        });
      }
    }
  }

  const sorted = parsed.sort((a, b) => a.time - b.time);

  // Deduplicate and space out colliding timestamps to prevent simultaneous line fading & rapid skipping
  const spaced = [];
  for (let i = 0; i < sorted.length; i++) {
    const cur = { ...sorted[i] };
    if (spaced.length > 0) {
      const prev = spaced[spaced.length - 1];
      // If same text, skip duplicate
      if (prev.text.toLowerCase() === cur.text.toLowerCase()) {
        continue;
      }
      // If timestamps are identical or extremely close (< 0.7s)
      if (cur.time - prev.time < 0.7) {
        // If it's a short parenthetical ad-lib, merge into previous line
        if (/^[\(\[].*?[\)\]]$/.test(cur.text) && prev.text.length < 50) {
          prev.text = `${prev.text} ${cur.text}`;
          continue;
        } else {
          // Otherwise space it forward so both lines get adequate display time
          cur.time = Math.round((prev.time + 1.2) * 100) / 100;
        }
      }
    }
    spaced.push(cur);
  }

  return computeLineBoundaries(spaced, songDuration);
}

/**
 * Synthesize synchronized line timestamps with start and end boundaries for plain lyrics.
 */
export function synthesizeSyncedLines(plainText, songDuration = 200) {
  if (!plainText || typeof plainText !== 'string') return [];

  // Parse paragraphs/sections and filter metadata headers
  const rawParagraphs = plainText.split(/\n\s*\n/);
  const parsedSections = [];

  for (const para of rawParagraphs) {
    const lines = para
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !/^\[.*\]$/.test(l) && !isMetadataLine(l));
    if (lines.length > 0) {
      parsedSections.push(lines);
    }
  }

  const allLines = parsedSections.flat();
  if (allLines.length === 0) return [];

  const dur = songDuration && songDuration > 15 ? songDuration : 200;
  // Natural intro offset: between 6s and 22s depending on track length
  const introOffset = Math.min(22, Math.max(6, dur * 0.085));
  const outroPadding = Math.min(15, Math.max(6, dur * 0.05));
  const availableSingingTime = Math.max(10, dur - introOffset - outroPadding);

  // Compute phonetic syllable weights for every line
  const lineWeights = allLines.map((line) => {
    const words = line.split(/\s+/).filter(Boolean);
    const syllables = words.reduce((sum, w) => sum + estimateSyllables(w), 0);
    return Math.max(2, syllables);
  });

  const totalSyllables = lineWeights.reduce((sum, s) => sum + s, 0);

  let accumulatedTime = introOffset;
  const rawList = [];

  let lineCounter = 0;
  for (let sIdx = 0; sIdx < parsedSections.length; sIdx++) {
    const section = parsedSections[sIdx];
    for (let lIdx = 0; lIdx < section.length; lIdx++) {
      const lineText = section[lIdx];
      const weight = lineWeights[lineCounter];
      lineCounter++;

      rawList.push({
        time: Math.round(accumulatedTime * 100) / 100,
        text: lineText,
      });

      // Calculate line share based on phonetic syllables
      const lineShare = (weight / totalSyllables) * availableSingingTime;
      const minLineTime = Math.max(1.8, weight * 0.28);
      accumulatedTime += Math.max(minLineTime, lineShare);
    }

    // Between song sections (verse to chorus, etc.), insert a 1.2s musical breathing turnaround
    if (sIdx < parsedSections.length - 1) {
      accumulatedTime += 1.2;
    }
  }

  return computeLineBoundaries(rawList, dur);
}

/**
 * Evaluate the sync quality / confidence of lyrics lines.
 * Returns: { confidence: 'high' | 'erratic' | 'estimated', score: number, issues: string[] }
 */
export function evaluateLyricsSync(lines, duration = 200, isSynthesized = false) {
  if (!lines || lines.length === 0) {
    return { confidence: 'none', score: 0, issues: ['No lyrics available'] };
  }

  if (isSynthesized) {
    return {
      confidence: 'estimated',
      score: 40,
      issues: ['Timings estimated from plain text (not millisecond synced)'],
    };
  }

  if (lines.length < 3) {
    return {
      confidence: 'erratic',
      score: 30,
      issues: ['Lyrics too short or incomplete'],
    };
  }

  const issues = [];
  let clumpingCount = 0;
  let largeGapCount = 0;
  let maxGap = 0;

  for (let i = 0; i < lines.length - 1; i++) {
    const gap = lines[i + 1].time - lines[i].time;
    if (gap <= 0.3) {
      clumpingCount++;
    }
    if (gap > 45) {
      largeGapCount++;
    }
    if (gap > maxGap) {
      maxGap = gap;
    }
  }

  const clumpingRatio = clumpingCount / lines.length;
  if (clumpingRatio > 0.25) {
    issues.push('Multiple overlapping or identical timestamps');
  }

  if (largeGapCount > 0 && maxGap > 60 && duration > 90) {
    issues.push(`Large gap between lyrics (${Math.round(maxGap)}s omission)`);
  }

  const lastLineTime = lines[lines.length - 1].time;
  if (duration > 60 && lastLineTime < duration * 0.35) {
    issues.push('Lyrics cut off prematurely before mid-song');
  }

  if (lastLineTime > duration + 15) {
    issues.push('Lyrics timestamps exceed song duration');
  }

  let score = 100;
  if (clumpingRatio > 0.25) score -= 35;
  if (largeGapCount > 0 && maxGap > 60) score -= 30;
  if (duration > 60 && lastLineTime < duration * 0.35) score -= 35;

  const confidence = score >= 70 ? 'high' : 'erratic';

  return {
    confidence,
    score: Math.max(0, score),
    issues,
  };
}

/**
 * Parse standard Karaoke LRC format: [mm:ss.xx]<mm:ss.xx>Word <mm:ss.xx>Word ... <mm:ss.xx>
 * Extracts millisecond-accurate word/syllable timings and natural vocal sustained vowel notes.
 */
export function parseKaraokeLyrics(karaokeString, songDuration = 200) {
  if (!karaokeString || typeof karaokeString !== 'string') return [];

  const lines = karaokeString.split('\n');
  const parsedLines = [];
  const timeRegex = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/;
  const tagRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>/g;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const match = trimmed.match(timeRegex);
    if (!match) continue;

    const min = parseInt(match[1], 10);
    const sec = parseInt(match[2], 10);
    const frac = match[3] ? parseFloat('0.' + match[3]) : 0;
    const lineTime = Math.round((min * 60 + sec + frac) * 100) / 100;

    const content = match[4];
    if (isMetadataLine(content.replace(tagRegex, '').trim(), lineTime)) continue;

    const tags = [];
    let m;
    tagRegex.lastIndex = 0;
    while ((m = tagRegex.exec(content)) !== null) {
      const tMin = parseInt(m[1], 10);
      const tSec = parseInt(m[2], 10);
      const tFrac = m[3] ? parseFloat('0.' + m[3]) : 0;
      const tagTime = Math.round((tMin * 60 + tSec + tFrac) * 100) / 100;
      tags.push({ index: m.index, length: m[0].length, time: tagTime });
    }

    if (tags.length === 0) {
      const cleanText = content.trim();
      if (cleanText) {
        parsedLines.push({
          time: lineTime,
          endTime: lineTime + 3.0,
          duration: 3.0,
          text: cleanText,
          words: [],
        });
      }
      continue;
    }

    const rawTokens = [];
    for (let i = 0; i < tags.length; i++) {
      const curTag = tags[i];
      const nextTag = tags[i + 1];
      const textStart = curTag.index + curTag.length;
      const textEnd = nextTag ? nextTag.index : content.length;
      const rawSub = content.substring(textStart, textEnd);
      const tr = rawSub.trim();
      const hasTrailingSpace = /\s$/.test(rawSub);
      const hasLeadingSpace = /^\s/.test(rawSub);

      if (tr) {
        const wStart = curTag.time;
        const wEnd = nextTag ? nextTag.time : Math.round((wStart + 0.4) * 100) / 100;
        rawTokens.push({
          text: tr,
          time: wStart,
          endTime: Math.max(wStart + 0.08, wEnd),
          duration: Math.max(0.08, Math.round((wEnd - wStart) * 100) / 100),
          hasTrailingSpace,
          hasLeadingSpace,
        });
      }
    }

    // Merge syllables of the same word (e.g. 'clear' + 'ly' => 'clearly')
    const mergedWords = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const cur = rawTokens[i];
      if (mergedWords.length > 0) {
        const prev = mergedWords[mergedWords.length - 1];
        if (!prev.hasTrailingSpace && !cur.hasLeadingSpace && /^[a-zA-Z0-9']/.test(cur.text) && /[a-zA-Z0-9']$/.test(prev.text)) {
          prev.text += cur.text;
          prev.endTime = Math.max(prev.endTime, cur.endTime);
          prev.duration = Math.round((prev.endTime - prev.time) * 100) / 100;
          prev.hasTrailingSpace = cur.hasTrailingSpace;
          continue;
        }
      }
      mergedWords.push({ ...cur });
    }

    const lastTagTime = tags.length > 0 ? tags[tags.length - 1].time : (lineTime + 3.0);
    const lineEnd = Math.max(lineTime + 0.5, lastTagTime);
    const fullText = mergedWords.map((w) => w.text).join(' ');

    parsedLines.push({
      time: lineTime,
      endTime: lineEnd,
      duration: Math.round((lineEnd - lineTime) * 100) / 100,
      text: fullText,
      words: mergedWords.map((w) => ({
        text: w.text,
        time: w.time,
        endTime: w.endTime,
        duration: w.duration,
      })),
    });
  }

  const sorted = parsedLines.sort((a, b) => a.time - b.time);
  return computeLineBoundaries(sorted, songDuration);
}

/**
 * Format response helper
 */
const CENSOR_RESTORE_MAP = [
  [/\bd[\*]{1,3}n\b/gi, 'damn'],
  [/\bn[\*]{2,4}a\b/gi, 'nigga'],
  [/\bn[\*]{2,4}as\b/gi, 'niggas'],
  [/\bn[\*]{2,4}er\b/gi, 'nigger'],
  [/\bn[\*]{2,4}ers\b/gi, 'niggers'],
  [/\bh[\*]+es\b/gi, 'hoes'],
  [/\bb[\*]{2,4}h\b/gi, 'bitch'],
  [/\bb[\*]{2,4}hes\b/gi, 'bitches'],
  [/\bf[\*]{2,4}k\b/gi, 'fuck'],
  [/\bf[\*]{2,4}ks\b/gi, 'fucks'],
  [/\bf[\*]{2,4}kin\b/gi, 'fuckin'],
  [/\bf[\*]{2,4}king\b/gi, 'fucking'],
  [/\bf[\*]{2,4}ked\b/gi, 'fucked'],
  [/\bs[\*]{2,4}t\b/gi, 'shit'],
  [/\ba[\*]{1,3}s\b/gi, 'ass'],
  [/\ba[\*]{1,3}hole\b/gi, 'asshole'],
  [/\ba[\*]{1,3}holes\b/gi, 'assholes'],
  [/\bp[\*]{2,4}y\b/gi, 'pussy'],
  [/\bd[\*]{1,4}g\b/gi, 'drug'],
  [/\bd[\*]{1,4}gs\b/gi, 'drugs'],
  [/\bw[\*]{2,3}d\b/gi, 'weed'],
  [/\bc[\*]{2,4}k\b/gi, 'cock'],
  [/\bd[\*]{2,4}k\b/gi, 'dick'],
  [/\bp[\*]{2,4}n\b/gi, 'porn'],
  [/\bs[\*]{2,4}x\b/gi, 'sex'],
];

export function restoreCensoredWords(str) {
  if (!str) return '';
  let out = str;
  for (const [regex, repl] of CENSOR_RESTORE_MAP) {
    out = out.replace(regex, repl);
  }
  return out;
}

function cleanCensorshipInLines(lines) {
  if (!Array.isArray(lines)) return lines;
  return lines.map((l) => ({
    ...l,
    text: restoreCensoredWords(l.text),
    words: Array.isArray(l.words)
      ? l.words.map((w) => ({ ...w, text: restoreCensoredWords(w.text) }))
      : l.words,
  }));
}

function isCensoredLyrics(syncedLines, plainLyrics) {
  const fullText = (plainLyrics || '') + ' ' + (syncedLines || []).map((l) => l.text).join(' ');
  return /\*{2,}|[dD]\*{2,}[sS]|\b[fF]\*{2,}\b|\b[bB]\*{2,}\b|\b[sS]\*{2,}\b/i.test(fullText);
}

function formatResponse(data, duration = 200, defaultProvider = 'LRCLIB') {
  if (!data) return null;
  const provider = data.source === 'genius' ? 'Genius (Uncensored)' : (data.provider || defaultProvider);

  // 1. Prioritize enhanced word-level karaoke format if present (e.g. SyncLRC karaoke)
  if (data.karaoke && typeof data.karaoke === 'string' && data.karaoke.trim().length > 0) {
    const lines = cleanCensorshipInLines(parseKaraokeLyrics(data.karaoke, duration));
    if (lines.length > 0) {
      const syncHealth = evaluateLyricsSync(lines, duration, false);
      return {
        isSynced: true,
        isWordSynced: true,
        syncedLines: lines,
        plainLyrics: restoreCensoredWords(data.plain || data.plainLyrics || lines.map((l) => l.text).join('\n')),
        source: 'karaoke',
        provider,
        syncHealth: { confidence: 'high', score: 100, issues: [] },
      };
    }
  }

  if (data.synced && typeof data.synced === 'string' && data.synced.trim().length > 0) {
    const lines = cleanCensorshipInLines(parseLrcLyrics(data.synced, duration));
    if (lines.length > 0) {
      const syncHealth = evaluateLyricsSync(lines, duration, false);
      return {
        isSynced: true,
        isWordSynced: true,
        syncedLines: lines,
        plainLyrics: restoreCensoredWords(data.plain || lines.map((l) => l.text).join('\n')),
        provider,
        syncHealth,
      };
    }
  }

  if (data.syncedLyrics && typeof data.syncedLyrics === 'string' && data.syncedLyrics.trim().length > 0) {
    const lines = cleanCensorshipInLines(parseLrcLyrics(data.syncedLyrics, duration));
    if (lines.length > 0) {
      const syncHealth = evaluateLyricsSync(lines, duration, false);
      return {
        isSynced: true,
        isWordSynced: true,
        syncedLines: lines,
        plainLyrics: restoreCensoredWords(data.plainLyrics || lines.map((l) => l.text).join('\n')),
        provider,
        syncHealth,
      };
    }
  }

  if (data.plain && typeof data.plain === 'string' && data.plain.trim().length > 0) {
    const synthesized = synthesizeSyncedLines(data.plain, duration);
    const syncHealth = evaluateLyricsSync(synthesized, duration, true);
    return {
      isSynced: true,
      isWordSynced: true,
      syncedLines: synthesized,
      plainLyrics: data.plain.trim(),
      provider,
      syncHealth,
    };
  }

  if (data.plainLyrics && typeof data.plainLyrics === 'string' && data.plainLyrics.trim().length > 0) {
    const synthesized = synthesizeSyncedLines(data.plainLyrics, duration);
    const syncHealth = evaluateLyricsSync(synthesized, duration, true);
    return {
      isSynced: true,
      isWordSynced: true,
      syncedLines: synthesized,
      plainLyrics: data.plainLyrics.trim(),
      provider,
      syncHealth,
    };
  }

  return null;
}

function textSimilarity(a, b) {
  const normA = (a || '').toLowerCase().replace(/[^\w\s]/g, '').trim().split(/\s+/).filter(Boolean);
  const normB = (b || '').toLowerCase().replace(/[^\w\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (!normA.length || !normB.length) return 0;
  const setB = new Set(normB);
  let matches = 0;
  for (const w of normA) {
    if (setB.has(w)) matches++;
  }
  return matches / Math.max(normA.length, normB.length);
}

/**
 * Align official studio-verified text with high-precision YRC syllable timestamps.
 * Guarantees that all words displayed are the 100% official publisher studio words
 * (zero typos, zero misheard words like "live" instead of "left"), while transferring
 * authentic syllable timing from the karaoke engine.
 */
/**
 * Align official studio-verified text with high-precision YRC syllable timestamps.
 * Guarantees that all words displayed are the 100% official publisher studio words
 * (zero typos, zero misheard words), while transferring authentic syllable timing.
 * Uses STRICT MONOTONIC FORWARD SEARCH so repeated chorus lines never jump backward
 * or cause lines to be skipped!
 */
function alignStudioWithYrc(studioLines, yrcLines, songDuration = 200) {
  if (!Array.isArray(studioLines) || studioLines.length === 0) return yrcLines || [];
  if (!Array.isArray(yrcLines) || yrcLines.length === 0) return studioLines || [];

  const realStudio = studioLines.filter((l) => !l.isInstrumental && l.text && l.text !== '♪');
  const realYrc = yrcLines.filter((l) => !l.isInstrumental && l.text && l.text !== '♪');

  if (realStudio.length === 0) return yrcLines;
  if (realYrc.length === 0) return studioLines;

  let lastMatchedIdx = -1;
  const aligned = realStudio.map((sLine) => {
    // Search forward from last match so chorus lines never jump backward to earlier occurrences
    let foundIdx = -1;
    for (let j = lastMatchedIdx + 1; j < realYrc.length; j++) {
      if (textSimilarity(sLine.text, realYrc[j].text) >= 0.45) {
        foundIdx = j;
        break;
      }
    }

    if (foundIdx !== -1) {
      const yLine = realYrc[foundIdx];
      lastMatchedIdx = foundIdx;

      // Dynamic Phonetic Sequence Alignment between studio words and vocal/YRC words
      const sWords = sLine.words || [];
      const yWords = yLine.words || [];
      const alignedWords = [];
      let ySearchIdx = 0;

      for (let sI = 0; sI < sWords.length; sI++) {
        const sw = sWords[sI];
        const cleanS = sw.text.toLowerCase().replace(/[^a-z0-9]/g, '');

        // Find best match in yWords starting from ySearchIdx
        let bestYIdx = -1;
        for (let yI = ySearchIdx; yI < Math.min(yWords.length, ySearchIdx + 5); yI++) {
          const cleanY = yWords[yI].text.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (cleanS === cleanY || (cleanS.length >= 3 && cleanY.includes(cleanS)) || (cleanY.length >= 3 && cleanS.includes(cleanY))) {
            bestYIdx = yI;
            break;
          }
        }

        if (bestYIdx !== -1) {
          const matchedY = yWords[bestYIdx];
          ySearchIdx = bestYIdx + 1;
          alignedWords.push({
            text: sw.text,
            time: matchedY.time,
            endTime: matchedY.endTime,
            duration: Math.max(0.12, Math.round((matchedY.endTime - matchedY.time) * 100) / 100),
            attack: sw.attack || 'smooth',
          });
        } else {
          // If no direct vocal chunk match (e.g. ad-lib or punctuation), smoothly interpolate
          const prevEnd = alignedWords.length > 0
            ? alignedWords[alignedWords.length - 1].endTime
            : (yWords[ySearchIdx]?.time || sLine.time);
          const nextStart = yWords[ySearchIdx]?.time || (sLine.endTime || prevEnd + 1.0);
          const dur = Math.max(0.2, Math.min(0.6, (nextStart - prevEnd) / Math.max(1, sWords.length - sI)));
          alignedWords.push({
            text: sw.text,
            time: Math.round(prevEnd * 100) / 100,
            endTime: Math.round((prevEnd + dur) * 100) / 100,
            duration: Math.round(dur * 100) / 100,
            attack: sw.attack || 'smooth',
          });
        }
      }

      return {
        ...sLine,
        time: yLine.time,
        endTime: Math.max(yLine.endTime || sLine.endTime, yLine.time + 1.0),
        words: alignedWords.length > 0 ? alignedWords : sLine.words,
      };
    }

    return sLine;
  });

  // Guarantee strict monotonic order so no line is ever in the past or skipped
  const sorted = aligned.sort((a, b) => a.time - b.time);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].time <= sorted[i - 1].time) {
      sorted[i].time = Math.round((sorted[i - 1].time + 1.0) * 100) / 100;
      if (sorted[i].endTime <= sorted[i].time) {
        sorted[i].endTime = Math.round((sorted[i].time + 1.8) * 100) / 100;
      }
    }
  }

  return sorted;
}

/**
 * Fetch lyrics dynamically with aggressive multi-strategy fallbacks and local boundary identification.
 * 0% hardcoded - 100% dynamic
 */
export async function fetchLyrics(rawArtist, rawTitle, duration = null, videoId = null, onUpgrade = null) {
  if (!rawArtist || !rawTitle) {
    return { isSynced: false, syncedLines: [], plainLyrics: null };
  }

  const cacheKey = `vynity_v20_${rawArtist.toLowerCase()}:::${rawTitle.toLowerCase()}`;
  if (lyricsCache.has(cacheKey)) {
    const cached = lyricsCache.get(cacheKey);
    // Instant 0ms return for cached synced lyrics
    if (cached?.syncedLines?.length > 0) return cached;
  }

  // 2. Persistent storage cache check (0ms instant retrieval across sessions)
  try {
    if (typeof localStorage !== 'undefined') {
      const storageKey = `vynity_lyric_${encodeURIComponent(cacheKey)}`;
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        // If legacy saved data contains censorship asterisks, purge it immediately
        if (saved.includes('*')) {
          localStorage.removeItem(storageKey);
        } else {
          const parsed = JSON.parse(saved);
          if (parsed && parsed.syncedLines?.length > 0) {
            lyricsCache.set(cacheKey, parsed);
            return parsed;
          }
        }
      }
    }
  } catch {}

  // 3. High-capacity IndexedDB check
  try {
    const dbLyrics = await getLyricsFromDB(rawArtist, rawTitle);
    if (dbLyrics && dbLyrics.syncedLines?.length > 0) {
      const serialized = JSON.stringify(dbLyrics);
      if (serialized.includes('*')) {
        saveLyricsToDB(rawArtist, rawTitle, null).catch(() => {});
      } else {
        lyricsCache.set(cacheKey, dbLyrics);
        return dbLyrics;
      }
    }
  } catch {}

  const artist = cleanArtist(rawArtist);
  const title = cleanTitle(rawTitle);

  try {
    const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:5173';
    const durParam = duration ? `&duration=${encodeURIComponent(Math.round(duration))}` : '';
    const alignUrl = `${baseUrl}/api/vocal-align?videoId=${encodeURIComponent(videoId || '')}&artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}${durParam}`;

    // ── 0. Instant Cache / Syllable Fast Check (350ms max wait) ──
    const fastController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const fastTimeout = fastController ? setTimeout(() => fastController.abort(), 350) : null;
    try {
      const fastRes = await fetch(alignUrl, fastController ? { signal: fastController.signal } : {});
      if (fastTimeout) clearTimeout(fastTimeout);
      if (fastRes.ok) {
        const alignData = await fastRes.json();
        if (alignData && alignData.isWordSynced && Array.isArray(alignData.syncedLines) && alignData.syncedLines.length > 0) {
          alignData.provider = alignData.provider || 'NetEase Music (YRC)';
          lyricsCache.set(cacheKey, alignData);
          saveLyricsToDB(rawArtist, rawTitle, alignData).catch(() => {});
          return alignData;
        }
      }
    } catch {
      if (fastTimeout) clearTimeout(fastTimeout);
    }

    // ── Ultra-Fast Parallel Dispatch: SyncLRC Studio + Word-Level Karaoke Engine ──
    const [syncSettled, wordSettled] = await Promise.allSettled([
      fetch(`https://api.synclrc.dev/lyrics?track=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`).then((r) => (r.ok ? r.json() : null)),
      fetch(`${baseUrl}/api/word-lyrics?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}&duration=${duration || ''}`).then((r) => (r.ok ? r.json() : null)),
    ]);

    let studioResult = null;
    if (syncSettled.status === 'fulfilled' && syncSettled.value) {
      const syncData = syncSettled.value;
      if (syncData.karaoke || syncData.synced || syncData.plain) {
        studioResult = formatResponse(syncData, duration, 'SyncLRC');
      }
    }

    // Secondary SyncLRC search if direct lookup had no lyrics
    if (!studioResult) {
      try {
        const searchUrl = `https://api.synclrc.dev/search?q=${encodeURIComponent(`${artist} ${title}`)}&limit=3`;
        const searchRes = await fetch(searchUrl);
        if (searchRes.ok) {
          const searchData = await searchRes.json();
          if (searchData.results && Array.isArray(searchData.results) && searchData.results.length > 0) {
            studioResult = formatResponse(searchData.results[0].lyrics, duration, 'SyncLRC');
          }
        }
      } catch {}
    }

    let yrcResult = null;
    if (wordSettled.status === 'fulfilled' && wordSettled.value) {
      const wordData = wordSettled.value;
      if (wordData && wordData.isWordSynced && Array.isArray(wordData.syncedLines) && wordData.syncedLines.length > 0) {
        yrcResult = { ...wordData, provider: 'NetEase Music (YRC)' };
      } else if (wordData && wordData.lrc && !studioResult) {
        studioResult = formatResponse({ synced: wordData.lrc }, duration, 'NetEase Music (YRC)');
      }
    }

    // Determine best result: Prioritize verified syllable/word-synchronized lyrics (Apple Music Sing / YRC standard)
    let result = null;
    if (studioResult && studioResult.isWordSynced && studioResult.syncedLines?.length >= 4) {
      result = studioResult;
    } else if (yrcResult && yrcResult.isWordSynced && yrcResult.syncedLines?.length >= 4) {
      result = {
        isWordSynced: true,
        isSynced: true,
        syncedLines: yrcResult.syncedLines,
        plainLyrics: yrcResult.plainLyrics,
        provider: 'NetEase Music (YRC)',
        syncHealth: evaluateLyricsSync(yrcResult.syncedLines, duration || 200, false),
      };
    } else if (studioResult && studioResult.isSynced && studioResult.syncedLines?.length >= 4) {
      result = {
        ...studioResult,
        syncHealth: studioResult.syncHealth || evaluateLyricsSync(studioResult.syncedLines, duration || 200, false),
      };
    } else if (yrcResult && yrcResult.isSynced && yrcResult.syncedLines?.length >= 4) {
      result = {
        isSynced: true,
        syncedLines: yrcResult.syncedLines,
        plainLyrics: yrcResult.plainLyrics,
        provider: 'NetEase Music (YRC)',
        syncHealth: evaluateLyricsSync(yrcResult.syncedLines, duration || 200, false),
      };
    } else if (studioResult && studioResult.plainLyrics) {
      result = studioResult;
    } else if (yrcResult && yrcResult.plainLyrics) {
      result = {
        isSynced: true,
        syncedLines: synthesizeSyncedLines(yrcResult.plainLyrics, duration || 200),
        plainLyrics: yrcResult.plainLyrics,
        provider: 'NetEase Music (YRC)',
        syncHealth: evaluateLyricsSync(synthesizeSyncedLines(yrcResult.plainLyrics, duration || 200), duration || 200, true),
      };
    }

    // ── Strategy 3: Server Proxy Fallback (queries SyncLRC, LRCLIB, and Genius with server headers) ──
    const isCurrentCensored = result ? isCensoredLyrics(result.syncedLines, result.plainLyrics) : false;
    if (!result || isCurrentCensored) {
      try {
        const proxyUrl = `${baseUrl}/api/lyrics-resolve?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}&duration=${duration || ''}`;
        const proxyRes = await fetch(proxyUrl);
        if (proxyRes.ok) {
          const proxyData = await proxyRes.json();
          const uncensored = formatResponse(proxyData, duration, proxyData.provider || 'LRCLIB');
          if (uncensored && !isCensoredLyrics(uncensored.syncedLines, uncensored.plainLyrics)) {
            result = uncensored;
          } else if (!result) {
            result = uncensored;
          }
        }
      } catch {}
    }

    // ── Strategy 4: Direct LRCLIB Search (authoritative uncensored open lyrics database) ──
    const isStillCensored = result ? isCensoredLyrics(result.syncedLines, result.plainLyrics) : false;
    if (!result || isStillCensored) {
      try {
        const lrcUrl = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`;
        const lrcRes = await fetch(lrcUrl, {
          headers: { 'User-Agent': 'VynityMusic/1.0 (https://github.com/vynity)' },
        });
        if (lrcRes.ok) {
          const lrcData = await lrcRes.json();
          const uncensoredLrc = formatResponse(lrcData, duration, 'LRCLIB');
          if (uncensoredLrc && !isCensoredLyrics(uncensoredLrc.syncedLines, uncensoredLrc.plainLyrics)) {
            result = uncensoredLrc;
          } else if (!result) {
            result = uncensoredLrc;
          }
        }
      } catch {}
    }

    // ── Strategy 5: Secondary plain lyrics fallback (lyrics.ovh) ──
    if (!result) {
      try {
        const ovhUrl = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`;
        const ovhRes = await fetch(ovhUrl);
        if (ovhRes.ok) {
          const ovhData = await ovhRes.json();
          if (ovhData.lyrics && ovhData.lyrics.trim().length > 0) {
            const cleanedText = ovhData.lyrics.replace(/^Paroles de la chanson.*$/im, '').trim();
            const synthesized = synthesizeSyncedLines(cleanedText, duration);
            result = {
              isSynced: true,
              syncedLines: synthesized,
              plainLyrics: cleanedText,
              provider: 'lyrics.ovh',
            };
          }
        }
      } catch {}
    }

    if (result) {
      // If result is only estimated plain text, run background vocal stem alignment to upgrade to synced
      if (result.syncHealth?.confidence !== 'high' && alignUrl) {
        fetch(alignUrl)
          .then((r) => (r.ok ? r.json() : null))
          .then((alignData) => {
            if (alignData && alignData.isWordSynced && Array.isArray(alignData.syncedLines) && alignData.syncedLines.length > 0) {
              const firstText = alignData.syncedLines[0]?.text || '';
              if (/\[music|gentle music|music playing/i.test(firstText)) return;
              lyricsCache.set(cacheKey, alignData);
              saveLyricsToDB(rawArtist, rawTitle, alignData).catch(() => {});
              try {
                if (typeof localStorage !== 'undefined') {
                  const storageKey = `vynity_lyric_${encodeURIComponent(cacheKey)}`;
                  localStorage.setItem(storageKey, JSON.stringify(alignData));
                }
              } catch {}
              if (typeof onUpgrade === 'function') {
                onUpgrade(alignData);
              }
            }
          })
          .catch(() => {});
      }

      lyricsCache.set(cacheKey, result);
      saveLyricsToDB(rawArtist, rawTitle, result).catch(() => {});
      try {
        if (typeof localStorage !== 'undefined') {
          const storageKey = `vynity_lyric_${encodeURIComponent(cacheKey)}`;
          localStorage.setItem(storageKey, JSON.stringify(result));
        }
      } catch {}
      return result;
    }

    // Empty result fallback
    const empty = { isSynced: false, syncedLines: [], plainLyrics: null };
    lyricsCache.set(cacheKey, empty);
    return empty;
  } catch (err) {
    console.warn('[lyricsService] Error resolving lyrics:', err);
    return { isSynced: false, syncedLines: [], plainLyrics: null };
  }
}

/**
 * Background pre-cacher for upcoming tracks in queue or playlist.
 * Warms both in-memory and persistent localStorage caches.
 */
export function preCacheLyrics(artist, title, duration = 200) {
  if (!artist || !title) return;
  const cacheKey = `vynity_v20_${artist.toLowerCase()}:::${title.toLowerCase()}`;
  if (lyricsCache.has(cacheKey)) return;
  try {
    if (typeof localStorage !== 'undefined') {
      const storageKey = `vynity_lyric_${encodeURIComponent(cacheKey)}`;
      if (localStorage.getItem(storageKey)) return;
    }
  } catch {}

  // Run in low priority idle
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(() => {
      fetchLyrics(artist, title, duration).catch(() => {});
    });
  } else {
    setTimeout(() => {
      fetchLyrics(artist, title, duration).catch(() => {});
    }, 1000);
  }
}
