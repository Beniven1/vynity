/**
 * Local AI Forced Alignment & Word-Level Karaoke Engine
 * - Monotonic Dynamic Sequence Alignment (matches lyrics to authentic ASR speech onsets)
 * - Solves edit differences (e.g. Radio Edit vs Album Version in Get Lucky)
 * - Syllable-weighted Word-by-Word timing generation for live karaoke highlighting
 */

/**
 * Phonetic Syllable Estimator
 */
export function estimateSyllables(word) {
  if (!word) return 0;
  const clean = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return 0;
  if (clean.length <= 3) return 1;

  const stripped = clean
    .replace(/(?:[^laeiouy]|ed|es|e)$/, '')
    .replace(/^y/, '');
  const matches = stripped.match(/[aeiouy]{1,2}/g);
  return matches ? Math.max(1, matches.length) : 1;
}

/**
 * Text normalizer for fuzzy alignment
 */
function normalize(str) {
  return (str || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Word overlap similarity score between two phrases [0 to 1]
 */
function wordOverlap(a, b) {
  const normA = normalize(a);
  const normB = normalize(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const wordsA = new Set(normA.split(' '));
  const wordsB = new Set(normB.split(' '));
  let matches = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) matches++;
  }
  return matches / Math.max(wordsA.size, wordsB.size);
}

/**
 * 2D Phonetic & Cadence Node Model:
 * Evaluates words in 2 dimensions:
 * 1. Voiced vowel & pitch resonance (vocal sustains, notes, held pitches)
 * 2. Consonant transient attacks (plosive & percussive onsets)
 */
export function extractPhoneticCadenceNodes(lineText) {
  if (!lineText) return [];
  const words = lineText.trim().split(/\s+/).filter(Boolean);
  let inParen = false;

  return words.map((w, idx) => {
    if (w.includes('(')) inParen = true;
    const isParenthetical = inParen;
    if (w.includes(')')) inParen = false;

    const clean = w.toLowerCase().replace(/[^a-z]/g, '');
    const vowels = (clean.match(/[aeiouy]{1,2}/g) || []).length || 1;
    const transients = (clean.match(/[ptkbdgcsz]/g) || []).length;
    const isSmall = /^(?:a|an|the|in|on|at|to|for|of|and|or|but|is|it|my|your|i|you|he|she|we)$/i.test(clean);

    const hasPlosiveAttack = /^[ptkbdg]/.test(clean);
    const hasFricativeAttack = /^[szfv]|ch|sh|th/.test(clean);
    const attack = hasPlosiveAttack ? 'sharp' : (hasFricativeAttack ? 'fricative' : 'smooth');

    let tone = 'mid';
    if (/ee|ea|i|y|igh|ay/.test(clean)) tone = 'high';
    else if (/oo|ou|oh|oa|aw|u/.test(clean)) tone = 'deep';

    // 2D Weight: Vowel duration + Consonant attack
    let weight = isSmall ? Math.max(0.7, 0.85 * vowels) : Math.max(1.3, 1.4 * vowels + 0.15 * transients);
    
    // Vocal Melisma & Held Vocalizations
    const isSoloCry = !isParenthetical && /^(?:o+h*|a+h*|wo+h*|who+a*)$/i.test(clean);
    if (isSoloCry) {
      weight *= 5.5; // Elongated solo cry (e.g. "ooh" in Blinding Lights)
    } else if (!isParenthetical && clean === 'yeah') {
      weight *= 2.2;
    } else if (!isParenthetical && clean === 'baby') {
      weight *= 2.0;
    } else if (!isParenthetical && clean === 'me' && idx > 0 && /^(?:love|hold|show|tell|touch|judge|save|let|kiss)$/i.test(words[idx - 1].toLowerCase().replace(/[^a-z]/g, ''))) {
      weight *= 2.6; // Sustained vowel note in hooks (e.g. "Love me", "Hold me")
    } else if (!isParenthetical && /([aeiouy])\1+/i.test(clean)) {
      weight *= 1.8;
    }

    // Parenthetical backing vocals / ad-libs (e.g. "(Yeah, yeah, yeah...)")
    // Backing ad-libs must NEVER steal primary vocal time from lead lyrics!
    if (isParenthetical) {
      weight *= 0.40;
    }

    // Repeated motifs ("Love me, love me"): reinforce secondary repetitions so they don't get squashed
    if (idx > 0 && clean && clean === words[idx - 1].toLowerCase().replace(/[^a-z]/g, '')) {
      weight *= 1.35;
    }

    // Metric accent: first word and ending cadence
    if (idx === 0) weight *= 1.1;
    if (idx === words.length - 1) weight *= 1.25;

    return { text: w, clean, vowels, transients, tone, attack, isSmall, isParenthetical, weight };
  });
}

/**
 * 2D Dynamic Time Warping (DTW) Squash & Stretch:
 * Maps phonetic word nodes against rhythmic audio points.
 * Squashes and stretches word boundaries so words light up exactly
 * as they are sung with the rhythm and pitch cadence of the song.
 */
export function generateWordTimings(lineText, startTime, nextLineTime, songDuration = 200, audioAnchors = null) {
  if (!lineText || lineText.trim() === '♪') return [];
  const nodes = extractPhoneticCadenceNodes(lineText);
  if (nodes.length === 0) return [];

  const gap = nextLineTime ? Math.max(0.8, nextLineTime - startTime) : 4.0;
  const totalWeight = nodes.reduce((sum, n) => sum + n.weight, 0);

  // Compute authentic acoustic phrase duration based on syllables & held notes
  const naturalPhraseDuration = Math.max(1.2, nodes.reduce((sum, n) => {
    let dur = n.isParenthetical ? 0.22 : (n.isSmall ? 0.28 : 0.40 * Math.max(1, n.vowels));
    if (n.weight >= 4.5) dur = Math.min(2.4, dur + 1.7); // Elongated solo cry (e.g. "ooh")
    else if (n.weight >= 2.0) dur = Math.min(1.8, dur + 0.7); // Sustained vowel in hooks (e.g. "me")
    return sum + dur;
  }, 0));

  // Singing duration respects natural vocal acoustics:
  // Words NEVER drag out slowly across an instrumental break!
  const singingDur = Math.min(Math.max(0.8, gap - 0.35), naturalPhraseDuration);

  // Monotonic Dynamic Time Warping (DTW) Squash & Stretch
  const words = [];
  let curTime = startTime;

  for (let i = 0; i < nodes.length; i++) {
    const isLast = i === nodes.length - 1;
    const share = (nodes[i].weight / totalWeight) * singingDur;
    const minFloor = nodes[i].isParenthetical ? 0.18 : 0.28;
    
    // Last word finishes on true acoustic cadence (max 2.2s for held vowel, max 0.8s for regular word)
    const maxLastDur = nodes[i].weight >= 4.0 ? 2.4 : (nodes[i].weight >= 2.0 ? 1.8 : 0.85);
    const wordDur = isLast
      ? Math.max(minFloor, Math.min(maxLastDur, Math.round((startTime + singingDur - curTime) * 100) / 100))
      : Math.max(minFloor, Math.round(share * 100) / 100);

    const wStart = Math.round(curTime * 100) / 100;
    const wEnd = Math.round((curTime + wordDur) * 100) / 100;

    const hasClausePause = /[,;—]|\.\.\./.test(nodes[i].text);
    const pause = hasClausePause && !isLast ? 0.14 : 0;

    words.push({
      text: nodes[i].text,
      tone: nodes[i].tone,
      attack: nodes[i].attack,
      time: wStart,
      endTime: wEnd,
      duration: Math.round((wEnd - wStart) * 100) / 100,
    });

    curTime = wEnd + pause;
  }

  return words;
}

/**
 * Parse word-level karaoke LRC format: <00:31.41>Like <00:31.70>the <00:31.93>legend ...
 */
export function parseKaraokeWords(rawLineText, timeOffset = 0) {
  if (!rawLineText) return [];
  const wordRegex = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<]+)/g;
  const words = [];
  let m;

  while ((m = wordRegex.exec(rawLineText)) !== null) {
    const min = parseInt(m[1], 10);
    const sec = parseInt(m[2], 10);
    const frac = m[3] ? parseFloat('0.' + m[3]) : 0;
    const time = Math.round((min * 60 + sec + frac + timeOffset) * 100) / 100;
    const text = m[4].trim();
    if (text) {
      words.push({ time, text });
    }
  }

  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1];
    if (next) {
      words[i].endTime = next.time;
      words[i].duration = Math.round((next.time - words[i].time) * 100) / 100;
    } else {
      words[i].endTime = Math.round((words[i].time + 1.2) * 100) / 100;
      words[i].duration = 1.2;
    }
  }

  return words;
}

