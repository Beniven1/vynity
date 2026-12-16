import React, { useState, useEffect } from 'react';
import {
  Home,
  Search,
  Plus,
  Trash2,
  Volume2,
  Library,
  Sparkles,
  Pin,
} from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import { useAudio } from '../context/AudioContext';
import CreateMenuPopover from './CreateMenuPopover';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import PlaylistCover from './PlaylistCover';
import VynityLogo from './VynityLogo';
import { playVynitySound } from '../services/soundEffects';
import { resolveArtistAvatar } from '../services/searchService';
import { KNOWN_ARTISTS } from '../services/artistService';

const FALLBACK_ARTIST_PHOTOS = {
  marino: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/1e/94/80/1e9480c7-11a7-39f5-890a-08b0ccd54858/663918377222.jpg/600x600bb.jpg',
  'daft punk': 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e8/43/5f/e8435ffa-b6b9-b171-40ab-4ff3959ab661/886443919266.jpg/600x600bb.jpg',
  eminem: 'https://cdn-images.dzcdn.net/images/artist/0f30bbd33a680030054af004d698d6ac/1000x1000-000000-80-0-0.jpg',
  'linkin park': 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/600x600bb.jpg',
  'guns n\' roses': 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/a0/4d/c4/a04dc484-03cc-02aa-fa82-5334fcb4bc16/18UMGIM24878.rgb.jpg/600x600bb.jpg',
  'david bowie': 'https://is1-ssl.mzstatic.com/image/thumb/Music114/v4/5f/fa/56/5ffa56c2-ea1f-7a17-6bad-192ff9b6476d/825646124206.jpg/600x600bb.jpg',
  'the weeknd': 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/2a/aa/b4/2aaab42a-a4cb-a600-4a25-d78961495960/18UMGIM17204.rgb.jpg/600x600bb.jpg',
  'billie eilish': 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/02/1d/30/021d3036-5503-3ed3-df00-882f2833a6ae/17UM1IM17026.rgb.jpg/600x600bb.jpg',
  'kendrick lamar': 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/50/c2/cc/50c2cc95-3658-9417-0d4b-831abde44ba1/24UM1IM28978.rgb.jpg/600x600bb.jpg',
  'sabrina carpenter': 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f6/15/d0/f615d0ab-e0c4-575d-907e-1cc084642357/24UMGIM61704.rgb.jpg/600x600bb.jpg',
  nirvana: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/95/fd/b9/95fdb9b2-6d2b-92a6-97f2-51c1a6d77f1a/00602527874609.rgb.jpg/600x600bb.jpg',
  radiohead: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/07/60/ba/0760ba0f-148c-b18f-d0ff-169ee96f3af5/634904078164.png/600x600bb.jpg',
  'fleetwood mac': 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/2a/eb/dc/2aebdc18-c2c0-0fdd-fb85-07538a925700/603497925766.jpg/600x600bb.jpg',
  powfu: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/8b/a9/36/8ba936f3-2d8b-1012-89cc-92f75eb76961/886448289180.jpg/600x600bb.jpg',
  xxxtentacion: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/99/00/80/99008028-1634-866d-43f1-382b294678d3/cover.jpg/600x600bb.jpg',
  'shiloh dynasty': 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/bd/69/18/bd691849-1704-b52d-e675-e0989c3d3d45/cover.jpg/600x600bb.jpg',
  'malcolm todd': 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/d0/06/1f/d0061f04-bcae-f9a1-8126-830c04fa32db/196871971188.jpg/600x600bb.jpg',
  'ari abdul': 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/5b/9e/2e/5b9e2e7c-a117-89ac-79c2-43fd866aad48/196874051207.jpg/600x600bb.jpg',
  d4vd: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/4e/0c/82/4e0c82e8-7970-25f5-bfd6-6f0faec83dcb/22UMGIM94151.rgb.jpg/600x600bb.jpg',
  'lil peep': 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/cf/92/f5/cf92f5de-eb48-7348-60f1-3a8df3bf17f5/7423703241274.jpg/600x600bb.jpg',
};

