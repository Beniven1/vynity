import React, { useState, useEffect } from 'react';
import {
  X,
  Play,
  Pause,
  Trash2,
  Users,
  GripVertical,
  Link2,
  Dna,
  Headphones,
  Smartphone,
  Lock,
} from 'lucide-react';
import { useAudio, getAudioProgress } from '../context/AudioContext';
import { usePlaylists } from '../context/PlaylistContext';
import TrackMenu from './TrackMenu';
import JamQRCode from './JamQRCode';

export default function QueueDrawer({
  isOpen,
  onClose,
  isDocked = false,
  onNavigateArtist,
  isJamActive = false,
  setIsJamActive,
  activeJamRoom = null,
  setActiveJamRoom,
  deviceId: propDeviceId = null,
  userName: propUserName = null,
}) {
  const {
    currentTrack,
    isPlaying,
    togglePlay,
    tracks: libraryTracks,
    playbackContext,
    queue,
    queueHistory,
    playTrack,
    removeFromQueue,
    clearQueue,
    reorderQueue,
    reorderContextTracks,
  } = useAudio();
  const playlistContext = usePlaylists() || {};
  const showToast = typeof playlistContext.showToast === 'function' ? playlistContext.showToast : () => {};

  const [activeTab, setActiveTab] = useState('queue'); // 'queue' | 'history'
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [allowGuestControls, setAllowGuestControls] = useState(true);
  const [jamAudioMode, setJamAudioMode] = useState(() => {
    try {
      return localStorage.getItem('vynity_jam_audio_mode') || 'listen';
    } catch {
      return 'listen';
    }
  });
  const [jamSessionId, setJamSessionId] = useState(() => {
    try {
      return localStorage.getItem('vynity_active_jam_id') || '';
    } catch {
      return '';
    }
  });

  const deviceId =
    propDeviceId ||
    (typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_device_id') : 'dev_me');

  const userName =
    propUserName ||
    (typeof localStorage !== 'undefined' && localStorage.getItem('vynity_user_name')) ||
    'Guest';

  // Strict Host Determination: ONLY the device that created the jam is host
  const isHost = Boolean(activeJamRoom && activeJamRoom.hostDeviceId === deviceId);
  const hostName = activeJamRoom?.hostName || (isHost ? userName : 'Host');

  // Exact Spotify Jam Title: "Beniven's Jam" (or "Your Jam" if host is Guest)
  const jamTitle = isHost
    ? (userName !== 'Guest' ? `${userName}'s Jam` : 'Your Jam')
    : `${hostName}'s Jam`;

  useEffect(() => {
    if (activeJamRoom?.allowGuestControls !== undefined) {
      setAllowGuestControls(activeJamRoom.allowGuestControls);
    }
  }, [activeJamRoom?.allowGuestControls]);

  const [joinCodeInput, setJoinCodeInput] = useState('');

  const getJamShareUrl = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://vynity.app';
    return jamSessionId ? `${origin}/#jam=${jamSessionId}` : `${origin}/#jam`;
  };

  const handleCopyJamLink = () => {
    const link = getJamShareUrl();
    try {
      navigator.clipboard.writeText(link);
    } catch {}
    showToast('Jam link copied to clipboard');
  };

  const handleStartJam = async () => {
    const curProgress = getAudioProgress();
    const curTime = curProgress.currentTime || 0;
    try {
      const res = await fetch('/api/jam/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostDeviceId: deviceId,
          hostName: userName,
          currentTrack,
          isPlaying,
          currentTime: curTime,
          queue,
          contextTracks: playbackContext?.tracks || libraryTracks,
          contextName: playbackContext?.name,
          allowGuestControls,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setJamSessionId(data.jamId);
        if (data.session && setActiveJamRoom) {
          setActiveJamRoom(data.session);
        }
        try {
          localStorage.setItem('vynity_active_jam_id', data.jamId);
          localStorage.setItem('vynity_active_jam_is_host', 'true');
        } catch {}
        if (setIsJamActive) setIsJamActive(true);
        setShowInviteModal(true);
        showToast(`Started ${jamTitle}!`);
        return;
      }
    } catch {}

    const fallbackId = 'jam-' + Math.random().toString(36).substring(2, 8);
    setJamSessionId(fallbackId);
    if (setIsJamActive) setIsJamActive(true);
    setShowInviteModal(true);
    showToast(`Started ${jamTitle}!`);
  };

  const handleJoinCodeSubmit = async () => {
    let raw = joinCodeInput.trim();
    if (!raw) return;
    const match = raw.match(/jam(?:=|-)([a-zA-Z0-9_-]+)/);
    const resolvedId = match ? (raw.startsWith('jam-') ? raw : `jam-${match[1]}`) : (raw.startsWith('jam-') ? raw : `jam-${raw}`);

    try {
      const res = await fetch('/api/jam/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jamId: resolvedId,
          deviceId,
          userName,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.session) {
          if (setActiveJamRoom) setActiveJamRoom(data.session);
          setJamSessionId(data.session.id);
          if (setIsJamActive) setIsJamActive(true);
          try {
            localStorage.setItem('vynity_active_jam_id', data.session.id);
            localStorage.removeItem('vynity_active_jam_is_host');
          } catch {}
          setJoinCodeInput('');
          showToast(`Joined ${data.session.hostName || 'Host'}'s Jam!`);

          if (data.session.currentTrack) {
            const sTime = data.serverTime || Date.now();
            const offset = sTime - Date.now();
            const estNow = Date.now() + offset;
            let livePos = 0;
            if (data.session.isPlaying) {
              const startedAt = typeof data.session.startedAt === 'number'
                ? data.session.startedAt
                : (data.session.timestamp || estNow);
              livePos = Math.max(0, (estNow - startedAt) / 1000);
            } else {
              livePos = typeof data.session.position === 'number' ? data.session.position : 0;
            }
            playTrack(
              data.session.currentTrack,
              data.session.contextTracks || data.session.queue || [],
              data.session.contextName || `${data.session.hostName || 'Host'}'s Jam`,
              livePos,
              true
            );
          }
          return;
        }
      }
      showToast('Jam session not found');
    } catch {
      showToast('Failed to join Jam session');
    }
  };

  const handleEndJam = async () => {
    const idToEnd = jamSessionId || activeJamRoom?.id;
    if (idToEnd) {
      if (isHost) {
        fetch('/api/jam/end', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jamId: idToEnd, deviceId }),
        }).catch(() => {});
      } else {
        fetch('/api/jam/leave', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jamId: idToEnd, deviceId, userName }),
        }).catch(() => {});
      }
      try {
        localStorage.removeItem('vynity_active_jam_id');
        localStorage.removeItem('vynity_active_jam_is_host');
      } catch {}
      setJamSessionId('');
    }
    if (setIsJamActive) setIsJamActive(false);
    showToast(isHost ? 'Jam session ended' : 'Left the Jam session');
  };

  const handleToggleGuestControls = () => {
    if (!isHost) return;
    const nextVal = !allowGuestControls;
    setAllowGuestControls(nextVal);
    const jamId = jamSessionId || activeJamRoom?.id;
    if (jamId) {
      window.dispatchEvent(
        new CustomEvent('vynity_jam_action', {
          detail: {
            action: 'toggle-guest-controls',
            payload: { allowGuestControls: nextVal, deviceId },
          },
        })
      );
      showToast(nextVal ? 'Guest controls allowed' : 'Guest controls restricted (view-only)');
    }
  };

  const handleSwitchMode = (mode) => {
    setJamAudioMode(mode);
    try {
      localStorage.setItem('vynity_jam_audio_mode', mode);
    } catch {}
    const jamId = jamSessionId || activeJamRoom?.id;
    if (jamId) {
      fetch('/api/jam/toggle-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jamId, deviceId, mode }),
      }).catch(() => {});
    }
    window.dispatchEvent(
      new CustomEvent('vynity_jam_mode_changed', {
        detail: { mode },
      })
    );
    showToast(mode === 'listen' ? 'Audio playing on this device (Listen Along)' : 'Remote control mode (device muted)');
  };

  // Drag and drop reordering states
  const [draggedQueueIdx, setDraggedQueueIdx] = useState(null);
  const [dragOverQueueIdx, setDragOverQueueIdx] = useState(null);
  const [draggedCtxIdx, setDraggedCtxIdx] = useState(null);
  const [dragOverCtxIdx, setDragOverCtxIdx] = useState(null);

  if (!isOpen) return null;

  // Resolve authentic upcoming context tracks (from current album, playlist, or artist)
  const contextTracks =
    playbackContext?.tracks && playbackContext.tracks.length > 0
      ? playbackContext.tracks
      : [];

  const contextName =
    playbackContext?.name ||
    (playbackContext?.tracks &&
    playbackContext.tracks.length > 1 &&
    playbackContext.tracks.every((t) => t.album && t.album === currentTrack?.album)
      ? currentTrack?.album
      : null) ||
    (currentTrack?.artist ? `More by ${currentTrack.artist}` : 'Playback Context');

  const currentIdx = contextTracks.findIndex(
    (t) =>
      t.id === currentTrack?.id ||
      (t.title &&
        currentTrack?.title &&
        t.title.trim().toLowerCase() === currentTrack.title.trim().toLowerCase() &&
        t.artist &&
        currentTrack?.artist &&
        t.artist.trim().toLowerCase() === currentTrack.artist.trim().toLowerCase())
  );

  const nextFromContext =
    currentIdx >= 0
      ? contextTracks.slice(currentIdx + 1, currentIdx + 40)
      : contextTracks.slice(0, 25);

  // Queue drag handlers
  const handleQueueDragStart = (e, index) => {
    setDraggedQueueIdx(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleQueueDragOver = (e, index) => {
    e.preventDefault();
    if (draggedQueueIdx !== null && draggedQueueIdx !== index) {
      setDragOverQueueIdx(index);
    }
  };

  const handleQueueDrop = (e, index) => {
    e.preventDefault();
    if (draggedQueueIdx !== null && draggedQueueIdx !== index) {
      reorderQueue(draggedQueueIdx, index);
    }
    setDraggedQueueIdx(null);
    setDragOverQueueIdx(null);
  };

  // Context drag handlers
  const handleContextDragStart = (e, index) => {
    const actualIdx = (currentIdx >= 0 ? currentIdx + 1 : 0) + index;
    setDraggedCtxIdx(actualIdx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(actualIdx));
  };

  const handleContextDragOver = (e, index) => {
    e.preventDefault();
    const actualIdx = (currentIdx >= 0 ? currentIdx + 1 : 0) + index;
    if (draggedCtxIdx !== null && draggedCtxIdx !== actualIdx) {
      setDragOverCtxIdx(actualIdx);
    }
  };

  const handleContextDrop = (e, index) => {
    e.preventDefault();
    const actualIdx = (currentIdx >= 0 ? currentIdx + 1 : 0) + index;
    if (draggedCtxIdx !== null && draggedCtxIdx !== actualIdx) {
      if (reorderContextTracks) {
        reorderContextTracks(draggedCtxIdx, actualIdx);
      }
    }
    setDraggedCtxIdx(null);
    setDragOverCtxIdx(null);
  };

  const containerClasses = isDocked
    ? 'fixed inset-0 md:static md:w-80 lg:w-[360px] xl:w-[380px] flex-shrink-0 flex flex-col h-full bg-[#121212] rounded-none md:rounded-xl border-0 md:border border-white/[0.06] overflow-hidden select-none animate-fade-in shadow-xl z-[65] md:z-auto'
    : 'fixed inset-0 sm:inset-auto sm:top-[72px] sm:bottom-20 sm:right-2 w-full sm:w-96 h-full sm:h-auto bg-[#121212] rounded-none sm:rounded-xl border-0 sm:border border-white/[0.08] flex flex-col z-[65] text-white shadow-2xl animate-fade-in select-none overflow-hidden';

  return (
    <aside className={containerClasses} aria-label="Play Queue">
      {/* ── Top Header Tabs (Matching Spotify Image 2: Always Queue | Recently played | X) ── */}
      <div className="flex items-center justify-between px-5 pt-[calc(1rem+env(safe-area-inset-top,0px))] sm:pt-4 pb-3 flex-shrink-0 bg-[#121212] border-b border-white/[0.06]">
        <div className="flex items-center gap-6">
          <button
            onClick={() => setActiveTab('queue')}
            className={`text-sm font-bold transition-colors relative cursor-pointer pb-2 ${
              activeTab === 'queue' ? 'text-white' : 'text-[#a7a7a7] hover:text-white'
            }`}
          >
            Queue
            {activeTab === 'queue' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white rounded-full" />
            )}
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`text-sm font-bold transition-colors relative cursor-pointer pb-2 ${
              activeTab === 'history' ? 'text-white' : 'text-[#a7a7a7] hover:text-white'
            }`}
          >
            Recently played
            {activeTab === 'history' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white rounded-full" />
            )}
          </button>
        </div>

        <button
          onClick={onClose}
          className="p-2 sm:p-1 rounded-full text-[#a7a7a7] hover:text-white hover:bg-white/10 active:scale-90 transition-all cursor-pointer"
          title="Close queue"
        >
          <X className="w-5 h-5 sm:w-4 sm:h-4" />
        </button>
      </div>

      {/* ── Scrollable Body Content ── */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] sm:pb-6 scrollbar-thin">
        {activeTab === 'queue' ? (
          <>
            {/* ── Spotify-Authentic Jam Bar (Matching Image 2) ── */}
            {isJamActive && (
              <div className="pb-3.5 mb-2 border-b border-white/[0.08]">
                <div className="flex items-center justify-between gap-3 mb-2.5">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight truncate">
                    {jamTitle}
                  </h2>

                  {/* Overlapping member avatars next to Invite and End buttons */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <div className="flex items-center -space-x-2 mr-1">
                      {(activeJamRoom?.members && activeJamRoom.members.length > 0
                        ? activeJamRoom.members
                        : [{ name: hostName, isHost: true }]
                      ).slice(0, 3).map((m, i) => (
                        <div
                          key={m.deviceId || m.name + i}
                          className="w-7 h-7 rounded-full bg-neutral-700 border-2 border-[#121212] flex items-center justify-center text-[10px] font-bold text-white shadow-sm overflow-hidden select-none"
                          title={`${m.name}${m.isHost ? ' (Host)' : ''}${m.deviceId === deviceId ? ' (You)' : ''}`}
                        >
                          {m.avatarUrl ? (
                            <img src={m.avatarUrl} alt={m.name} className="w-full h-full object-cover" />
                          ) : (
                            <span>{(m.name || 'G')[0].toUpperCase()}</span>
                          )}
                        </div>
                      ))}
                      {(activeJamRoom?.members?.length || 0) > 3 && (
                        <div className="w-7 h-7 rounded-full bg-neutral-800 border-2 border-[#121212] flex items-center justify-center text-[10px] font-bold text-neutral-400">
                          +{activeJamRoom.members.length - 3}
                        </div>
                      )}
                    </div>

                    <button
                      onClick={() => setShowInviteModal(true)}
                      className="px-3.5 py-1 rounded-full border border-white/20 hover:border-white text-xs font-bold text-white transition-all hover:scale-105 active:scale-95 cursor-pointer"
                    >
                      Invite
                    </button>
                    <button
                      onClick={handleEndJam}
                      className="px-3.5 py-1 rounded-full border border-white/20 hover:border-white text-xs font-bold text-white transition-all hover:scale-105 active:scale-95 cursor-pointer"
                    >
                      {isHost ? 'End' : 'Leave'}
                    </button>
                  </div>
                </div>

                {/* Role & Sync Status */}
                <div className="flex items-center justify-between text-[11px] pt-1">
                  <span className={`px-2 py-0.5 rounded-full font-semibold ${
                    isHost ? 'bg-[#1ed760]/15 text-[#1ed760]' : 'bg-white/10 text-neutral-300'
                  }`}>
                    {isHost ? 'Host' : 'Guest'}
                  </span>
                  <span className="flex items-center gap-1.5 text-neutral-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#1ed760]" />
                    Synced
                  </span>
                </div>

                {/* Spotify-style "Let others change what's playing" toggle */}
                {isHost ? (
                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <span className="text-neutral-300 font-medium text-xs">Let others change what's playing</span>
                    <button
                      onClick={handleToggleGuestControls}
                      className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer flex-shrink-0 ${
                        allowGuestControls ? 'bg-[#1ed760]' : 'bg-neutral-600'
                      }`}
                      aria-label="Toggle guest controls"
                    >
                      <span
                        className={`block w-3.5 h-3.5 rounded-full bg-black transition-transform ${
                          allowGuestControls ? 'translate-x-4' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-neutral-400 pt-0.5">
                    {allowGuestControls ? (
                      <span className="text-[#1ed760] font-medium flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#1ed760]" />
                        Shared controls enabled
                      </span>
                    ) : (
                      <span className="text-neutral-400 flex items-center gap-1.5">
                        <Lock className="w-3 h-3" />
                        Controls locked by host
                      </span>
                    )}
                  </div>
                )}

                {/* Participant / Device Audio Output Mode */}
                <div className="flex items-center justify-between text-xs pt-2 mt-2 border-t border-white/5">
                  <span className="text-neutral-400 font-medium text-[11px]">Audio output</span>
                  <div className="flex items-center bg-[#1c1c1c] rounded-full p-0.5 border border-white/10">
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('listen')}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        jamAudioMode === 'listen' ? 'bg-white text-black shadow-sm' : 'text-neutral-400 hover:text-white'
                      }`}
                      title="Audio plays in sync on this device"
                    >
                      <Headphones className="w-3 h-3" />
                      <span>Listen Along</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMode('remote')}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        jamAudioMode === 'remote' ? 'bg-white text-black shadow-sm' : 'text-neutral-400 hover:text-white'
                      }`}
                      title="Audio muted on this device (use as remote control for party speakers)"
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>Remote</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── 1. Now Playing ── */}
            <div>
              <h3 className="text-sm font-bold text-white mb-2 tracking-tight">
                Now playing
              </h3>

              {currentTrack ? (
                <div className="group relative flex items-center justify-between p-1.5 -mx-1.5 rounded-md hover:bg-white/10 transition-colors cursor-pointer">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* 40x40 Artwork with hover Play/Pause overlay */}
                    <div
                      onClick={() => {
                        if (isJamActive && !isHost && !allowGuestControls) {
                          showToast(`Only ${hostName} can change playback (controls locked)`);
                          return;
                        }
                        togglePlay();
                      }}
                      className="relative w-10 h-10 rounded-sm overflow-hidden flex-shrink-0 bg-neutral-900 shadow-sm"
                    >
                      <img
                        src={currentTrack.cover}
                        alt={currentTrack.title}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        {isPlaying ? (
                          <Pause className="w-4 h-4 fill-white text-white" />
                        ) : (
                          <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                        )}
                      </div>
                    </div>

                    {/* Solid White Title & Explicit + Artist Subtitle */}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-white truncate hover:underline leading-tight">
                        {currentTrack.title}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-[#a7a7a7] mt-0.5 truncate">
                        <span className="inline-flex items-center justify-center px-1 py-0 text-[9px] font-bold bg-[#3e3e3e] text-white/80 rounded-[2px] leading-tight flex-shrink-0">
                          E
                        </span>
                        <span
                          onClick={(e) => {
                            if (onNavigateArtist) {
                              e.stopPropagation();
                              onNavigateArtist(currentTrack.artist, currentTrack.artistId);
                            }
                          }}
                          className="hover:text-white hover:underline truncate"
                        >
                          {currentTrack.artist}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 3-dots Menu on hover */}
                  <div className="opacity-0 group-hover:opacity-100 flex items-center flex-shrink-0">
                    <TrackMenu
                      track={currentTrack}
                      onNavigateArtist={onNavigateArtist}
                      align="right"
                    />
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#a7a7a7] py-2 italic">
                  No track currently playing
                </div>
              )}
            </div>

            {/* If not in a Jam, show quick Start Jam prompt + Join input */}
            {!isJamActive && (
              <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/[0.06] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white">Start a Jam</p>
                    <p className="text-[11px] text-neutral-400 truncate">Listen in real time with friends</p>
                  </div>
                  <button
                    onClick={handleStartJam}
                    className="px-3.5 py-1.5 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold transition-transform hover:scale-105 active:scale-95 shadow-sm cursor-pointer flex-shrink-0"
                  >
                    Start
                  </button>
                </div>

                <div className="pt-2 border-t border-white/[0.06] flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Enter Jam code or link..."
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleJoinCodeSubmit();
                    }}
                    className="flex-1 min-w-0 bg-black/40 border border-white/10 rounded-full px-3 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                  />
                  <button
                    onClick={handleJoinCodeSubmit}
                    disabled={!joinCodeInput.trim()}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold text-white transition-colors cursor-pointer flex-shrink-0"
                  >
                    Join
                  </button>
                </div>
              </div>
            )}

            {/* ── 2. Next in Queue (Manually added tracks) ── */}
            {queue.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-bold text-white tracking-tight">
                    Next in queue
                  </h3>

                  <button
                    onClick={() => {
                      if (isJamActive && !isHost && !allowGuestControls) {
                        showToast(`Only ${hostName} can clear the queue (controls locked)`);
                        return;
                      }
                      clearQueue();
                    }}
                    className="text-xs font-bold text-[#a7a7a7] hover:text-white transition-colors cursor-pointer"
                  >
                    Clear queue
                  </button>
                </div>

                <div className="space-y-0.5">
                  {queue.map((track, idx) => (
                    <div
                      key={`queue-${track.id}-${idx}`}
                      draggable={!isJamActive || isHost || allowGuestControls}
                      onDragStart={(e) => {
                        if (isJamActive && !isHost && !allowGuestControls) return;
                        handleQueueDragStart(e, idx);
                      }}
                      onDragOver={(e) => {
                        if (isJamActive && !isHost && !allowGuestControls) return;
                        handleQueueDragOver(e, idx);
                      }}
                      onDrop={(e) => {
                        if (isJamActive && !isHost && !allowGuestControls) return;
                        handleQueueDrop(e, idx);
                      }}
                      onDragEnd={() => {
                        setDraggedQueueIdx(null);
                        setDragOverQueueIdx(null);
                      }}
                      className={`group flex items-center justify-between p-1.5 -mx-1.5 rounded-md hover:bg-white/10 transition-all select-none ${
                        draggedQueueIdx === idx ? 'opacity-30 scale-[0.98]' : ''
                      } ${
                        dragOverQueueIdx === idx ? 'border-t-2 border-white bg-white/[0.08]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 cursor-grab active:cursor-grabbing">
                        <GripVertical className="w-3.5 h-3.5 text-neutral-500 opacity-0 group-hover:opacity-100 flex-shrink-0 transition-opacity" />
                        <div
                          onClick={() => {
                            if (isJamActive && !isHost && !allowGuestControls) {
                              showToast(`Only ${hostName} can change what's playing (controls locked)`);
                              return;
                            }
                            playTrack(track);
                          }}
                          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="relative w-10 h-10 rounded-sm overflow-hidden flex-shrink-0 bg-neutral-900">
                            <img
                              src={track.cover}
                              alt={track.title}
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-white truncate leading-snug group-hover:text-white">
                              {track.title}
                            </p>
                            <div className="flex items-center gap-1.5 text-xs text-[#a7a7a7] mt-0.5 truncate">
                              <span className="inline-flex items-center justify-center px-1 py-0 text-[9px] font-bold bg-[#3e3e3e] text-white/80 rounded-[2px] leading-tight flex-shrink-0">
                                E
                              </span>
                              <span className="truncate hover:text-white">
                                {track.artist}
                              </span>
                            </div>
                            {track.queuedBy?.handle && (
                              <div className="flex items-center gap-1 text-[10px] text-neutral-400 mt-1 truncate">
                                {track.queuedBy.avatarUrl ? (
                                  <img src={track.queuedBy.avatarUrl} alt="" className="w-3.5 h-3.5 rounded-full object-cover flex-shrink-0" />
                                ) : (
                                  <span className="w-3.5 h-3.5 rounded-full bg-white/20 text-[8px] font-bold text-white flex items-center justify-center flex-shrink-0">
                                    {(track.queuedBy.handle || 'U')[0].toUpperCase()}
                                  </span>
                                )}
                                <span className="truncate">Added by @{track.queuedBy.handle}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 flex-shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isJamActive && !isHost && !allowGuestControls) {
                              showToast(`Only ${hostName} can modify the queue (controls locked)`);
                              return;
                            }
                            removeFromQueue(idx);
                            if (isJamActive) {
                              window.dispatchEvent(
                                new CustomEvent('vynity_jam_action', {
                                  detail: {
                                    action: 'remove-from-queue',
                                    payload: { index: idx },
                                  },
                                })
                              );
                            }
                          }}
                          className="p-1.5 rounded-full text-[#a7a7a7] hover:text-rose-400 hover:bg-white/10 transition-colors cursor-pointer"
                          title="Remove from queue"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <TrackMenu
                          track={track}
                          onNavigateArtist={onNavigateArtist}
                          align="right"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── 3. Next From Context (DNA Stream) ── */}
            {contextName?.includes('DNA') ? (
              <div className="py-6 px-4 rounded-xl bg-white/[0.02] border border-white/5 text-center space-y-1.5 mt-4 select-none">
                <Dna className="w-5 h-5 text-neutral-400 mx-auto" />
                <p className="text-xs font-bold text-white">DNA</p>
                <p className="text-[11px] text-neutral-400">
                  Songs adapt live to your taste.
                </p>
              </div>
            ) : nextFromContext.length > 0 ? (
              <div>
                <h3 className="text-sm font-bold text-white mb-2 mt-4 tracking-tight">
                  Next from: {contextName}
                </h3>

                <div className="space-y-0.5">
                  {nextFromContext.map((track, idx) => {
                    const actualIdx = (currentIdx >= 0 ? currentIdx + 1 : 0) + idx;
                    const isDragging = draggedCtxIdx === actualIdx;
                    const isDragOver = dragOverCtxIdx === actualIdx;

                    return (
                      <div
                        key={`context-${track.id}-${idx}`}
                        draggable={true}
                        onDragStart={(e) => handleContextDragStart(e, idx)}
                        onDragOver={(e) => handleContextDragOver(e, idx)}
                        onDrop={(e) => handleContextDrop(e, idx)}
                        onDragEnd={() => {
                          setDraggedCtxIdx(null);
                          setDragOverCtxIdx(null);
                        }}
                        className={`group flex items-center justify-between p-1.5 -mx-1.5 rounded-md hover:bg-white/10 transition-all select-none ${
                          isDragging ? 'opacity-30 scale-[0.98]' : ''
                        } ${
                          isDragOver ? 'border-t-2 border-white bg-white/[0.08]' : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1 cursor-grab active:cursor-grabbing">
                          <GripVertical className="w-3.5 h-3.5 text-neutral-500 opacity-0 group-hover:opacity-100 flex-shrink-0 transition-opacity" />
                          <div
                            onClick={() =>
                              playTrack(track, contextTracks, contextName)
                            }
                            className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                          >
                            {/* 40x40 Thumbnail with hover Play Overlay (Matching Screenshot 3) */}
                            <div className="relative w-10 h-10 rounded-sm overflow-hidden flex-shrink-0 bg-neutral-900">
                              <img
                                src={track.cover}
                                alt={track.title}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                              </div>
                            </div>

                            {/* Title & [E] + Artist */}
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-white truncate leading-snug group-hover:text-white">
                                {track.title}
                              </p>
                              <div className="flex items-center gap-1.5 text-xs text-[#a7a7a7] mt-0.5 truncate">
                                <span className="inline-flex items-center justify-center px-1 py-0 text-[9px] font-bold bg-[#3e3e3e] text-white/80 rounded-[2px] leading-tight flex-shrink-0">
                                  E
                                </span>
                                <span className="truncate hover:text-white">
                                  {track.artist}
                                </span>
                              </div>
                              {track.queuedBy?.handle && (
                                <div className="flex items-center gap-1 text-[10px] text-neutral-400 mt-1 truncate">
                                  {track.queuedBy.avatarUrl ? (
                                    <img src={track.queuedBy.avatarUrl} alt="" className="w-3.5 h-3.5 rounded-full object-cover flex-shrink-0" />
                                  ) : (
                                    <span className="w-3.5 h-3.5 rounded-full bg-white/20 text-[8px] font-bold text-white flex items-center justify-center flex-shrink-0">
                                      {(track.queuedBy.handle || 'U')[0].toUpperCase()}
                                    </span>
                                  )}
                                  <span className="truncate">Added by @{track.queuedBy.handle}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* 3-dots Menu on hover (Matching Screenshot 3) */}
                        <div className="opacity-0 group-hover:opacity-100 flex items-center flex-shrink-0">
                          <TrackMenu
                            track={track}
                            onNavigateArtist={onNavigateArtist}
                            align="right"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        ) : (
          /* ── Recently Played Tab (Matching Screenshot 2) ── */
          <div>
            <h3 className="text-sm font-bold text-white mb-2 tracking-tight">
              Recently played
            </h3>

            {queueHistory.length === 0 ? (
              <div className="text-xs text-[#a7a7a7] py-6 italic text-center">
                No recently played tracks
              </div>
            ) : (
              <div className="space-y-0.5">
                {queueHistory.map((track, idx) => (
                  <div
                    key={`history-${track.id}-${idx}`}
                    onClick={() => playTrack(track, queueHistory, 'Recently played')}
                    className="group flex items-center justify-between p-1.5 -mx-1.5 rounded-md hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="relative w-10 h-10 rounded-sm overflow-hidden flex-shrink-0 bg-neutral-900">
                        <img
                          src={track.cover}
                          alt={track.title}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate leading-snug group-hover:text-white">
                          {track.title}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-[#a7a7a7] mt-0.5 truncate">
                          <span className="inline-flex items-center justify-center px-1 py-0 text-[9px] font-bold bg-[#3e3e3e] text-white/80 rounded-[2px] leading-tight flex-shrink-0">
                            E
                          </span>
                          <span className="truncate hover:text-white">
                            {track.artist}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="opacity-0 group-hover:opacity-100 flex items-center flex-shrink-0">
                      <TrackMenu
                        track={track}
                        onNavigateArtist={onNavigateArtist}
                        align="right"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Sleek Spotify-Style Invite Dialog / Modal ── */}
      {showInviteModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-sm rounded-2xl bg-[#242424] p-6 text-white shadow-2xl border border-white/10 select-none">
            <button
              onClick={() => setShowInviteModal(false)}
              className="absolute top-4 right-4 p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <h3 className="text-lg font-extrabold text-white">Invite friends to your Jam</h3>
            <p className="text-xs text-neutral-400 mt-1 mb-5">
              Scan the QR code with a phone camera or share the link to sync in real time.
            </p>

            <div className="flex flex-col items-center justify-center gap-4 py-2">
              <div className="p-3 bg-white rounded-xl shadow-lg">
                <JamQRCode jamId={jamSessionId || activeJamRoom?.id} size={150} />
              </div>

              <button
                onClick={handleCopyJamLink}
                className="w-full flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white text-black hover:bg-neutral-200 text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer mt-2"
              >
                <Link2 className="w-4 h-4 stroke-[2.5]" />
                <span>Copy Jam Link</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
