import React, { useState, useEffect } from 'react';
import {
  X,
  Loader2,
  AlertCircle,
  Sparkles,
  ArrowLeft,
  ExternalLink,
  Check,
  Edit3,
  KeyRound,
  ShieldCheck,
  Music,
  Heart,
  User as UserIcon,
  RefreshCw,
  LogOut,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlaylists } from '../context/PlaylistContext';
import VynityLogo from './VynityLogo';
import SpotifyIcon from './SpotifyIcon';

function GoogleIcon({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
      />
    </svg>
  );
}

export default function AuthModal({ isOpen, onClose, initialMode = 'register', onOpenImport }) {
  const { login, register, user, logout, deleteAccount, updateUser } = useAuth();
  const { playlists = [], likedTrackIds = [], followedArtists = [], showToast } = usePlaylists() || {};

  const [mode, setMode] = useState(initialMode); // 'login' | 'register'
  const [authStep, setAuthStep] = useState('handle'); // 'handle' | 'password'
  const [isExistingUser, setIsExistingUser] = useState(false);
  const [detectedUser, setDetectedUser] = useState(null);
  const [checkingHandle, setCheckingHandle] = useState(false);
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Edit Profile mode within logged-in card
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  // Spotify Connect Setup state
  const [showSpotifySetup, setShowSpotifySetup] = useState(false);
  const [spotifyClientId, setSpotifyClientId] = useState('');
  const [spotifyClientSecret, setSpotifyClientSecret] = useState('');
  const [spotifyConfiguring, setSpotifyConfiguring] = useState(false);

  // Google Connect Setup state
  const [showGoogleSetup, setShowGoogleSetup] = useState(false);
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [googleConfiguring, setGoogleConfiguring] = useState(false);

  useEffect(() => {
    setMode(initialMode || 'login');
    setError('');
    setSuccessMsg('');
    setHandle('');
    setPassword('');
    setShowSpotifySetup(false);
    setShowGoogleSetup(false);
    setIsEditingProfile(false);

    if (user) {
      setEditUsername(user.username || '');
      setEditPassword('');
    }
  }, [initialMode, isOpen, user]);

  const handleDirectLogin = async (e) => {
    e.preventDefault();
    setError('');
    let cleanHandle = handle.trim();
    if (cleanHandle.startsWith('@')) cleanHandle = cleanHandle.slice(1);
    if (!cleanHandle) {
      setError('Please enter your handle or username');
      return;
    }
    if (!password) {
      setError('Please enter your password');
      return;
    }
    setLoading(true);
    try {
      await login(cleanHandle, password);
      onClose();
    } catch (err) {
      setError(err.message || 'Invalid handle or password');
    } finally {
      setLoading(false);
    }
  };

  const handleDirectRegister = async (e) => {
    e.preventDefault();
    setError('');
    let cleanHandle = handle.trim();
    if (cleanHandle.startsWith('@')) cleanHandle = cleanHandle.slice(1);
    if (cleanHandle.length < 1 || cleanHandle.length > 24) {
      setError('Handle must be between 1 and 24 characters');
      return;
    }
    if (password.length < 4) {
      setError('Password must be at least 4 characters');
      return;
    }
    setLoading(true);
    try {
      await register(cleanHandle, password);
      onClose();
    } catch (err) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const handleSpotifyLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/spotify/status');
      const data = await res.json();
      if (data && data.configured) {
        window.location.href = '/api/auth/spotify';
      } else {
        setShowSpotifySetup(true);
      }
    } catch {
      setShowSpotifySetup(true);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/google/status');
      const data = await res.json();
      if (data && data.configured) {
        window.location.href = '/api/auth/google';
      } else {
        setShowGoogleSetup(true);
      }
    } catch {
      setShowGoogleSetup(true);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSpotifyCredentials = async (e) => {
    e.preventDefault();
    const cleanId = spotifyClientId.trim();
    const cleanSecret = spotifyClientSecret.trim();

    if (!cleanId || !cleanSecret) {
      setError('Please provide both Spotify Client ID and Client Secret');
      return;
    }

    setSpotifyConfiguring(true);
    setError('');

    try {
      const res = await fetch('/api/auth/spotify/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: cleanId, clientSecret: cleanSecret }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to save Spotify keys');
      }
      window.location.href = '/api/auth/spotify';
    } catch (err) {
      setError(err.message || 'Failed to save Spotify keys');
      setSpotifyConfiguring(false);
    }
  };

  const handleSaveGoogleCredentials = async (e) => {
    e.preventDefault();
    const cleanId = googleClientId.trim();
    const cleanSecret = googleClientSecret.trim();

    if (!cleanId || !cleanSecret) {
      setError('Please provide both Google Client ID and Client Secret');
      return;
    }

    setGoogleConfiguring(true);
    setError('');

    try {
      const res = await fetch('/api/auth/google/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: cleanId, clientSecret: cleanSecret }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to save Google keys');
      }
      window.location.href = '/api/auth/google';
    } catch (err) {
      setError(err.message || 'Failed to save Google keys');
      setGoogleConfiguring(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    let cleanHandle = editUsername;
    if (cleanHandle.startsWith('@')) cleanHandle = cleanHandle.slice(1);

    if (cleanHandle.length < 1 || cleanHandle.length > 24) {
      setError('Handle must be between 1 and 24 characters');
      return;
    }

    setSavingProfile(true);
    try {
      const res = await fetch('/api/user/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: cleanHandle,
          username: cleanHandle,
          password: editPassword.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update handle');
      }

      if (updateUser) {
        updateUser({
          displayName: cleanHandle,
          username: cleanHandle,
        });
      }

      setSuccessMsg('Handle updated successfully!');
      if (showToast) showToast('Handle updated to @' + cleanHandle);
      setEditPassword('');
      setTimeout(() => {
        setIsEditingProfile(false);
        setSuccessMsg('');
      }, 1000);
    } catch (err) {
      setError(err.message || 'Failed to update handle');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteAccount = async () => {
    setIsDeletingAccount(true);
    try {
      await deleteAccount();
      setShowDeleteConfirm(false);
      onClose();
      if (showToast) showToast('Your account and library have been permanently deleted');
    } catch (err) {
      setError(err.message || 'Failed to delete account');
      setIsDeletingAccount(false);
    }
  };

  const handleProceedWithHandle = async (e) => {
    if (e) e.preventDefault();
    setError('');
    let clean = handle;
    if (clean.startsWith('@')) clean = clean.slice(1);
    if (clean.length < 1 || clean.length > 24) {
      setError('Handle must be between 1 and 24 characters');
      return;
    }

    setCheckingHandle(true);
    try {
      const res = await fetch(`/api/auth/check-handle?handle=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid handle');
      }
      setIsExistingUser(Boolean(data.exists));
      setDetectedUser(data.user || null);
      setAuthStep('password');
    } catch (err) {
      setError(err.message || 'Error checking handle');
    } finally {
      setCheckingHandle(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    let cleanHandle = handle;
    if (cleanHandle.startsWith('@')) cleanHandle = cleanHandle.slice(1);
    if (cleanHandle.length < 1 || cleanHandle.length > 24) {
      setError('Handle must be between 1 and 24 characters');
      return;
    }
    if (password.length < 4) {
      setError('Password must be at least 4 characters');
      return;
    }

    setLoading(true);

    try {
      if (isExistingUser) {
        await login(cleanHandle, password);
      } else {
        await register(cleanHandle, password);
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md flex items-center justify-center z-[100] p-4 animate-fade-in select-none">
      <div className="bg-[#121212] border border-white/10 rounded-2xl w-full max-w-md p-6 sm:p-8 shadow-2xl relative flex flex-col items-center max-h-[90vh] overflow-y-auto scrollbar-none">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-5 right-5 text-neutral-400 hover:text-white transition-colors p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* ── Brand Header ── */}
        <div className="flex flex-col items-center space-y-3 mb-6 text-center w-full">
          {showSpotifySetup ? (
            <div className="w-12 h-12 rounded-full bg-[#1ed760] flex items-center justify-center text-black shadow-lg">
              <SpotifyIcon className="w-7 h-7 text-black" />
            </div>
          ) : showGoogleSetup ? (
            <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center text-black shadow-lg">
              <GoogleIcon className="w-7 h-7" />
            </div>
          ) : (
            <VynityLogo className="w-12 h-12 shadow-lg" />
          )}

          <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            {user
              ? isEditingProfile
                ? 'Edit Profile & Password'
                : 'Account Profile'
              : showSpotifySetup
              ? 'Connect Spotify'
              : showGoogleSetup
              ? 'Connect Google'
              : authStep === 'handle'
              ? 'Sign in to Vynity'
              : isExistingUser
              ? 'Welcome back'
              : 'Create your account'}
          </h2>

          {(showSpotifySetup || showGoogleSetup) && (
            <p className="text-xs text-neutral-400 max-w-xs mx-auto">
              Auto-sync your playlists, liked tracks, and library directly into Vynity.
            </p>
          )}
        </div>

        {/* ── 1. LOGGED IN PROFILE CARD ── */}
        {user ? (
          <div className="w-full space-y-5 animate-fade-in">
            {error && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {successMsg && (
              <div className="p-3 rounded-xl bg-green-500/15 border border-green-500/30 text-green-400 text-xs flex items-center gap-2">
                <Check className="w-4 h-4 flex-shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            {!isEditingProfile ? (
              <>
                {/* User Identity Box */}
                <div className="bg-[#181818] rounded-2xl p-4 sm:p-5 flex items-center gap-4 border border-white/5 shadow-md">
                  <div className="w-16 h-16 rounded-full overflow-hidden flex-shrink-0 bg-neutral-800 border-2 border-white/10 flex items-center justify-center shadow-lg">
                    {user.avatarUrl ? (
                      <img src={user.avatarUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div
                        className="w-full h-full flex items-center justify-center text-white font-black text-2xl"
                        style={{ backgroundColor: user.avatarColor || '#1ed760' }}
                      >
                        {(user.displayName || user.username || '?')[0].toUpperCase()}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <h3 className="text-xl font-black text-white truncate leading-snug tracking-tight">
                      @{user.username}
                    </h3>
                    <p className="text-xs text-neutral-400 truncate mt-0.5 font-medium">
                      Vynity Cloud Account
                    </p>

                    {/* Service Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                      {user.google_id && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400 text-[10px] font-bold border border-blue-500/30">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
                          Google Synced
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Live Stats Pill Bar */}
                <div className="grid grid-cols-3 gap-2 bg-[#181818]/60 p-3 rounded-xl border border-white/5 text-center">
                  <div className="space-y-0.5">
                    <p className="text-base font-black text-white">{playlists.length}</p>
                    <p className="text-[10px] uppercase tracking-wider text-neutral-400 font-bold">Playlists</p>
                  </div>
                  <div className="space-y-0.5 border-x border-white/5">
                    <p className="text-base font-black text-white">{likedTrackIds.length}</p>
                    <p className="text-[10px] uppercase tracking-wider text-neutral-400 font-bold">Liked</p>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-base font-black text-white">{followedArtists.length}</p>
                    <p className="text-[10px] uppercase tracking-wider text-neutral-400 font-bold">Artists</p>
                  </div>
                </div>

                {/* Actions */}
                <div className="space-y-2 pt-1">
                  <button
                    onClick={() => {
                      setEditUsername(user.username || '');
                      setEditPassword('');
                      setError('');
                      setIsEditingProfile(true);
                    }}
                    className="w-full py-3 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-all cursor-pointer border border-white/10 flex items-center justify-center gap-2 hover:scale-[1.01] active:scale-95"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Customize Handle & Password</span>
                  </button>

                  <button
                    onClick={async () => {
                      await logout();
                      onClose();
                    }}
                    className="w-full py-3 rounded-full bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white text-xs font-bold transition-all cursor-pointer border border-white/5 flex items-center justify-center gap-2 active:scale-95"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log Out</span>
                  </button>

                  {/* Danger Zone: Delete Account */}
                  {!showDeleteConfirm ? (
                    <button
                      onClick={() => setShowDeleteConfirm(true)}
                      className="w-full py-2.5 rounded-full hover:bg-red-500/10 text-neutral-500 hover:text-red-400 text-[11px] font-semibold transition-all cursor-pointer border border-transparent hover:border-red-500/20 flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete Account</span>
                    </button>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/30 space-y-2.5 animate-scale-up text-left">
                      <p className="text-xs font-bold text-red-400">Permanently delete account?</p>
                      <p className="text-[11px] text-neutral-300 leading-snug">
                        This action will immediately and irreversibly delete your handle <strong className="text-white">@{user.username}</strong>, your playlists, liked songs, and listening history.
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(false)}
                          className="flex-1 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-bold text-neutral-300 transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteAccount}
                          disabled={isDeletingAccount}
                          className="flex-1 py-2 rounded-full bg-red-600 hover:bg-red-500 text-xs font-bold text-white transition-all shadow-md active:scale-95 flex items-center justify-center gap-1.5"
                        >
                          {isDeletingAccount ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                          ) : (
                            <span>Delete Forever</span>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Inline Profile & Password Customizer (Handle Only) */
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-white mb-1.5">
                    Your Handle (@)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 font-bold text-xs">
                      @
                    </span>
                    <input
                      type="text"
                      required
                      value={editUsername}
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('@')) val = val.slice(1);
                        setEditUsername(val);
                      }}
                      placeholder="ben"
                      maxLength={24}
                      className="w-full bg-[#181818] hover:border-neutral-400 focus:border-white text-white text-xs rounded-lg pl-7 pr-3.5 py-2.5 border border-white/10 outline-none transition-all placeholder:text-neutral-500 font-medium"
                    />
                  </div>
                  <p className="text-[10px] text-neutral-400 mt-1">
                    1–24 characters • letters, numbers, spaces, and emojis supported (e.g. @Ben 🎧).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1.5 flex items-center justify-between">
                    <span>Account Password</span>
                    <span className="text-[10px] text-neutral-400 font-normal">Optional</span>
                  </label>
                  <input
                    type="password"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    placeholder="Set new password (leave blank to keep current)"
                    className="w-full bg-[#181818] hover:border-neutral-400 focus:border-white text-white text-xs rounded-lg px-3.5 py-2.5 border border-white/10 outline-none transition-all placeholder:text-neutral-500"
                  />
                  <p className="text-[10px] text-neutral-400 mt-1">
                    Set a password to log in directly on any device without needing Spotify.
                  </p>
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingProfile(false);
                      setError('');
                    }}
                    className="w-1/2 py-2.5 rounded-full bg-white/5 hover:bg-white/10 text-neutral-300 text-xs font-bold transition-all cursor-pointer border border-white/10"
                  >
                    Cancel
                  </button>

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-1/2 py-2.5 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-bold transition-all cursor-pointer shadow-md flex items-center justify-center gap-2 hover:scale-[1.02] active:scale-95"
                  >
                    {savingProfile ? (
                      <Loader2 className="w-4 h-4 animate-spin text-black" />
                    ) : (
                      <span>Save Changes</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : showSpotifySetup ? (
          /* ── 2. SPOTIFY CREDENTIALS SETUP SCREEN ── */
          <div className="w-full space-y-4 animate-fade-in">
            {error && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSaveSpotifyCredentials} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-white mb-1.5">
                  Spotify Client ID
                </label>
                <input
                  type="text"
                  required
                  value={spotifyClientId}
                  onChange={(e) => setSpotifyClientId(e.target.value)}
                  placeholder="Paste Spotify Client ID"
                  className="w-full bg-[#181818] hover:border-neutral-400 focus:border-[#1ed760] text-white text-xs rounded-md px-3.5 py-3 border border-[#333] outline-none transition-all placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-white mb-1.5">
                  Spotify Client Secret
                </label>
                <input
                  type="password"
                  required
                  value={spotifyClientSecret}
                  onChange={(e) => setSpotifyClientSecret(e.target.value)}
                  placeholder="Paste Spotify Client Secret"
                  className="w-full bg-[#181818] hover:border-neutral-400 focus:border-[#1ed760] text-white text-xs rounded-md px-3.5 py-3 border border-[#333] outline-none transition-all placeholder:text-neutral-500"
                />
              </div>

              <div className="text-[11px] text-neutral-400 pt-1">
                <a
                  href="https://developer.spotify.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#1ed760] hover:underline inline-flex items-center gap-1 font-semibold"
                >
                  Get free keys from developer.spotify.com
                  <ExternalLink className="w-3 h-3" />
                </a>
                <p className="mt-1 text-neutral-500">
                  Redirect URI to enter on Spotify:{' '}
                  <span className="text-neutral-300 font-mono text-[10px] select-all">
                    https://vynity.app/api/auth/spotify/callback
                  </span>
                </p>
              </div>

              <button
                type="submit"
                disabled={spotifyConfiguring}
                className="w-full py-3.5 mt-2 rounded-full bg-[#1ed760] hover:bg-[#1fdf64] text-black text-sm font-bold transition-all cursor-pointer shadow-lg hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-2"
              >
                {spotifyConfiguring ? (
                  <Loader2 className="w-5 h-5 animate-spin text-black" />
                ) : (
                  <span>Save & Continue to Spotify</span>
                )}
              </button>
            </form>

            <button
              type="button"
              onClick={() => setShowSpotifySetup(false)}
              className="w-full text-center text-xs text-neutral-400 hover:text-white pt-2 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to standard login</span>
            </button>
          </div>
        ) : showGoogleSetup ? (
          /* ── 3. GOOGLE CREDENTIALS SETUP SCREEN ── */
          <div className="w-full space-y-4 animate-fade-in">
            {error && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSaveGoogleCredentials} className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-white mb-1.5">
                  Google Client ID
                </label>
                <input
                  type="text"
                  required
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder="Paste Google Client ID (from Google Cloud)"
                  className="w-full bg-[#181818] hover:border-neutral-400 focus:border-blue-400 text-white text-xs rounded-md px-3.5 py-3 border border-[#333] outline-none transition-all placeholder:text-neutral-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-white mb-1.5">
                  Google Client Secret
                </label>
                <input
                  type="password"
                  required
                  value={googleClientSecret}
                  onChange={(e) => setGoogleClientSecret(e.target.value)}
                  placeholder="Paste Google Client Secret"
                  className="w-full bg-[#181818] hover:border-neutral-400 focus:border-blue-400 text-white text-xs rounded-md px-3.5 py-3 border border-[#333] outline-none transition-all placeholder:text-neutral-500"
                />
              </div>

              <div className="text-[11px] text-neutral-400 pt-1 space-y-1">
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-400 hover:underline inline-flex items-center gap-1 font-semibold"
                >
                  Get keys from Google Cloud Console
                  <ExternalLink className="w-3 h-3" />
                </a>
                <p className="text-neutral-500">
                  Authorized JavaScript origin:{' '}
                  <span className="text-neutral-300 font-mono text-[10px] select-all">https://vynity.app</span>
                </p>
                <p className="text-neutral-500">
                  Authorized redirect URI:{' '}
                  <span className="text-neutral-300 font-mono text-[10px] select-all">
                    https://vynity.app/api/auth/google/callback
                  </span>
                </p>
              </div>

              <button
                type="submit"
                disabled={googleConfiguring}
                className="w-full py-3.5 mt-2 rounded-full bg-white hover:bg-neutral-200 text-black text-sm font-bold transition-all cursor-pointer shadow-lg hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-2"
              >
                {googleConfiguring ? (
                  <Loader2 className="w-5 h-5 animate-spin text-black" />
                ) : (
                  <span>Save & Continue to Google</span>
                )}
              </button>
            </form>

            <button
              type="button"
              onClick={() => setShowGoogleSetup(false)}
              className="w-full text-center text-xs text-neutral-400 hover:text-white pt-2 cursor-pointer inline-flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to standard login</span>
            </button>
          </div>
        ) : (
          /* ── 4. CLEAN DIRECT TABBED AUTH FLOW (SEPARATED LOGIN & SIGNUP) ── */
          <div className="w-full space-y-4 animate-fade-in">
            {/* Direct Mode Switcher Tabs */}
            <div className="flex border-b border-white/10 mb-2">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 pb-3 text-xs font-bold transition-all cursor-pointer text-center ${
                  mode === 'login'
                    ? 'text-white border-b-2 border-white'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 pb-3 text-xs font-bold transition-all cursor-pointer text-center ${
                  mode === 'register'
                    ? 'text-white border-b-2 border-white'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                Sign Up
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {mode === 'login' ? (
              /* ── DIRECT LOG IN FORM ── */
              <form onSubmit={handleDirectLogin} className="space-y-3.5 pt-1">
                <div>
                  <label className="block text-xs font-bold text-white mb-1.5">
                    Handle or Username
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 font-bold text-xs select-none">
                      @
                    </span>
                    <input
                      type="text"
                      autoFocus
                      required
                      value={handle}
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('@')) val = val.slice(1);
                        setHandle(val);
                      }}
                      placeholder="your handle (e.g. ben)"
                      className="w-full bg-[#181818] hover:border-neutral-400 focus:border-white text-white text-xs rounded-lg pl-8 pr-3.5 py-3 border border-white/10 outline-none transition-all placeholder:text-neutral-500 font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1.5">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full bg-[#181818] hover:border-neutral-400 focus:border-white text-white text-xs rounded-lg px-3.5 py-3 border border-white/10 outline-none transition-all placeholder:text-neutral-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 mt-2 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-black transition-all cursor-pointer shadow-lg hover:scale-[1.01] active:scale-95 flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                  ) : (
                    <span>Log In</span>
                  )}
                </button>

                <p className="text-center text-[11px] text-neutral-400 pt-1">
                  Don't have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                    }}
                    className="text-white font-bold hover:underline cursor-pointer"
                  >
                    Sign up for Vynity
                  </button>
                </p>
              </form>
            ) : (
              /* ── DIRECT SIGN UP FORM ── */
              <form onSubmit={handleDirectRegister} className="space-y-3.5 pt-1">
                <div>
                  <label className="block text-xs font-bold text-white mb-1.5">
                    Choose Your Permanent Handle (@)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400 font-bold text-xs select-none">
                      @
                    </span>
                    <input
                      type="text"
                      autoFocus
                      required
                      value={handle}
                      onChange={(e) => {
                        let val = e.target.value;
                        if (val.startsWith('@')) val = val.slice(1);
                        setHandle(val);
                      }}
                      placeholder="choose your handle (e.g. ben, 🔥, space)"
                      maxLength={24}
                      className="w-full bg-[#181818] hover:border-neutral-400 focus:border-white text-white text-xs rounded-lg pl-8 pr-3.5 py-3 border border-white/10 outline-none transition-all placeholder:text-neutral-500 font-medium"
                    />
                  </div>
                  <p className="text-[10px] text-neutral-400 mt-1">
                    1–24 characters • letters, numbers, spaces, and emojis.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-white mb-1.5">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a password (min 4 characters)"
                    className="w-full bg-[#181818] hover:border-neutral-400 focus:border-white text-white text-xs rounded-lg px-3.5 py-3 border border-white/10 outline-none transition-all placeholder:text-neutral-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3.5 mt-2 rounded-full bg-white hover:bg-neutral-200 text-black text-xs font-black transition-all cursor-pointer shadow-lg hover:scale-[1.01] active:scale-95 flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                  ) : (
                    <span>Create Account</span>
                  )}
                </button>

                <p className="text-center text-[11px] text-neutral-400 pt-1">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                    }}
                    className="text-white font-bold hover:underline cursor-pointer"
                  >
                    Log in
                  </button>
                </p>
              </form>
            )}

            {/* Guest Option */}
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-full border border-white/10 hover:border-white text-neutral-400 hover:text-white text-xs font-bold transition-colors cursor-pointer flex items-center justify-center"
            >
              Continue as Guest
            </button>

            {/* Subtle Developer/Advanced Integrations link */}
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setShowSpotifySetup(true)}
                className="text-[10px] text-neutral-600 hover:text-neutral-400 transition-colors cursor-pointer"
              >
                Developer: Third-party integrations
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