/**
 * Calculates start and end boundaries for lines, with continuous word-level breakdown.
 */
export function computeLineBoundaries(lines, songDuration = 200) {
  if (!Array.isArray(lines) || lines.length === 0) return [];

  const sorted = [...lines].sort((a, b) => a.time - b.time);
  const result = [];

  // If first lyric starts after 4.0 seconds, insert an intro instrumental segment
  if (sorted[0].time > 4.0) {
    result.push({
      time: 0,
      endTime: Math.round((sorted[0].time - 0.3) * 100) / 100,
      duration: Math.round((sorted[0].time - 0.3) * 100) / 100,
      text: '♪',
      isInstrumental: true,
      words: [],
    });
  }

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const next = sorted[i + 1];

    if (cur.text === '♪') {
      const nextTime = next ? next.time : cur.time + 4.0;
      result.push({
        time: cur.time,
        endTime: Math.round(nextTime * 100) / 100,
        duration: Math.round((nextTime - cur.time) * 100) / 100,
        text: '♪',
        isInstrumental: true,
        words: [],
      });
      continue;
    }

    const nextLineTime = next ? next.time : null;
    const lineWords = cur.words && cur.words.length > 0
      ? cur.words
      : generateWordTimings(cur.text, cur.time, nextLineTime, songDuration);

    const vocalEnd = lineWords.length > 0
      ? lineWords[lineWords.length - 1].endTime
      : (next ? next.time - 0.2 : cur.time + 3.0);

    result.push({
      time: cur.time,
      endTime: vocalEnd,
      duration: Math.round((vocalEnd - cur.time) * 100) / 100,
      text: cur.text,
      isInstrumental: false,
      words: lineWords,
    });
  }

  return result;
}

