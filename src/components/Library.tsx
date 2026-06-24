import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Library as LibraryType, Track, Playlist } from '../types';
import { Music, FolderPlus, Play, Plus, Search, Folder, Disc, AlertCircle } from 'lucide-react';

interface LibraryProps {
  currentTrackAId: string | null;
  currentTrackBId: string | null;
  onTrackLoaded: () => void;
}

export function Library({ currentTrackAId, currentTrackBId, onTrackLoaded }: LibraryProps) {
  const [library, setLibrary] = useState<LibraryType>({ tracks: [], playlists: [] });
  const [searchQuery, setSearchQuery] = useState('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const fetchLibrary = async () => {
    try {
      const data = await invoke<LibraryType>('get_library');
      setLibrary(data);
    } catch (err) {
      console.error("Failed to load library:", err);
    }
  };

  useEffect(() => {
    fetchLibrary();
  }, []);

  const handleImport = async () => {
    setImporting(true);
    try {
      const selectedPaths = await invoke<string[]>('select_audio_files');
      if (selectedPaths && selectedPaths.length > 0) {
        await invoke('import_tracks', { paths: selectedPaths });
        await fetchLibrary();
      }
    } catch (err) {
      console.error("Failed to import tracks:", err);
    } finally {
      setImporting(false);
    }
  };

  const handleLoadTrack = async (deck: 'a' | 'b', trackId: string) => {
    try {
      await invoke('load_track', { deck, trackId });
      onTrackLoaded();
    } catch (err) {
      console.error(`Failed to load track to Deck ${deck.toUpperCase()}:`, err);
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;

    try {
      await invoke('create_playlist', { name: newPlaylistName.trim() });
      setNewPlaylistName('');
      await fetchLibrary();
    } catch (err) {
      console.error("Failed to create playlist:", err);
    }
  };

  const handleAddToPlaylist = async (playlistId: string, trackId: string) => {
    try {
      await invoke('add_to_playlist', { playlistId, trackId });
      await fetchLibrary();
    } catch (err) {
      console.error("Failed to add track to playlist:", err);
    }
  };

  const formatDuration = (secs: number): string => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  // Filter tracks by search query and selected playlist
  const filteredTracks = library.tracks.filter((track) => {
    const matchesSearch = 
      track.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      track.artist.toLowerCase().includes(searchQuery.toLowerCase());
      
    if (selectedPlaylistId) {
      const playlist = library.playlists.find(p => p.id === selectedPlaylistId);
      const inPlaylist = playlist?.track_ids.includes(track.id) || false;
      return matchesSearch && inPlaylist;
    }
    
    return matchesSearch;
  });

  return (
    <div className="glass-panel rounded-2xl p-5 flex flex-col md:flex-row gap-5 border border-white/5 flex-1 min-h-[350px]">
      
      {/* Playlists Left Panel */}
      <div className="flex flex-col gap-4 w-full md:w-56 shrink-0 border-r border-white/5 pr-0 md:pr-5">
        <h3 className="font-bold text-xs uppercase tracking-wider text-sky-400">Playlists</h3>
        
        {/* Create Playlist Form */}
        <form onSubmit={handleCreatePlaylist} className="flex gap-1.5">
          <input
            type="text"
            placeholder="New playlist..."
            value={newPlaylistName}
            onChange={(e) => setNewPlaylistName(e.target.value)}
            className="bg-black/30 border border-white/10 rounded-lg py-1 px-2.5 text-xs text-white focus:outline-none focus:border-sky-500 w-full"
          />
          <button 
            type="submit" 
            className="bg-sky-500 hover:bg-sky-400 text-black p-1.5 rounded-lg transition flex items-center justify-center cursor-pointer"
          >
            <Plus size={14} />
          </button>
        </form>

        {/* Playlists List */}
        <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[160px] md:max-h-[320px]">
          <button
            onClick={() => setSelectedPlaylistId(null)}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold transition cursor-pointer ${
              selectedPlaylistId === null 
                ? 'bg-white/10 text-white' 
                : 'text-gray-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Music size={14} />
            <span>All Tracks ({library.tracks.length})</span>
          </button>

          {library.playlists.map((pl) => (
            <button
              key={pl.id}
              onClick={() => setSelectedPlaylistId(pl.id)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-left text-xs font-bold transition cursor-pointer ${
                selectedPlaylistId === pl.id 
                  ? 'bg-white/10 text-white' 
                  : 'text-gray-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Folder size={14} />
              <span className="truncate flex-1">{pl.name}</span>
              <span className="text-[10px] text-gray-500 font-mono">({pl.track_ids.length})</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tracks Center Panel */}
      <div className="flex flex-col gap-4 flex-1 min-w-0">
        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          {/* Search bar */}
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search title, artist..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-black/30 border border-white/10 rounded-xl py-2 pl-9 pr-4 text-xs text-white focus:outline-none focus:border-sky-500 w-full"
            />
          </div>

          {/* Import Tracks Trigger */}
          <button
            onClick={handleImport}
            disabled={importing}
            className="bg-sky-500 hover:bg-sky-400 text-black font-bold text-xs h-9 px-4 rounded-xl flex items-center gap-1.5 transition shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FolderPlus size={14} />
            {importing ? "Importing..." : "IMPORT AUDIO"}
          </button>
        </div>

        {/* Tracks List */}
        <div className="flex-1 overflow-y-auto max-h-[300px] md:max-h-[400px] border border-white/5 rounded-xl bg-black/10">
          {filteredTracks.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center text-gray-500 gap-2">
              <AlertCircle size={32} className="opacity-40" />
              <p className="text-xs">No tracks found. Import some audio files to get started!</p>
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/5 text-gray-500 text-[10px] uppercase font-bold tracking-wider bg-black/20">
                  <th className="py-2 px-4 w-8"></th>
                  <th className="py-2 px-4">Title</th>
                  <th className="py-2 px-4">Artist</th>
                  <th className="py-2 px-4 text-right w-16">BPM</th>
                  <th className="py-2 px-4 text-right w-16">Time</th>
                  <th className="py-2 px-4 text-center w-36">Load Deck</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredTracks.map((track) => {
                  const isActiveA = currentTrackAId === track.id;
                  const isActiveB = currentTrackBId === track.id;
                  
                  return (
                    <tr 
                      key={track.id} 
                      className={`hover:bg-white/5 transition duration-150 ${
                        isActiveA ? 'bg-cyan-500/5' : isActiveB ? 'bg-rose-500/5' : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        {isActiveA ? (
                          <Disc size={14} className="text-cyan-400 animate-spin" />
                        ) : isActiveB ? (
                          <Disc size={14} className="text-rose-400 animate-spin" />
                        ) : (
                          <Music size={14} className="text-gray-600" />
                        )}
                      </td>
                      <td className="py-3 px-4 font-bold text-white max-w-[150px] truncate" title={track.title}>
                        {track.title}
                      </td>
                      <td className="py-3 px-4 text-gray-400 max-w-[120px] truncate" title={track.artist}>
                        {track.artist}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-gray-300">
                        {track.bpm ? track.bpm.toFixed(0) : "--"}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-gray-400">
                        {formatDuration(track.duration_secs)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex gap-1.5 justify-center">
                          <button
                            onClick={() => handleLoadTrack('a', track.id)}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                              isActiveA 
                                ? 'bg-cyan-500 border-cyan-500 text-black' 
                                : 'border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/10'
                            }`}
                          >
                            A
                          </button>
                          <button
                            onClick={() => handleLoadTrack('b', track.id)}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                              isActiveB 
                                ? 'bg-rose-500 border-rose-500 text-white' 
                                : 'border-rose-500/30 text-rose-400 hover:bg-rose-500/10'
                            }`}
                          >
                            B
                          </button>
                          
                          {/* Playlist Add Dropdown Helper */}
                          {library.playlists.length > 0 && (
                            <select
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleAddToPlaylist(e.target.value, track.id);
                                  e.target.value = ""; // Reset
                                }
                              }}
                              className="bg-black/30 border border-white/10 rounded-md py-0.5 px-1.5 text-[9px] text-gray-400 cursor-pointer focus:outline-none"
                              defaultValue=""
                            >
                              <option value="" disabled>+</option>
                              {library.playlists.map(pl => (
                                <option key={pl.id} value={pl.id}>+ {pl.name}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
