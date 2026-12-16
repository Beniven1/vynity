import React, { useState, useEffect } from 'react';
import {
  ChevronLeft,
  UserPlus,
  UserCheck,
  MessageCircle,
  Play,
  Globe,
  Lock,
  Link2,
  Share2,
  Disc3,
  Loader2,
  Camera,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import ChatModal from './ChatModal';

export default function UserProfileView({
  targetUserId,
  targetUsername,
  onBack,
  onSelectPlaylist,
  onNavigateArtist,
}) {
  const { user } = useAuth();

  const [profile, setProfile] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isFriend, setIsFriend] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState(null);
  const [isEditingBio, setIsEditingBio] = useState(false);
  const [bioInput, setBioInput] = useState('');
  const [avatarUrlInput, setAvatarUrlInput] = useState('');
  const [isEditingAvatar, setIsEditingAvatar] = useState(false);

  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2500);
  };

  const loadProfile = async () => {
    setIsLoading(true);
    try {
      const cleanUsername = (targetUsername || '').replace(/^@+/, '');
      const param = targetUserId ? `id=${encodeURIComponent(targetUserId)}` : `username=${encodeURIComponent(cleanUsername)}`;
      const headers = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/users/profile?${param}`, { headers });
      if (res.ok) {
        const data = await res.json();
        let combinedPlaylists = data.profile?.playlists || [];
        const isMe =
          (user && (user.id === data.profile?.id || user.username?.toLowerCase() === data.profile?.username?.toLowerCase())) ||
          (!user && cleanUsername && (cleanUsername.toLowerCase() === 'guest' || cleanUsername.toLowerCase() === 'beniven'));

        if (isMe) {
          try {
            const localRaw = localStorage.getItem('vynity_local_playlists');
            if (localRaw) {
              const localList = JSON.parse(localRaw);
              (Array.isArray(localList) ? localList : []).forEach((lp) => {
                if (lp && !combinedPlaylists.some((cp) => cp.id === lp.id)) {
                  combinedPlaylists.push({
                    id: lp.id,
                    name: lp.name,
                    description: lp.description,
                    coverImage: lp.cover,
                    visibility: lp.visibility || (lp.is_public ? 'public' : 'private'),
                    trackCount: lp.tracks?.length || 0,
                    tracks: lp.tracks || [],
                  });
                }
              });
            }
          } catch {}
        }
        setProfile({ ...data.profile, playlists: combinedPlaylists });
        setBioInput(data.profile?.bio || '');
      }
    } catch {}
    setIsLoading(false);
  };

  const checkFriendStatus = async () => {
    if (!token || !profile?.id) return;
    try {
      const res = await fetch('/api/friends/list', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const found = (data.friends || []).some((f) => f.id === profile.id);
        setIsFriend(found);
      }
    } catch {}
  };

  useEffect(() => {
    loadProfile();
  }, [targetUserId, targetUsername]);

  useEffect(() => {
    if (profile?.id) {
      checkFriendStatus();
    }
  }, [profile?.id]);

  const handleToggleFriend = async () => {
    if (!token) {
      showToast('Please log in to add friends');
      return;
    }
    if (!profile?.id) return;

    try {
      const res = await fetch('/api/friends/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ friendId: profile.id }),
      });
      if (res.ok) {
        const data = await res.json();
        setIsFriend(!!data.isFriend);
        showToast(data.isFriend ? `Added @${profile.username} as a friend!` : `Removed @${profile.username}`);
      }
    } catch {}
  };

  const handleShare = () => {
    const url = `${window.location.origin}/#user=${encodeURIComponent(profile.username)}`;
    try {
      navigator.clipboard.writeText(url);
      showToast('Profile link copied to clipboard!');
    } catch {}
  };

  const handleSaveBio = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/user/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bio: bioInput.trim() }),
      });
      if (res.ok) {
        setProfile((prev) => ({ ...prev, bio: bioInput.trim() }));
        setIsEditingBio(false);
        showToast('Bio updated');
      }
    } catch {}
  };

  const handleSaveAvatar = async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/user/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ avatarUrl: avatarUrlInput.trim() }),
      });
      if (res.ok) {
        setProfile((prev) => ({ ...prev, avatarUrl: avatarUrlInput.trim() }));
        setIsEditingAvatar(false);
        showToast('Avatar updated');
      }
    } catch {}
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] text-neutral-400 gap-2 text-sm select-none">
        <Loader2 className="w-5 h-5 animate-spin text-white" />
        <span>Loading profile...</span>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="p-8 text-center text-white space-y-4 select-none max-w-md mx-auto my-12">
        <h2 className="text-xl font-bold">User Not Found</h2>
        <p className="text-xs text-neutral-400">The profile you are looking for does not exist or has been removed.</p>
        <button
          onClick={onBack}
          className="px-5 py-2 rounded-full bg-white text-black font-bold text-xs hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          Go Back
        </button>
      </div>
    );
  }

  const isMe = user?.id === profile.id || user?.username?.toLowerCase() === profile.username?.toLowerCase();

  return (
    <div className="text-white select-none pb-32 animate-fade-in max-w-7xl mx-auto">
      {/* Toast */}
      {toastMsg && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-white text-black font-bold text-xs shadow-2xl animate-fade-in">
          {toastMsg}
        </div>
      )}

      {/* Top Navigation Bar */}
      <div className="px-4 sm:px-8 py-4 flex items-center justify-between">
        <button
          onClick={onBack}
          className="p-2 rounded-full hover:bg-white/10 active:scale-95 text-neutral-300 hover:text-white transition-all cursor-pointer flex items-center gap-1.5"
        >
          <ChevronLeft className="w-5 h-5" />
          <span className="text-xs font-bold">Back</span>
        </button>

        <button
          onClick={handleShare}
          className="p-2 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-all cursor-pointer"
          title="Share profile"
        >
          <Share2 className="w-4 h-4" />
        </button>
      </div>

      {/* Hero Header */}
      <div className="px-4 sm:px-8 py-6 flex flex-col md:flex-row items-start md:items-center gap-6 border-b border-white/[0.06]">
        {/* Avatar */}
        <div className="relative group w-24 h-24 sm:w-32 sm:h-32 rounded-full overflow-hidden bg-gradient-to-br from-[#2a2a2a] to-[#121212] border-2 border-white/10 shadow-2xl flex items-center justify-center flex-shrink-0">
          {profile.avatarUrl ? (
            <img src={profile.avatarUrl} alt={profile.username} className="w-full h-full object-cover" />
          ) : (
            <span className="text-4xl sm:text-5xl font-black text-white">
              {(profile.username || 'U')[0].toUpperCase()}
            </span>
          )}

          {isMe && (
            <button
              onClick={() => setIsEditingAvatar(true)}
              className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white cursor-pointer"
              title="Change photo"
            >
              <Camera className="w-5 h-5 mb-1" />
              <span className="text-[10px] font-bold">Edit</span>
            </button>
          )}
        </div>

        {/* Profile Info */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase font-bold tracking-widest text-neutral-400">
              Listener Profile
            </span>
          </div>

          {/* Permanent Handle Only */}
          <h1 className="text-3xl sm:text-5xl font-black text-white tracking-tight leading-tight">
            @{profile.username}
          </h1>

          {/* Bio */}
          {isEditingBio ? (
            <div className="space-y-2 pt-1 max-w-md">
              <textarea
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                maxLength={300}
                rows={2}
                placeholder="Add a bio..."
                className="w-full px-3 py-2 rounded-lg bg-[#282828] border border-white/20 text-xs text-white focus:outline-none focus:border-white resize-none"
                autoFocus
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={handleSaveBio}
                  className="px-3 py-1 bg-white text-black rounded-full text-xs font-bold hover:bg-neutral-200 cursor-pointer"
                >
                  Save
                </button>
                <button
                  onClick={() => setIsEditingBio(false)}
                  className="px-3 py-1 bg-white/10 text-white rounded-full text-xs font-bold hover:bg-white/20 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <p className="text-xs sm:text-sm text-neutral-300 max-w-2xl leading-relaxed pt-1">
                {profile.bio || (isMe ? 'No bio yet. Tap to add one.' : '')}
              </p>
              {isMe && (
                <button
                  onClick={() => setIsEditingBio(true)}
                  className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer ml-1"
                >
                  {profile.bio ? 'Edit' : 'Add bio'}
                </button>
              )}
            </div>
          )}

          {/* Action Row */}
          {!isMe && (
            <div className="flex items-center gap-3 pt-3">
              <button
                onClick={handleToggleFriend}
                className={`flex items-center gap-2 px-5 py-2 rounded-full text-xs font-bold transition-all hover:scale-105 active:scale-95 cursor-pointer shadow-md ${
                  isFriend
                    ? 'bg-white/10 hover:bg-white/15 text-white border border-white/20'
                    : 'bg-white hover:bg-neutral-200 text-black'
                }`}
              >
                {isFriend ? (
                  <>
                    <UserCheck className="w-4 h-4 text-white" />
                    <span>Friends</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Add Friend</span>
                  </>
                )}
              </button>

              <button
                onClick={() => setIsChatOpen(true)}
                className="flex items-center gap-2 px-5 py-2 rounded-full bg-[#282828] hover:bg-[#333] text-white border border-white/10 text-xs font-bold transition-all hover:scale-105 active:scale-95 cursor-pointer shadow-md"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Message</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Avatar Edit Modal (Simple popup) */}
      {isEditingAvatar && (
        <div className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#242424] border border-white/10 rounded-xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <h3 className="text-sm font-bold text-white">Change Profile Avatar</h3>
            <p className="text-xs text-neutral-400">Paste any public image link (Unsplash, Imgur, etc.)</p>
            <input
              type="text"
              value={avatarUrlInput}
              onChange={(e) => setAvatarUrlInput(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 bg-[#181818] border border-white/20 rounded-md text-xs text-white focus:outline-none focus:border-white"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setIsEditingAvatar(false)}
                className="px-3 py-1.5 rounded-full text-xs font-bold text-neutral-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveAvatar}
                className="px-4 py-1.5 rounded-full text-xs font-bold bg-white text-black hover:bg-neutral-200"
              >
                Save Photo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Playlists Section */}
      <div className="px-4 sm:px-8 py-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-neutral-400" />
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {isMe ? 'Your Playlists' : 'Public Playlists'}
            </h2>
          </div>
          <span className="text-xs text-neutral-400 font-medium">
            {profile.playlists?.length || 0} {profile.playlists?.length === 1 ? 'playlist' : 'playlists'}
          </span>
        </div>

        {(!profile.playlists || profile.playlists.length === 0) ? (
          <div className="p-8 border border-white/5 bg-[#181818] rounded-xl text-center text-neutral-400 text-xs">
            {isMe
              ? 'You have not created any playlists yet.'
              : `@${profile.username} has not published any public playlists.`}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {profile.playlists.map((pl) => (
              <div
                key={pl.id}
                onClick={() => onSelectPlaylist && onSelectPlaylist(pl.id)}
                className="group bg-[#181818] hover:bg-[#282828] p-3 sm:p-4 rounded-xl cursor-pointer transition-all duration-300 shadow-md flex flex-col justify-between"
              >
                <div className="relative aspect-square w-full rounded-lg overflow-hidden bg-neutral-900 mb-3 shadow-md">
                  {pl.coverImage ? (
                    <img src={pl.coverImage} alt={pl.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full bg-neutral-800 flex items-center justify-center text-neutral-500">
                      <Disc3 className="w-10 h-10 stroke-[1.5]" />
                    </div>
                  )}

                  {/* Visibility Badge for Owner */}
                  {isMe && pl.visibility && (
                    <div className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur-sm text-[10px] font-bold text-white flex items-center gap-1 border border-white/10">
                      {pl.visibility === 'public' ? (
                        <Globe className="w-2.5 h-2.5 text-emerald-400" />
                      ) : pl.visibility === 'unlisted' ? (
                        <Link2 className="w-2.5 h-2.5 text-blue-400" />
                      ) : (
                        <Lock className="w-2.5 h-2.5 text-neutral-400" />
                      )}
                      <span className="capitalize">{pl.visibility}</span>
                    </div>
                  )}

                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-lg transform group-hover:scale-105 transition-transform">
                      <Play className="w-5 h-5 fill-black text-black ml-0.5" />
                    </div>
                  </div>
                </div>

                <div className="min-w-0">
                  <h4 className="text-xs sm:text-sm font-bold text-white truncate leading-tight group-hover:underline">
                    {pl.name}
                  </h4>
                  <p className="text-[11px] text-neutral-400 truncate mt-1">
                    @{profile.username} • {pl.trackCount || 0} songs
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Chat Modal with this Friend */}
      {isChatOpen && (
        <ChatModal
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
          friend={profile}
          onNavigateArtist={onNavigateArtist}
        />
      )}
    </div>
  );
}
