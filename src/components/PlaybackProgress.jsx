import React, { useState, useEffect, useRef, memo } from 'react';
import { subscribeAudioProgress, useAudio } from '../context/AudioContext';
import { formatTime } from '../utils/formatTime';

const PlaybackProgress = memo(function PlaybackProgress({ accentColor = '#ffffff' }) {
  const { seekAudio, setScrubbing, duration: initialDuration } = useAudio();
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration || 0);
  const [isHovered, setIsHovered] = useState(false);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    // Zero-overhead subscription directly to playback ticks
    const unsubscribe = subscribeAudioProgress((currentTime, trackDuration, isSeeking) => {
      if (!isDraggingRef.current && !isSeeking) {
        setTime(currentTime);
      }
      if (trackDuration && trackDuration > 0) {
        setDuration((prev) => (Math.abs(prev - trackDuration) > 1 ? trackDuration : prev));
      }
    });
    return unsubscribe;
  }, []);

  const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0;

  const handleStartSeek = () => {
    isDraggingRef.current = true;
    setScrubbing(true, time);
  };

  const handleSeekChange = (e) => {
    const val = parseFloat(e.target.value);
    setTime(val);
    setScrubbing(true, val);
  };

  const handleSeekCommit = (e) => {
    const val = parseFloat(e.target.value);
    isDraggingRef.current = false;
    seekAudio(val);
  };

  return (
    <div
      className="range-group w-full flex items-center gap-2 select-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <span className="text-[11px] font-mono text-neutral-400 tabular-nums w-8 text-right flex-shrink-0">
        {formatTime(time)}
      </span>

      <div className="relative flex-1 flex items-center cursor-pointer min-w-0">
        {/* Track bar */}
        <div className="relative w-full h-1 rounded-full bg-white/10 overflow-hidden pointer-events-none">
          <div
            className="h-full rounded-full transition-all duration-75"
            style={{
              width: `${progressPercent}%`,
              backgroundColor: isHovered ? '#ffffff' : accentColor,
            }}
          />
        </div>

        {/* Real scrubber input */}
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.1}
          value={time}
          onMouseDown={handleStartSeek}
          onTouchStart={handleStartSeek}
          onChange={handleSeekChange}
          onMouseUp={handleSeekCommit}
          onTouchEnd={handleSeekCommit}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          title="Seek playback"
        />
      </div>

      <span className="text-[11px] font-mono text-neutral-400 tabular-nums w-8 text-left flex-shrink-0">
        {formatTime(duration)}
      </span>
    </div>
  );
});

export default PlaybackProgress;
