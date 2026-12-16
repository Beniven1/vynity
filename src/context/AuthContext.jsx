import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);
const TOKEN_KEY = 'vynity_auth_token';
const USER_KEY = 'vynity_auth_user';

function getCookie(name) {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp('(^|;\\s*)(' + name + ')=([^;]*)'));
  return match ? decodeURIComponent(match[3]) : null;
}

function setCookie(name, val, days = 30) {
  if (typeof document === 'undefined') return;
  const expires = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(val)}; expires=${expires}; path=/; SameSite=Lax`;
}

function clearCookie(name) {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax`;
}

async function syncLocalDataToAccount(token) {
  if (typeof localStorage === 'undefined' || !token) return;
  try {
    const rawPlaylists = localStorage.getItem('vynity_local_playlists');
    const rawLiked = localStorage.getItem('vynity_liked_track_ids');
    const rawTracksMap = localStorage.getItem('vynity_saved_tracks');

    const playlists = rawPlaylists ? JSON.parse(rawPlaylists) : [];
    const likedTrackIds = rawLiked ? JSON.parse(rawLiked) : [];
    const savedTracksMap = rawTracksMap ? JSON.parse(rawTracksMap) : {};

    if (playlists.length === 0 && likedTrackIds.length === 0) return;

    await fetch('/api/user/sync-local', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ playlists, likedTrackIds, savedTracksMap }),
    });
  } catch (err) {
    console.warn('[Auth] Local to cloud sync error:', err);
  }
}

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem(TOKEN_KEY) || getCookie('vynity_token') || null;
    } catch {
      return getCookie('vynity_token') || null;
    }
  });

  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(USER_KEY);
      if (saved) return JSON.parse(saved);
      const cookieName = getCookie('vynity_user_name');
      const cookieId = getCookie('vynity_user_id');
      if (cookieName) {
        return { id: cookieId || 'anon', username: cookieName, displayName: cookieName };
      }
      return null;
    } catch {
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState(!user);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');

  // Verify session token on mount or token change
  useEffect(() => {
    let isMounted = true;
    async function verifySession() {
      if (!token && !user) {
        if (isMounted) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      try {
        const headers = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (user?.id) headers['X-Vynity-User-Id'] = user.id;
        if (user?.username) headers['X-Vynity-Username'] = encodeURIComponent(user.username);

        const res = await fetch('/api/auth/me', { headers });

        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.user) {
            setUser(data.user);
            if (data.token) {
              setToken(data.token);
              try {
                localStorage.setItem(TOKEN_KEY, data.token);
                setCookie('vynity_token', data.token);
              } catch {}
            }
            try {
              localStorage.setItem(USER_KEY, JSON.stringify(data.user));
              localStorage.setItem('vynity_user_name', data.user.displayName || data.user.username);
              setCookie('vynity_user_name', data.user.displayName || data.user.username);
              setCookie('vynity_user_id', data.user.id);
            } catch {}
          }
        }
      } catch (err) {
        console.warn('[Auth] Session check failed, preserving local session:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    verifySession();
    return () => {
      isMounted = false;
    };
  }, [token]);

  const login = useCallback(async (nameOrUsername, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameOrUsername, username: nameOrUsername, password }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to log in');
    }

    try {
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      localStorage.setItem('vynity_user_name', data.user.displayName || data.user.username);
      setCookie('vynity_token', data.token);
      setCookie('vynity_user_name', data.user.displayName || data.user.username);
      setCookie('vynity_user_id', data.user.id);
    } catch {}

    setToken(data.token);
    setUser(data.user);
    setIsAuthModalOpen(false);
    syncLocalDataToAccount(data.token);
    return data.user;
  }, []);

  const register = useCallback(async (nameOrUsername, password) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameOrUsername, username: nameOrUsername, password }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to create account');
    }

    try {
      localStorage.setItem(TOKEN_KEY, data.token);
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      localStorage.setItem('vynity_user_name', data.user.displayName || data.user.username);
      setCookie('vynity_token', data.token);
      setCookie('vynity_user_name', data.user.displayName || data.user.username);
      setCookie('vynity_user_id', data.user.id);
    } catch {}

    setToken(data.token);
    setUser(data.user);
    setIsAuthModalOpen(false);
    syncLocalDataToAccount(data.token);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {}
    }

    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem('vynity_user_name');
      localStorage.removeItem('vynity_user_id');
      localStorage.removeItem('vynity_local_playlists');
      localStorage.removeItem('vynity_playlists');
      localStorage.removeItem('vynity_liked_track_ids');
      localStorage.removeItem('vynity_saved_tracks');
      localStorage.removeItem('vynity_followed_artists');
      clearCookie('vynity_token');
      clearCookie('vynity_user_name');
      clearCookie('vynity_user_id');
      clearCookie('vynity_session');
    } catch {}

    setToken(null);
    setUser(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('vynity_auth_logout'));
    }
  }, [token]);

  const deleteAccount = useCallback(async () => {
    if (token) {
      try {
        const res = await fetch('/api/user/delete-account', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Failed to delete account');
        }
      } catch (err) {
        console.warn('[Auth] Delete account error:', err);
        throw err;
      }
    }

    try {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem('vynity_user_name');
      localStorage.removeItem('vynity_user_id');
      localStorage.removeItem('vynity_local_playlists');
      localStorage.removeItem('vynity_playlists');
      localStorage.removeItem('vynity_liked_track_ids');
      localStorage.removeItem('vynity_saved_tracks');
      localStorage.removeItem('vynity_followed_artists');
      clearCookie('vynity_token');
      clearCookie('vynity_user_name');
      clearCookie('vynity_user_id');
      clearCookie('vynity_session');
    } catch {}

    setToken(null);
    setUser(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('vynity_auth_logout'));
    }
  }, [token]);

  const updateUser = useCallback((updatedUserData) => {
    setUser((prev) => {
      const merged = { ...prev, ...updatedUserData };
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(merged));
        if (merged.displayName || merged.username) {
          localStorage.setItem('vynity_user_name', merged.displayName || merged.username);
          setCookie('vynity_user_name', merged.displayName || merged.username);
        }
      } catch {}
      return merged;
    });
  }, []);

  const value = {
    user,
    token,
    isLoading,
    isAuthModalOpen,
    authModalMode,
    openAuthModal: (mode = 'login') => {
      setAuthModalMode(mode);
      setIsAuthModalOpen(true);
    },
    closeAuthModal: () => setIsAuthModalOpen(false),
    login,
    register,
    logout,
    deleteAccount,
    updateUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