export default function Sidebar({
  currentView,
  selectedPlaylistId,
  selectedArtist,
  onNavigate,
  onOpenCreate,
  onOpenImport,
  onOpenArtistStudio,
}) {
  const { playlists, deletePlaylist, getPlaylistTracks, followedArtists } = usePlaylists();
  const { isPlaying } = useAudio();

  const [resolvedPhotos, setResolvedPhotos] = useState({});

  useEffect(() => {
    (followedArtists || []).forEach(async (art) => {
      const cleanName = (art.name || '').toLowerCase().trim();
      if (!art.photo && !FALLBACK_ARTIST_PHOTOS[cleanName] && !resolvedPhotos[cleanName]) {
        const url = await resolveArtistAvatar(art.name);
        if (url) {
          setResolvedPhotos((prev) => ({ ...prev, [cleanName]: url }));
        }
      }
    });
  }, [followedArtists]);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [playlistToDelete, setPlaylistToDelete] = useState(null);
  const [libraryFilter, setLibraryFilter] = useState('all'); // 'all' | 'playlists' | 'artists'

  const customPlaylists = playlists.filter((p) => p.id !== 'liked-songs' && !p.isLikedPlaylist);

  // Unified Library items: Playlists & Followed Artists side-by-side (Matching Spotify Screenshot 3)
  const libraryItems = [];
  if (libraryFilter === 'all' || libraryFilter === 'playlists') {
    customPlaylists.forEach((pl) => {
      libraryItems.push({
        type: 'playlist',
        id: pl.id,
        name: pl.name,
        creator: pl.creator || (pl.isSpotifyImport ? 'Spotify' : 'You'),
        playlist: pl,
      });
    });
  }
  if (libraryFilter === 'all' || libraryFilter === 'artists') {
    (followedArtists || []).forEach((art) => {
      const cleanName = (art.name || '').toLowerCase();
      libraryItems.push({
        type: 'artist',
        id: art.id || art.name,
        name: art.name,
        photo: art.photo || resolvedPhotos[cleanName] || KNOWN_ARTISTS[cleanName]?.photo || FALLBACK_ARTIST_PHOTOS[cleanName] || null,
        artistId: art.id,
      });
    });
  }

  return (
    <aside className="hidden md:flex w-[240px] lg:w-[260px] flex-shrink-0 flex-col h-full select-none bg-[#0c0d10] rounded-xl border border-white/[0.06] p-3 text-neutral-300 relative z-30">
      
      {/* ── Brand with Official Dual-Vinyl Infinity Logo ── */}
      <div
        onClick={() => onNavigate('home')}
        className="px-2 pt-1 pb-4 flex items-center gap-2.5 text-white font-extrabold tracking-tight text-lg border-b border-white/[0.04] cursor-pointer hover:opacity-90 transition-opacity"
      >
        <VynityLogo className="w-7 h-7 flex-shrink-0" />
        <span className="tracking-tight">Vynity</span>
      </div>

      {/* ── Top Main Nav (Home, Search, Settings) ── */}
      <div className="space-y-1 pt-3 pb-3 border-b border-white/[0.04]">
        {/* Home */}
        <button
          onClick={() => onNavigate('home')}
          className={`w-full flex items-center gap-3.5 px-3 py-2 rounded-lg text-sm font-semibold transition-colors ${
            currentView === 'home'
              ? 'text-white bg-white/10'
              : 'text-neutral-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Home className={`w-4 h-4 ${currentView === 'home' ? 'text-white' : ''}`} />
          <span>Home</span>
        </button>

        {/* Search */}
        <button
          onClick={() => onNavigate('search')}
          className={`w-full flex items-center gap-3.5 px-3 py-2 rounded-lg text-sm font-semibold transition-colors ${
            currentView === 'search'
              ? 'text-white bg-white/10'
              : 'text-neutral-400 hover:text-white hover:bg-white/5'
          }`}
        >
          <Search className={`w-4 h-4 ${currentView === 'search' ? 'text-white' : ''}`} />
          <span>Search</span>
        </button>
      </div>

      {/* ── Your Library Section (Matching Spotify Screenshot 3) ── */}
      <div className="flex-1 flex flex-col min-h-0 pt-3 relative">
        <div className="flex items-center justify-between px-2 pb-2 relative">
          <button
            onClick={() => onNavigate('library')}
            className="flex items-center gap-2 text-sm font-bold text-neutral-300 hover:text-white transition-colors"
          >
            <Library className="w-4 h-4" />
            <span>Your Library</span>
          </button>

          <div className="relative">
            <button
              onClick={() => setIsMenuOpen((prev) => !prev)}
              className="p-1 rounded-full text-neutral-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Create playlist or import"
            >
              <Plus className="w-4 h-4" />
            </button>

            {/* Spotify Create Menu Popover */}
            <CreateMenuPopover
              isOpen={isMenuOpen}
              onClose={() => setIsMenuOpen(false)}
              onCreatePlaylist={onOpenCreate}
              onImportSpotify={onOpenImport}
              onOpenArtistStudio={onOpenArtistStudio}
            />
          </div>
        </div>

        {/* Library Sub-Pill Chips (Playlists vs Artists) */}
        <div className="flex items-center gap-1.5 px-2 pb-2">
          <button
            onClick={() => setLibraryFilter(libraryFilter === 'playlists' ? 'all' : 'playlists')}
            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
              libraryFilter === 'playlists'
                ? 'bg-white text-black'
                : 'bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white'
            }`}
          >
            Playlists
          </button>
          <button
            onClick={() => setLibraryFilter(libraryFilter === 'artists' ? 'all' : 'artists')}
            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
              libraryFilter === 'artists'
                ? 'bg-white text-black'
                : 'bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white'
            }`}
          >
            Artists
          </button>
        </div>

        {/* Scrollable Unified Library List: Playlists & Followed Artists side-by-side */}
        <div className="flex-1 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
          {libraryItems.length === 0 ? (
            <div className="space-y-3 px-1 py-2">
              {/* Card 1: Create your first playlist (Matching Spotify Screenshot 1) */}
              <div className="bg-[#242424] rounded-xl p-4 space-y-3 shadow-md">
                <p className="text-xs font-bold text-white">Create your first playlist</p>
                <p className="text-[11px] text-neutral-400">It's easy, we'll help you</p>
                <button
                  onClick={onOpenCreate}
                  className="px-4 py-1.5 rounded-full bg-white hover:bg-neutral-200 text-black font-bold text-xs transition-transform hover:scale-105 active:scale-95 shadow-sm cursor-pointer"
                >
                  Create playlist
                </button>
              </div>
            </div>
          ) : (
            libraryItems.map((item) => {
              if (item.type === 'artist') {
                const isSelected = currentView === 'artist' && selectedArtist === item.name;
                return (
                  <div
                    key={`side-artist-${item.id}`}
                    onClick={() => onNavigate('artist', null, item.name, null, item.artistId)}
                    className={`group flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-white/10 text-white font-semibold'
                        : 'text-neutral-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <div className="w-11 h-11 rounded-full overflow-hidden bg-neutral-800 flex items-center justify-center flex-shrink-0 shadow-sm border border-white/5 relative">
                      {item.photo ? (
                        <img
                          src={item.photo}
                          alt={item.name}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                            const fallback = e.currentTarget.parentElement?.querySelector('.avatar-fallback');
                            if (fallback) fallback.classList.remove('hidden');
                          }}
                        />
                      ) : null}
                      <div className={`avatar-fallback w-full h-full bg-white/10 flex items-center justify-center text-white font-bold text-xs ${item.photo ? 'hidden' : ''}`}>
                        {item.name ? item.name[0].toUpperCase() : 'A'}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-bold truncate leading-tight ${isSelected ? 'text-white font-extrabold' : 'text-white group-hover:underline'}`}>
                        {item.name}
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                        Artist
                      </div>
                    </div>
                  </div>
                );
              }

              // Playlist Item
              const pl = item.playlist;
              const isSelected = currentView === 'playlist' && selectedPlaylistId === pl.id;
              const plTracks = getPlaylistTracks(pl.id);

              return (
                <div
                  key={pl.id}
                  onClick={() => onNavigate('playlist', pl.id)}
                  className={`group flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-neutral-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <div className="w-11 h-11 rounded-md overflow-hidden flex-shrink-0 shadow-sm">
                    <PlaylistCover
                      playlist={pl}
                      tracks={plTracks}
                      className="w-full h-full"
                      iconSize="w-5 h-5"
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold truncate leading-tight text-white">
                      {pl.name}
                    </div>
                    <div className="text-[11px] text-neutral-400 truncate mt-0.5">
                      Playlist • {pl.creator || (pl.isSpotifyImport ? 'Spotify' : 'You')}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    {isSelected && isPlaying && (
                      <Volume2 className="w-3.5 h-3.5 text-white animate-pulse" />
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlaylistToDelete(pl);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 text-neutral-400 hover:text-red-400 transition-opacity cursor-pointer"
                      title="Delete playlist"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Confirmation Modal before Deleting */}
      <ConfirmDeleteModal
        isOpen={!!playlistToDelete}
        title="Delete from Your Library?"
        itemName={playlistToDelete?.name || 'this playlist'}
        onConfirm={() => {
          if (playlistToDelete) {
            deletePlaylist(playlistToDelete.id);
            setPlaylistToDelete(null);
          }
        }}
        onCancel={() => setPlaylistToDelete(null)}
      />
    </aside>
  );
}
