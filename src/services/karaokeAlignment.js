function normalizeWord(w) {
  return (w || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function alignLyricLineToSpeechWords(lineText, lineStartTime, lineEndTime, speechWords) {
  const lyricWords = lineText.split(/\s+/).filter(Boolean);
  if (lyricWords.length === 0) return [];

  // Filter speech words in a plausible window around lineStartTime - 3s to lineEndTime + 3s
  const candidateWords = speechWords.filter(
    sw => sw.time >= lineStartTime - 4.0 && sw.time <= lineEndTime + 4.0
  );

  let lastUsedIdx = -1;
  const resultWords = [];

  for (let i = 0; i < lyricWords.length; i++) {
    const lWord = lyricWords[i];
    const normL = normalizeWord(lWord);

    // Look for matching speech word monotonically after lastUsedIdx
    let matchIdx = -1;
    for (let j = lastUsedIdx + 1; j < candidateWords.length; j++) {
      const normS = normalizeWord(candidateWords[j].text);
      if (normL === normS || normS.includes(normL) || normL.includes(normS)) {
        matchIdx = j;
        break;
      }
    }

    if (matchIdx !== -1) {
      lastUsedIdx = matchIdx;
      const matched = candidateWords[matchIdx];
      resultWords.push({
        text: lWord,
        time: matched.time,
        endTime: matched.endTime,
        duration: Math.round((matched.endTime - matched.time) * 100) / 100,
        isExactMatch: true,
      });
    } else {
      // Unmatched word: will interpolate
      resultWords.push({
        text: lWord,
        time: null,
        endTime: null,
        duration: null,
        isExactMatch: false,
      });
    }
  }

  // Interpolate any unmatched words between matched anchor points
  let curStart = lineStartTime;
  for (let i = 0; i < resultWords.length; i++) {
    if (resultWords[i].time === null) {
      // Find next matched word
      let nextMatchedTime = lineEndTime;
      let count = 0;
      for (let k = i; k < resultWords.length; k++) {
        if (resultWords[k].time !== null) {
          nextMatchedTime = resultWords[k].time;
          break;
        }
        count++;
      }

      const availableSpan = Math.max(0.4 * count, nextMatchedTime - curStart);
      const step = availableSpan / count;

      for (let k = 0; k < count; k++) {
        const wStart = Math.round((curStart + k * step) * 100) / 100;
        const wEnd = Math.round((wStart + step) * 100) / 100;
        resultWords[i + k].time = wStart;
        resultWords[i + k].endTime = wEnd;
        resultWords[i + k].duration = Math.round(step * 100) / 100;
      }

      i += count - 1;
      curStart = nextMatchedTime;
    } else {
      curStart = resultWords[i].endTime;
    }
  }

  return resultWords;
}