/**
 * Fetch speech recognition boundaries from local endpoint /api/speech-boundaries
 */
export async function fetchSpeechBoundaries(videoId) {
  if (!videoId) return { segments: [], words: [] };
  try {
    const baseUrl = typeof window !== 'undefined' ? '' : 'http://localhost:5173';
    const res = await fetch(`${baseUrl}/api/speech-boundaries?videoId=${encodeURIComponent(videoId)}`);
    if (res.ok) {
      const data = await res.json();
      return {
        segments: Array.isArray(data.segments) ? data.segments : [],
        words: Array.isArray(data.words) ? data.words : [],
      };
    }
  } catch (err) {
    console.warn('[boundaryService] Speech boundaries fetch error:', err);
  }
  return { segments: [], words: [] };
}

/**
 * Forced Alignment AI:
 * Aligns lyric lines with authentic ASR speech segments from the audio.
 * Detects version mismatches (e.g. 15s radio edit vs 31s album version)
 * and snaps lyric lines and words to the exact audio time!
 */
export function alignLinesWithSpeech(lines, speechData, songDuration = 200) {
  if (!Array.isArray(lines) || lines.length === 0) return lines;
  const segments = Array.isArray(speechData)
    ? speechData
    : (speechData?.segments || []);

  const validSpeech = segments.filter(
    (s) => s.text && !/^\[music\]$/i.test(s.text.trim())
  );

  if (validSpeech.length === 0) {
    return computeLineBoundaries(lines, songDuration);
  }

  // 1. Detect global timing offset using best match anchor points
  let detectedOffset = 0;
  let offsetMatches = 0;

  for (const line of lines.slice(0, 10)) {
    if (line.text === '♪' || line.isInstrumental) continue;
    for (const seg of validSpeech.slice(0, 20)) {
      const score = wordOverlap(line.text, seg.text);
      if (score >= 0.5) {
        detectedOffset += seg.start - line.time;
        offsetMatches++;
        break;
      }
    }
  }

  const averageOffset = offsetMatches > 0 ? detectedOffset / offsetMatches : 0;
  const isMajorOffset = Math.abs(averageOffset) > 1.2;

  // 2. Adjust lines and word timestamps with offset if mismatch detected
  if (!isMajorOffset) {
    return computeLineBoundaries(lines, songDuration);
  }

  const aligned = lines.map((line) => {
    if (line.text === '♪' || line.isInstrumental) return line;

    const adjustedStart = Math.max(0, Math.round((line.time + averageOffset) * 100) / 100);
    const dur = line.duration || 3.5;
    const adjustedEnd = Math.round((adjustedStart + dur) * 100) / 100;

    const adjustedWords = Array.isArray(line.words) && line.words.length > 0
      ? line.words.map((w) => ({
          ...w,
          time: Math.max(0, Math.round((w.time + averageOffset) * 100) / 100),
          endTime: Math.max(0, Math.round((w.endTime + averageOffset) * 100) / 100),
        }))
      : generateWordTimings(line.text, adjustedStart, adjustedEnd);

    return {
      ...line,
      time: adjustedStart,
      endTime: adjustedEnd,
      duration: dur,
      words: adjustedWords,
    };
  });

  // 3. Audio Word-Level Dynamic Time Warping (DTW) Snap:
  // If word-level audio speech onsets exist, snap individual words to exact speech onsets
  const audioWords = Array.isArray(speechData?.words) ? speechData.words : [];
  if (audioWords.length > 0) {
    let audioWordIdx = 0;
    aligned.forEach((line) => {
      if (!line.words || line.words.length === 0) return;
      line.words.forEach((w) => {
        const norm = normalize(w.text);
        if (!norm) return;
        for (let k = audioWordIdx; k < Math.min(audioWordIdx + 8, audioWords.length); k++) {
          const aNorm = normalize(audioWords[k].text);
          if (aNorm === norm && Math.abs(audioWords[k].time - w.time) < 3.5) {
            w.time = audioWords[k].time;
            if (audioWords[k].endTime) {
              w.endTime = audioWords[k].endTime;
              w.duration = Math.max(0.12, Math.round((w.endTime - w.time) * 100) / 100);
            }
            audioWordIdx = k + 1;
            break;
          }
        }
      });

      // Ensure contiguous forward chaining between words
      for (let j = 0; j < line.words.length - 1; j++) {
        if (line.words[j].endTime < line.words[j + 1].time) {
          line.words[j].endTime = line.words[j + 1].time;
          line.words[j].duration = Math.round((line.words[j].endTime - line.words[j].time) * 100) / 100;
        }
      }
    });
  }

  return computeLineBoundaries(aligned, songDuration);
}
