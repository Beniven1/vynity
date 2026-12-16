import React, { useState, useEffect, useRef } from 'react';
import { X, Send, Music2, Play, User, Check, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAudio } from '../context/AudioContext';

export default function ChatModal({
  isOpen,
  onClose,
  friend,
  onNavigateArtist,
}) {
  const { user } = useAuth();
  const { currentTrack, playTrack } = useAudio();

  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const messagesEndRef = useRef(null);

  const token = typeof localStorage !== 'undefined' ? localStorage.getItem('vynity_auth_token') : null;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const loadThread = async () => {
    if (!friend?.id || !token) return;
    try {
      const res = await fetch(`/api/messages/thread?friendId=${encodeURIComponent(friend.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } catch {}
    setIsLoading(false);
  };

  useEffect(() => {
    if (!isOpen || !friend?.id) return;
    setIsLoading(true);
    loadThread();
    const interval = setInterval(loadThread, 3000);
    return () => clearInterval(interval);
  }, [isOpen, friend?.id]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  if (!isOpen || !friend) return null;

  const handleSend = async (trackToShare = null) => {
    const text = inputText.trim();
    if (!text && !trackToShare) return;

    setIsSending(true);
    try {
      const res = await fetch('/api/messages/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recipientId: friend.id,
          content: text || (trackToShare ? `Shared a song: ${trackToShare.title}` : ''),
          trackShare: trackToShare || null,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data?.message) {
          setMessages((prev) => [...prev, { ...data.message, isMine: true }]);
        }
        setInputText('');
      }
    } catch {}
    setIsSending(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fade-in text-white select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg h-[600px] max-h-[90vh] bg-[#181818] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-scale-up"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-[#202020]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-neutral-800 flex items-center justify-center flex-shrink-0 border border-white/10">
              {friend.avatarUrl ? (
                <img src={friend.avatarUrl} alt={friend.displayName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-sm font-bold text-white">
                  {(friend.displayName || friend.username || 'F')[0].toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate leading-tight">
                {friend.displayName || friend.username}
              </h3>
              <p className="text-xs text-neutral-400 truncate">
                @{friend.username}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Message Thread List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar">
          {isLoading && messages.length === 0 ? (
            <div className="flex items-center justify-center h-full text-neutral-400 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-white" />
              <span>Loading messages...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center p-6 text-neutral-400 space-y-2">
              <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center text-neutral-300">
                <Send className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-white">No messages yet</p>
              <p className="text-xs text-neutral-400 max-w-xs">
                Say hello to {friend.displayName || friend.username} or share what you are currently listening to!
              </p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={m.id || idx}
                className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-xs select-text ${
                    m.isMine
                      ? 'bg-white text-black font-medium rounded-br-xs'
                      : 'bg-[#282828] text-white border border-white/5 rounded-bl-xs'
                  }`}
                >
                  {m.content && <p className="leading-relaxed break-words">{m.content}</p>}

                  {/* Song Card Attachment */}
                  {m.trackShare && (
                    <div
                      onClick={() => playTrack && playTrack(m.trackShare)}
                      className={`mt-2 flex items-center gap-2.5 p-2 rounded-xl cursor-pointer transition-all ${
                        m.isMine ? 'bg-black/10 hover:bg-black/15' : 'bg-black/40 hover:bg-black/60'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-900 flex-shrink-0 relative">
                        <img
                          src={m.trackShare.cover || 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg'}
                          alt={m.trackShare.title}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-black/30 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                          <Play className="w-4 h-4 fill-white text-white" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`font-bold truncate text-[11px] ${m.isMine ? 'text-black' : 'text-white'}`}>
                          {m.trackShare.title}
                        </p>
                        <p className={`truncate text-[10px] ${m.isMine ? 'text-neutral-700' : 'text-neutral-400'}`}>
                          {m.trackShare.artist}
                        </p>
                      </div>
                      <Play className={`w-3.5 h-3.5 flex-shrink-0 mr-1 ${m.isMine ? 'fill-black text-black' : 'fill-white text-white'}`} />
                    </div>
                  )}
                </div>
                <span className="text-[9px] text-neutral-500 mt-1 px-1">
                  {m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                </span>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Bar with Song Share Button */}
        <div className="p-3 border-t border-white/10 bg-[#202020] space-y-2">
          {/* Quick Share Current Playing Track */}
          {currentTrack && (
            <div className="flex items-center justify-between bg-[#181818] border border-white/5 rounded-lg px-2.5 py-1.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Music2 className="w-3.5 h-3.5 text-neutral-400 flex-shrink-0" />
                <span className="text-[11px] text-neutral-300 truncate">
                  Now Playing: <span className="text-white font-semibold">{currentTrack.title}</span> • {currentTrack.artist}
                </span>
              </div>
              <button
                onClick={() => handleSend(currentTrack)}
                className="px-2.5 py-0.5 rounded-full bg-white text-black text-[10px] font-bold hover:scale-105 active:scale-95 transition-all cursor-pointer flex-shrink-0 ml-2"
              >
                Share Song
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Message @${friend.username}...`}
              className="flex-1 bg-[#282828] border border-white/10 rounded-full px-4 py-2.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isSending}
              className="w-9 h-9 rounded-full bg-white hover:bg-neutral-200 disabled:opacity-40 text-black flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer flex-shrink-0"
              title="Send message"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin text-black" />
              ) : (
                <Send className="w-4 h-4 fill-black text-black ml-0.5" />
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
