import React, { useState, useEffect } from 'react';
import {
  ExternalLink,
  User,
  LogOut,
  Mic2,
} from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { useAuth } from '../context/AuthContext';
import JamQRCode from './JamQRCode';

function safeGetItem(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const val = localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

function safeSetItem(key, val) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(val));
    }
  } catch {}
}

function SpotifyToggle({ checked, onChange, id }) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center cursor-pointer flex-shrink-0 ${
        checked ? 'bg-white' : 'bg-[#535353] hover:bg-[#666666]'
      }`}
    >
      <div
        className={`bg-black w-5 h-5 rounded-full shadow-md transform transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export default function SettingsView({ onNavigate }) {
  const playlistContext = usePlaylists() || {};
  const showToast = typeof playlistContext.showToast === 'function' ? playlistContext.showToast : () => {};
  const { user, openAuthModal, logout, deleteAccount } = useAuth();

  // 1. Account name (Permanent handle)
  const userName = user ? `@${user.username}` : 'Guest';

  // Account Customization State
  const [isEditingAccount, setIsEditingAccount] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  useEffect(() => {
    if (user) {
      setEditUsername(user.username || '');
    }
  }, [user]);

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (isSavingAccount) return;
    let cleanHandle = editUsername;
    if (cleanHandle.startsWith('@')) cleanHandle = cleanHandle.slice(1);
    if (cleanHandle.length < 1 || cleanHandle.length > 24) {
      showToast('Handle must be between 1 and 24 characters');
      return;
    }
    setIsSavingAccount(true);
    try {
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;
      const res = await fetch('/api/user/update-profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token || ''}`,
        },
        body: JSON.stringify({
          displayName: cleanHandle,
          username: cleanHandle,
          password: newPassword.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Handle updated to @' + cleanHandle);
        setIsEditingAccount(false);
        setNewPassword('');
        if (data.user && typeof localStorage !== 'undefined') {
          localStorage.setItem('vynity_auth_user', JSON.stringify(data.user));
          setTimeout(() => window.location.reload(), 600);
        }
      } else {
        showToast(data.error || 'Failed to update handle');
      }
    } catch {
      showToast('Network error updating handle');
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handleDeleteAccount = async () => {
    setIsDeletingAccount(true);
    try {
      await deleteAccount();
      setShowDeleteConfirm(false);
      showToast('Your account has been permanently deleted');
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      showToast(err.message || 'Failed to delete account');
      setIsDeletingAccount(false);
    }
  };

  // 2. Privacy Settings
  const [privateSession, setPrivateSession] = useState(() => {
    return safeGetItem('vynity_private_session', 'false') === 'true';
  });
  const [personalizeHistory, setPersonalizeHistory] = useState(() => {
    return safeGetItem('vynity_personalize_history', 'false') === 'true';
  });

  // 3. Autoplay
  const [autoplay, setAutoplay] = useState(() => {
    return safeGetItem('vynity_autoplay', 'true') === 'true';
  });

  // 4. Playback: Crossfade (Single on/off toggle, no slider)
  const [crossfadeEnabled, setCrossfadeEnabled] = useState(() => {
    return safeGetItem('vynity_crossfade_enabled', 'true') === 'true';
  });
  const [preCacheEnabled, setPreCacheEnabled] = useState(() => {
    return safeGetItem('vynity_precache_enabled', 'true') === 'true';
  });
  const [audioNormalization, setAudioNormalization] = useState(() => {
    return safeGetItem('vynity_audio_normalization', 'true') === 'true';
  });
  const [soundEffectsEnabled, setSoundEffectsEnabled] = useState(() => {
    return safeGetItem('vynity_sound_effects', 'true') === 'true';
  });
  const [backgroundAudio, setBackgroundAudio] = useState(() => {
    return safeGetItem('vynity_background_audio', 'true') === 'true';
  });

  // 5. Lyrics
  const [lyricsAutoscroll, setLyricsAutoscroll] = useState(() => {
    return safeGetItem('vynity_lyrics_autoscroll', 'true') === 'true';
  });
  const [karaokeSync, setKaraokeSync] = useState(() => {
    return safeGetItem('vynity_karaoke_sync', 'true') === 'true';
  });

  // 6. Storage calculation
  const [cacheInfo, setCacheInfo] = useState({ count: 0, sizeLabel: 'Calculating...' });

  const refreshStorageStats = async () => {
    try {
      let count = 0;
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        for (const name of names) {
          const cache = await caches.open(name);
          const keys = await cache.keys();
          count += keys.length;
        }
      }
      let sizeLabel = '0 MB';
      if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        const bytes = est.usage || 0;
        sizeLabel = bytes >= 1024 * 1024
          ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(0, Math.round(bytes / 1024))} KB`;
      }
      setCacheInfo({ count, sizeLabel });
    } catch {
      setCacheInfo({ count: 0, sizeLabel: 'Unavailable' });
    }
  };

  useEffect(() => {
    refreshStorageStats();
  }, []);

  useEffect(() => {
    safeSetItem('vynity_private_session', String(privateSession));
  }, [privateSession]);

  useEffect(() => {
    safeSetItem('vynity_personalize_history', String(personalizeHistory));
  }, [personalizeHistory]);

  useEffect(() => {
    safeSetItem('vynity_autoplay', String(autoplay));
  }, [autoplay]);

  useEffect(() => {
    safeSetItem('vynity_crossfade_enabled', String(crossfadeEnabled));
    safeSetItem('vynity_crossfade_secs', crossfadeEnabled ? '3' : '0');
  }, [crossfadeEnabled]);

  useEffect(() => {
    safeSetItem('vynity_precache_enabled', String(preCacheEnabled));
  }, [preCacheEnabled]);

  useEffect(() => {
    safeSetItem('vynity_audio_normalization', String(audioNormalization));
  }, [audioNormalization]);

  useEffect(() => {
    safeSetItem('vynity_sound_effects', String(soundEffectsEnabled));
  }, [soundEffectsEnabled]);

  useEffect(() => {
    safeSetItem('vynity_background_audio', String(backgroundAudio));
  }, [backgroundAudio]);

  useEffect(() => {
    safeSetItem('vynity_lyrics_autoscroll', String(lyricsAutoscroll));
  }, [lyricsAutoscroll]);

  useEffect(() => {
    safeSetItem('vynity_karaoke_sync', String(karaokeSync));
  }, [karaokeSync]);

  const handleClearCache = async () => {
    try {
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      setCacheSize('0.0 MB');
      showToast('Cache cleared successfully');
    } catch {
      setCacheSize('0.0 MB');
      showToast('Cache cleared');
    }
  };

  return (
    <div className="text-white select-none pb-32 px-4 sm:px-8 py-6 max-w-2xl mx-auto space-y-7 animate-fade-in">
      
      {/* ── Top Header ── */}
      <div className="flex items-center justify-between border-b border-white/[0.08] pb-5">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Settings
        </h1>
      </div>

      {/* ── Section: Account ── */}
      <section className="space-y-4">
        <h2 className="text-sm font-bold text-white tracking-tight">Account</h2>
        
        {user ? (
          /* Authenticated User Account */
          <div className="space-y-3">
            <div className="flex items-center justify-between py-2 border-b border-white/[0.04]">
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white font-bold text-sm flex-shrink-0"
                  style={{ backgroundColor: user.avatarColor || '#10b981' }}
                >
                  {user.avatarUrl ? (
                    <img src={user.avatarUrl} alt={user.username} className="w-full h-full object-cover" />
                  ) : (
                    (user.username || 'U')[0].toUpperCase()
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm text-neutral-200 font-bold">{user.displayName || user.username}</p>
                    <span className="text-xs text-neutral-400">@{user.username}</span>
                  </div>
                  <p className="text-xs text-neutral-500 mt-0.5">Vynity Cloud Profile</p>
                </div>
              </div>
              <button
                onClick={() => setIsEditingAccount((prev) => !prev)}
                className="px-3 py-1 rounded-full border border-white/20 hover:border-white text-xs font-semibold text-white hover:bg-white/10 transition-all cursor-pointer"
              >
                {isEditingAccount ? 'Close' : 'Edit Info'}
              </button>
            </div>

            {/* Inline Handle & Password Customizer */}
            {isEditingAccount && (
              <form onSubmit={handleSaveAccount} className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-4 animate-fade-in my-2">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-300">Your Handle (@)</label>
                  <div className="flex items-center bg-[#1e1e1e] border border-white/10 rounded-lg px-3 py-2">
                    <span className="text-xs text-neutral-500 mr-1 font-bold">@</span>
                    <input
                      type="text"
                      required
                      value={editUsername}
                      onChange={(e) => {
                        let v = e.target.value;
                        if (v.startsWith('@')) v = v.slice(1);
                        setEditUsername(v);
                      }}
                      placeholder="choose your handle"
                      maxLength={24}
                      className="w-full bg-transparent text-xs text-white focus:outline-none font-medium"
                    />
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    1–24 characters • letters, numbers, spaces, and emojis supported (e.g. @Ben 🎧).
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-neutral-300">Set Account Password</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Leave blank to keep current password"
                    className="w-full bg-[#1e1e1e] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white/40"
                  />
                  <p className="text-[11px] text-neutral-500">Allows you to sign in with your handle and password anytime without Spotify.</p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingAccount(false)}
                    className="px-3.5 py-1.5 rounded-full text-xs font-bold text-neutral-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingAccount}
                    className="px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold hover:scale-105 active:scale-95 transition-all shadow cursor-pointer disabled:opacity-50"
                  >
                    {isSavingAccount ? 'Saving...' : 'Save Handle'}
                  </button>
                </div>
              </form>
            )}

            {/* Account Status & Log Out */}
            <div className="flex items-center justify-between py-2 border-b border-white/[0.04]">
              <div>
                <p className="text-sm text-neutral-300 font-medium">Session</p>
                <p className="text-xs text-neutral-500 mt-0.5">Logged in as @{user.username}</p>
              </div>
              <button
                onClick={() => {
                  logout();
                  showToast('Logged out of Vynity');
                }}
                className="px-4 py-1.5 rounded-full border border-white/20 hover:border-white text-xs font-bold text-white hover:bg-white/10 transition-all cursor-pointer flex items-center gap-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log out</span>
              </button>
            </div>

            {/* Danger Zone: Delete Account */}
            <div className="pt-2">
              {!showDeleteConfirm ? (
                <div className="flex items-center justify-between py-2 border-b border-white/[0.04]">
                  <div>
                    <p className="text-sm text-red-400 font-medium">Danger Zone</p>
                    <p className="text-xs text-neutral-500 mt-0.5">Permanently delete your account and all saved library data</p>
                  </div>
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    className="px-3.5 py-1.5 rounded-full border border-red-500/30 hover:border-red-500 text-xs font-bold text-red-400 hover:bg-red-500/10 transition-all cursor-pointer"
                  >
                    Delete Account
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-red-950/40 border border-red-500/30 space-y-3 my-2 animate-scale-up">
                  <p className="text-sm font-bold text-red-400">Permanently delete your account?</p>
                  <p className="text-xs text-neutral-300 leading-relaxed">
                    This will delete all playlists, liked songs, followed artists, and profile history permanently from the Vynity server. This action cannot be reversed.
                  </p>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className="px-4 py-1.5 rounded-full bg-white/10 text-xs font-bold text-neutral-300 hover:text-white transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteAccount}
                      disabled={isDeletingAccount}
                      className="px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold text-white shadow-md active:scale-95 transition-all"
                    >
                      {isDeletingAccount ? 'Deleting...' : 'Confirm Account Deletion'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Guest Profile Prompt */
          <div className="flex items-center justify-between py-3.5 px-4 rounded-lg bg-[#181818] border border-white/5 gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#282828] flex items-center justify-center text-neutral-400 flex-shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white truncate">Guest</p>
                <p className="text-xs text-neutral-400 truncate">
                  Sign in to sync your library across devices
                </p>
              </div>
            </div>
            <button
              onClick={() => openAuthModal('login')}
              className="px-4 py-1.5 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold transition-all hover:scale-105 active:scale-95 cursor-pointer shadow flex-shrink-0"
            >
              Sign in
            </button>
          </div>
        )}
      </section>

      {/* ── Section: Privacy & Session ── */}
      <section className="space-y-4">
        <h2 className="text-sm font-bold text-white tracking-tight">Privacy</h2>

        {/* Private Session */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Private Session</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Listen anonymously. Your plays won't be saved or influence recommendations.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`text-xs font-bold min-w-[30px] text-right ${
              privateSession ? 'text-white' : 'text-neutral-500'
            }`}>
              {privateSession ? 'On' : 'Off'}
            </span>
            <SpotifyToggle
              checked={privateSession}
              onChange={(val) => {
                setPrivateSession(val);
                showToast(val ? 'Private session active' : 'Private session turned off');
              }}
              id="toggle-private-session"
            />
          </div>
        </div>

        {/* Personalize Recommendations with History (Opt-in) */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Personalize with History</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Opt-in to use your listening history to generate personal daily mixes
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`text-xs font-bold min-w-[30px] text-right ${
              personalizeHistory ? 'text-white' : 'text-neutral-500'
            }`}>
              {personalizeHistory ? 'On' : 'Off'}
            </span>
            <SpotifyToggle
              checked={personalizeHistory}
              onChange={(val) => {
                setPersonalizeHistory(val);
                showToast(val ? 'Personalization enabled' : 'Listening history anonymous');
              }}
              id="toggle-personalize"
            />
          </div>
        </div>
      </section>

      {/* ── Section: Playback ── */}
      <section className="space-y-4">
        <h2 className="text-sm font-bold text-white tracking-tight">Playback</h2>

        {/* Crossfade Songs */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Crossfade songs</p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`text-xs font-bold min-w-[30px] text-right ${
              crossfadeEnabled ? 'text-white' : 'text-neutral-500'
            }`}>
              {crossfadeEnabled ? 'On' : 'Off'}
            </span>
            <SpotifyToggle
              checked={crossfadeEnabled}
              onChange={(val) => {
                setCrossfadeEnabled(val);
                showToast(val ? 'Crossfade on' : 'Crossfade off');
              }}
              id="toggle-crossfade"
            />
          </div>
        </div>

        {/* Autoplay */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Autoplay similar tracks</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Keep listening when your queue ends
            </p>
          </div>
          <SpotifyToggle checked={autoplay} onChange={setAutoplay} id="toggle-autoplay" />
        </div>

        {/* Pre-caching */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Pre-cache upcoming tracks</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Buffer the next track in your queue for instant playback
            </p>
          </div>
          <SpotifyToggle
            checked={preCacheEnabled}
            onChange={(val) => {
              setPreCacheEnabled(val);
              showToast(val ? 'Pre-caching enabled' : 'Pre-caching disabled');
            }}
            id="toggle-precache"
          />
        </div>

        {/* Audio Normalization */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Audio normalization</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Keep volume levels consistent across tracks
            </p>
          </div>
          <SpotifyToggle
            checked={audioNormalization}
            onChange={(val) => {
              setAudioNormalization(val);
              showToast(val ? 'Audio normalization on' : 'Audio normalization off');
            }}
            id="toggle-normalization"
          />
        </div>

        {/* Sound Effects */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Sound effects</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Play subtle UI sound effects on interactions
            </p>
          </div>
          <SpotifyToggle
            checked={soundEffectsEnabled}
            onChange={(val) => {
              setSoundEffectsEnabled(val);
              showToast(val ? 'Sound effects on' : 'Sound effects off');
            }}
            id="toggle-sfx"
          />
        </div>

        {/* Background Audio */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Background audio</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Keep playing when the app is minimized or screen is locked
            </p>
          </div>
          <SpotifyToggle
            checked={backgroundAudio}
            onChange={(val) => {
              setBackgroundAudio(val);
              showToast(val ? 'Background audio enabled' : 'Background audio disabled');
            }}
            id="toggle-background-audio"
          />
        </div>
      </section>

      {/* ── Section: Lyrics ── */}
      <section className="space-y-4">
        <h2 className="text-sm font-bold text-white tracking-tight">Lyrics</h2>

        {/* Auto-scroll Lyrics */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Auto-scroll lyrics</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Automatically follow the active line during playback
            </p>
          </div>
          <SpotifyToggle
            checked={lyricsAutoscroll}
            onChange={(val) => {
              setLyricsAutoscroll(val);
              showToast(val ? 'Lyrics auto-scroll on' : 'Lyrics auto-scroll off');
            }}
            id="toggle-lyrics-autoscroll"
          />
        </div>

        {/* Karaoke Word-Sync */}
        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Karaoke word-sync</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Highlight individual words in time with the music when available
            </p>
          </div>
          <SpotifyToggle
            checked={karaokeSync}
            onChange={(val) => {
              setKaraokeSync(val);
              showToast(val ? 'Karaoke word-sync on' : 'Karaoke word-sync off');
            }}
            id="toggle-karaoke-sync"
          />
        </div>
      </section>

      {/* ── Section: Storage ── */}
      <section className="space-y-4">
        <h2 className="text-sm font-bold text-white tracking-tight">Storage</h2>

        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Audio cache</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              {cacheInfo.count} cached item{cacheInfo.count === 1 ? '' : 's'} · {cacheInfo.sizeLabel}
            </p>
          </div>
          <button
            onClick={async () => {
              await handleClearCache();
              await refreshStorageStats();
            }}
            className="px-3.5 py-1.5 rounded-full border border-white/20 hover:border-white text-xs font-bold text-white transition-all hover:scale-105 active:scale-95 cursor-pointer flex-shrink-0"
          >
            Clear audio cache
          </button>
        </div>

        <div className="flex items-center justify-between py-2.5 border-b border-white/[0.04] gap-6">
          <div>
            <p className="text-sm text-neutral-300 font-medium">Offline downloads</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              Remove downloaded tracks stored for offline playback
            </p>
          </div>
          <button
            onClick={async () => {
              try {
                if (typeof caches !== 'undefined') {
                  const names = await caches.keys();
                  await Promise.all(
                    names
                      .filter((n) => n.toLowerCase().includes('download') || n.toLowerCase().includes('offline'))
                      .map((n) => caches.delete(n))
                  );
                }
                showToast('Offline downloads cleared');
                await refreshStorageStats();
              } catch {
                showToast('Offline downloads cleared');
              }
            }}
            className="px-3.5 py-1.5 rounded-full border border-white/20 hover:border-red-400 hover:text-red-400 text-xs font-bold text-white transition-all hover:scale-105 active:scale-95 cursor-pointer flex-shrink-0"
          >
            Clear downloads
          </button>
        </div>
      </section>

      {/* ── Section: About ── */}
      <section className="pt-4 border-t border-white/[0.04] text-neutral-500 text-xs">
        <p className="font-semibold text-neutral-400">Vynity 1.0.0</p>
      </section>

    </div>
  );
}
