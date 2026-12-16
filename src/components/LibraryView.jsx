import React, { useState } from 'react';
import {
  Play,
  Plus,
  Trash2,
  List,
  Grid,
  Search,
  ArrowUpDown,
} from 'lucide-react';
import { usePlaylists } from '../context/PlaylistContext';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import PlaylistCover from './PlaylistCover';
import CreateMenuPopover from './CreateMenuPopover';

export default function LibraryView({
  onSelectPlaylist,
  onNavigateArtist,
  onOpenCreate,
  onOpenImport,
  onOpenStudio,
}) {
  const { playlists, deletePlaylist, getPlaylistTracks, followedArtists = [] } = usePlaylists();
  const [playlistToDelete, setPlaylistToDelete] = useState(null);
  const [filterType, setFilterType] = useState('all'); // 'all' | 'playlists' | 'artists'
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'grid'
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCreateMenuOpen, setIsCreateMenuOpen] = useState(false);

  const custom = playlists.filter((p) => !p.isLikedPlaylist && p.id !== 'liked-songs');

  const filteredPlaylists = custom.filter((pl) => {
    if (!searchQuery) return true;
    return pl.name.toLowerCase().includes(searchQuery.toLowerCase());
  });

  const filteredArtists = (followedArtists || []).filter((art) => {
    if (!searchQuery) return true;
    return (art.name || '').toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div className="p-4 sm:p-8 space-y-5 text-white select-none max-w-7xl mx-auto pb-32">
      {/* ── Spotify Header: Title + Search & Plus Buttons ── */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
          Your Library
        </h1>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsSearchOpen((p) => !p)}
            className="p-2 rounded-full hover:bg-white/10 active:scale-95 text-neutral-300 hover:text-white transition-all cursor-pointer"
            title="Search in library"
          >
            <Search className="w-5 h-5" />
          </button>

          <div className="relative">
            <button
              onClick={() => setIsCreateMenuOpen((p) => !p)}
              className="p-2 rounded-full hover:bg-white/10 active:scale-95 text-neutral-300 hover:text-white transition-all cursor-pointer"
              title="Create or import"
            >
              <Plus className="w-6 h-6 stroke-[2]" />
            </button>
            <CreateMenuPopover
              isOpen={isCreateMenuOpen}
              onClose={() => setIsCreateMenuOpen(false)}
              onCreatePlaylist={() => {
                setIsCreateMenuOpen(false);
                onOpenCreate && onOpenCreate();
              }}
              onImportSpotify={() => {
                setIsCreateMenuOpen(false);
                onOpenImport && onOpenImport();
              }}
              onOpenArtistStudio={() => {
                setIsCreateMenuOpen(false);
                onOpenStudio && onOpenStudio();
              }}
            />
          </div>
        </div>
      </div>

      {/* ── Search Input (Expandable) ── */}
      {isSearchOpen && (
        <div className="relative animate-fade-in">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search in Your Library..."
            className="w-full pl-9 pr-4 py-2 bg-[#242424] text-white rounded-lg text-sm border border-white/10 focus:outline-none focus:border-white transition-all"
            autoFocus
          />
        </div>
      )}

      {/* ── Spotify Mobile Filter Chips Row ── */}
      <div className="flex items-center gap-2 overflow-x-auto scrollbar-none py-1">
        <button
          onClick={() => setFilterType('all')}
          className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
            filterType === 'all'
              ? 'bg-white text-black shadow-sm'
              : 'bg-[#242424] hover:bg-[#333] text-white border border-white/5'
          }`}
        >
          All
        </button>
        <button
          onClick={() => setFilterType('playlists')}
          className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
            filterType === 'playlists'
              ? 'bg-white text-black shadow-sm'
              : 'bg-[#242424] hover:bg-[#333] text-white border border-white/5'
          }`}
        >
          Playlists
        </button>
        <button
          onClick={() => setFilterType('artists')}
          className={`px-3.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
            filterType === 'artists'
              ? 'bg-white text-black shadow-sm'
              : 'bg-[#242424] hover:bg-[#333] text-white border border-white/5'
          }`}
        >
          Artists
        </button>
      </div>

      {/* ── Sort & Layout Mode Row (Matching Screenshot 3) ── */}
      <div className="flex items-center justify-between text-xs text-neutral-400 pt-1 border-b border-white/[0.06] pb-2">
        <div className="flex items-center gap-1.5 font-bold text-white hover:text-white cursor-pointer">
          <ArrowUpDown className="w-3.5 h-3.5" />
          <span>Recents</span>
        </div>

        <button
          onClick={() => setViewMode((p) => (p === 'list' ? 'grid' : 'list'))}
          className="p-1 hover:text-white transition-colors cursor-pointer"
          title={viewMode === 'list' ? 'Switch to Grid' : 'Switch to List'}
        >
          {viewMode === 'list' ? <Grid className="w-4 h-4" /> : <List className="w-4 h-4" />}
        </button>
      </div>

      {/* ── Library Content (Artists vs Playlists) ── */}
      {filterType === 'artists' ? (
        filteredArtists.length === 0 ? (
          <div className="text-center py-12 space-y-3">
            <p className="text-sm text-neutral-400">
              {searchQuery ? 'No followed artists match your search.' : 'You haven’t followed any artists yet.'}
            </p>
            <p className="text-xs text-neutral-500 max-w-sm mx-auto">
              Follow artists on Vynity or connect your Spotify account to import all your followed artists automatically.
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={onOpenImport}
                className="px-5 py-2 rounded-full bg-white text-black text-xs font-bold hover:scale-105 active:scale-95 transition-all shadow-md cursor-pointer"
              >
                Import / Sync Artists
              </button>
            </div>
          </div>
        ) : viewMode === 'list' ? (
          /* Artists List Mode */
          <div className="space-y-1">
            {filteredArtists.map((art) => (
              <div
                key={art.id || art.name}
                onClick={() => onNavigateArtist && onNavigateArtist(art.name, art.id)}
                className="group flex items-center justify-between p-2 -mx-2 rounded-lg hover:bg-white/10 active:bg-white/15 transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-14 h-14 rounded-full overflow-hidden flex-shrink-0 bg-neutral-800 shadow-md flex items-center justify-center border border-white/5">
                    {art.photo ? (
                      <img src={art.photo} alt={art.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-lg font-bold text-neutral-300">
                        {(art.name || '?')[0].toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate leading-snug group-hover:underline">
                      {art.name}
                    </p>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">
                      Artist
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Artists Grid Mode */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {filteredArtists.map((art) => (
              <div
                key={art.id || art.name}
                onClick={() => onNavigateArtist && onNavigateArtist(art.name, art.id)}
                className="group bg-[#181818] hover:bg-[#282828] p-4 rounded-xl transition-all cursor-pointer flex flex-col items-center text-center shadow-md"
              >
                <div className="relative w-full aspect-square rounded-full overflow-hidden mb-3 shadow-md bg-neutral-900 border border-white/5 flex items-center justify-center">
                  {art.photo ? (
                    <img
                      src={art.photo}
                      alt={art.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <span className="text-2xl font-bold text-neutral-400">
                      {(art.name || '?')[0].toUpperCase()}
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-white truncate w-full group-hover:underline">
                  {art.name}
                </p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Artist
                </p>
              </div>
            ))}
          </div>
        )
      ) : (filteredPlaylists.length === 0 && (filterType === 'playlists' || filteredArtists.length === 0)) ? (
        <div className="text-center py-12 space-y-3">
          <p className="text-sm text-neutral-400">
            {searchQuery ? 'No items match your search.' : 'You haven’t added any playlists or artists yet.'}
          </p>
          <div className="flex items-center justify-center gap-3">
            <button
              onClick={() => setIsCreateMenuOpen(true)}
              className="px-5 py-2 rounded-full bg-white text-black text-xs font-bold hover:scale-105 active:scale-95 transition-all shadow-md cursor-pointer"
            >
              Create Playlist
            </button>
            <button
              onClick={onOpenImport}
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-all border border-white/10 cursor-pointer"
            >
              Import Playlist
            </button>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        /* ── List Mode (Authentic Spotify Mobile List Layout) ── */
        <div className="space-y-1">
          {/* Playlists */}
          {filteredPlaylists.map((pl) => {
            const plTracks = getPlaylistTracks(pl.id);

            return (
              <div
                key={pl.id}
                onClick={() => onSelectPlaylist(pl.id)}
                className="group flex items-center justify-between p-2 -mx-2 rounded-lg hover:bg-white/10 active:bg-white/15 transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <div className="w-14 h-14 rounded-md overflow-hidden flex-shrink-0 bg-neutral-900 shadow-md">
                    <PlaylistCover
                      playlist={pl}
                      tracks={plTracks}
                      className="w-full h-full object-cover"
                      iconSize="w-6 h-6"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate leading-snug group-hover:text-white">
                      {pl.name}
                    </p>
                    <p className="text-xs text-neutral-400 truncate mt-0.5">
                      Playlist • {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setPlaylistToDelete(pl);
                    }}
                    className="p-2 rounded-full text-neutral-400 hover:text-rose-400 hover:bg-white/10 transition-colors cursor-pointer"
                    title="Delete playlist"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Followed Artists in 'all' filter */}
          {filterType === 'all' && filteredArtists.map((art) => (
            <div
              key={`all-art-${art.id || art.name}`}
              onClick={() => onNavigateArtist && onNavigateArtist(art.name, art.id)}
              className="group flex items-center justify-between p-2 -mx-2 rounded-lg hover:bg-white/10 active:bg-white/15 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <div className="w-14 h-14 rounded-full overflow-hidden flex-shrink-0 bg-neutral-800 shadow-md flex items-center justify-center border border-white/5">
                  {art.photo ? (
                    <img src={art.photo} alt={art.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-lg font-bold text-neutral-300">
                      {(art.name || '?')[0].toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-white truncate leading-snug group-hover:underline">
                    {art.name}
                  </p>
                  <p className="text-xs text-neutral-400 truncate mt-0.5">
                    Artist
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* ── Grid Mode ── */
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {filteredPlaylists.map((pl) => {
            const plTracks = getPlaylistTracks(pl.id);

            return (
              <div
                key={pl.id}
                onClick={() => onSelectPlaylist(pl.id)}
                className="group bg-[#181818] hover:bg-[#282828] p-3 rounded-lg transition-all cursor-pointer flex flex-col justify-between shadow-md"
              >
                <div>
                  <div className="relative aspect-square rounded-md overflow-hidden mb-2.5 shadow-md bg-neutral-900 border border-white/5 flex items-center justify-center">
                    <PlaylistCover
                      playlist={pl}
                      tracks={plTracks}
                      className="w-full h-full transition-transform duration-300 group-hover:scale-105"
                      iconSize="w-10 h-10"
                    />

                    <div className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 hover:scale-105 transition-all">
                      <Play className="w-4 h-4 fill-black text-black ml-0.5" />
                    </div>
                  </div>

                  <p className="text-xs font-bold text-white truncate group-hover:underline">
                    {pl.name}
                  </p>
                  <p className="text-[11px] text-neutral-400 mt-0.5">
                    Playlist
                  </p>
                </div>
              </div>
            );
          })}

          {/* Followed Artists in 'all' grid */}
          {filterType === 'all' && filteredArtists.map((art) => (
            <div
              key={`all-grid-art-${art.id || art.name}`}
              onClick={() => onNavigateArtist && onNavigateArtist(art.name, art.id)}
              className="group bg-[#181818] hover:bg-[#282828] p-3 rounded-lg transition-all cursor-pointer flex flex-col items-center text-center shadow-md justify-between"
            >
              <div className="w-full">
                <div className="relative w-full aspect-square rounded-full overflow-hidden mb-2.5 shadow-md bg-neutral-900 border border-white/5 flex items-center justify-center">
                  {art.photo ? (
                    <img
                      src={art.photo}
                      alt={art.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <span className="text-2xl font-bold text-neutral-400">
                      {(art.name || '?')[0].toUpperCase()}
                    </span>
                  )}
                </div>
                <p className="text-xs font-bold text-white truncate group-hover:underline">
                  {art.name}
                </p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  Artist
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={!!playlistToDelete}
        title="Delete from Your Library?"
        itemName={playlistToDelete?.name || 'this playlist'}
        contextName="Your Library"
        onConfirm={() => {
          if (playlistToDelete) {
            deletePlaylist(playlistToDelete.id);
            setPlaylistToDelete(null);
          }
        }}
        onCancel={() => setPlaylistToDelete(null)}
      />
    </div>
  );
}
