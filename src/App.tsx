import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useEngineEvents } from './hooks/useEngineEvents';
import { Library as LibraryType, DeviceInfo } from './types';
import { DeckControl } from './components/DeckControl';
import { MixerPanel } from './components/MixerPanel';
import { Library } from './components/Library';
import { DeviceSelector } from './components/DeviceSelector';
import { Dashboard } from './components/Dashboard';
import { Disc, Layers } from 'lucide-react';

export default function App() {
  const playbackState = useEngineEvents();
  const [library, setLibrary] = useState<LibraryType>({ tracks: [], playlists: [] });
  const [masterDevice, setMasterDevice] = useState('Default Audio Output');
  const [cueDevice, setCueDevice] = useState('Default Headphone Output');

  const fetchLibrary = async () => {
    try {
      const data = await invoke<LibraryType>('get_library');
      setLibrary(data);
    } catch (err) {
      console.error("Failed to load library:", err);
    }
  };

  const fetchDeviceSettings = async () => {
    // In Rust, we store device names in Mutexes, but we can query them or let the dashboard get it.
    // Let's list and see if we can find matches or we can expose a command.
    // For simplicity, we can fetch the active audio devices or we can call tauri commands.
    // Since AppState contains master_device_id and cue_device_id, let's look them up.
    // We can also just display what is in the playbackState if we want, or do a simple list look up.
    // Let's let the state provide the exact device IDs.
  };

  useEffect(() => {
    fetchLibrary();
  }, []);

  const deckAState = playbackState?.decks.a || null;
  const deckBState = playbackState?.decks.b || null;
  const mixerState = playbackState?.mixer || null;

  // Resolve full track metadata from the library based on the active track IDs
  const loadedTrackA = library.tracks.find((t) => t.id === deckAState?.track_id) || null;
  const loadedTrackB = library.tracks.find((t) => t.id === deckBState?.track_id) || null;

  return (
    <div className="min-h-screen bg-[#07080b] text-gray-300 flex flex-col p-4 md:p-6 gap-6 overflow-y-auto select-none">
      
      {/* Top Header & Dashboard Bar */}
      <header className="flex flex-col gap-4">
        <div className="flex justify-between items-center px-2">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/15 shadow-[0_0_15px_rgba(6,182,212,0.1)]">
              <Layers size={22} className="animate-pulse" />
            </div>
            <div>
              <h1 className="font-extrabold text-lg text-white tracking-widest uppercase flex items-center gap-2">
                ANTIGRAVITY <span className="text-sky-400 font-medium text-xs bg-sky-500/10 px-2 py-0.5 rounded-full border border-sky-500/10 tracking-normal">DJ MIXER</span>
              </h1>
              <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Real-Time DSP Deck Platform</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-bold text-gray-500 tracking-wider font-mono">20 HZ IPC LINK</span>
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]" />
          </div>
        </div>

        {/* Dashboard Status Telemetry Bar */}
        <Dashboard
          mixerState={mixerState}
          deckAState={deckAState}
          deckBState={deckBState}
          masterDevice={masterDevice}
          cueDevice={cueDevice}
        />
      </header>

      {/* Main DJ Cockpit Panel Grid */}
      <main className="flex flex-col lg:flex-row gap-6 w-full items-stretch">
        {/* Deck A Left Panel */}
        <DeckControl
          deckId="a"
          deckState={deckAState}
          loadedTrack={loadedTrackA}
        />

        {/* Center Mixer Strip Panel */}
        <MixerPanel
          deckAState={deckAState}
          deckBState={deckBState}
          mixerState={mixerState}
        />

        {/* Deck B Right Panel */}
        <DeckControl
          deckId="b"
          deckState={deckBState}
          loadedTrack={loadedTrackB}
        />
      </main>

      {/* Bottom Track Library & Output Device Configuration Section */}
      <section className="flex flex-col lg:flex-row gap-6 w-full items-stretch">
        {/* Track Library */}
        <Library
          currentTrackAId={deckAState?.track_id || null}
          currentTrackBId={deckBState?.track_id || null}
          onTrackLoaded={fetchLibrary}
        />
        
        {/* Sound card routing controls */}
        <DeviceSelector
          masterDeviceId={playbackState?.mixer.master_device_id || ""}
          cueDeviceId={playbackState?.mixer.cue_device_id || ""}
        />
      </section>

    </div>
  );
}
