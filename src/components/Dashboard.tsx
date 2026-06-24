import React from 'react';
import { MixerState, DeckState } from '../types';
import { Volume2, Headphones, Radio, ShieldCheck, Activity } from 'lucide-react';

interface DashboardProps {
  mixerState: MixerState | null;
  deckAState: DeckState | null;
  deckBState: DeckState | null;
  masterDevice: string;
  cueDevice: string;
}

export function Dashboard({ mixerState, deckAState, deckBState, masterDevice, cueDevice }: DashboardProps) {
  const crossfader = mixerState?.crossfader !== undefined ? mixerState.crossfader : 0.5;
  const masterVolume = mixerState?.master_volume !== undefined ? mixerState.master_volume : 0.8;
  const isRecording = mixerState?.recording || false;

  // Calculate split percentage
  const splitA = Math.round((1 - crossfader) * 100);
  const splitB = Math.round(crossfader * 100);

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-wrap justify-between items-center gap-4 text-xs border border-white/5 w-full">
      {/* Engine Status */}
      <div className="flex items-center gap-2">
        <Activity size={16} className="text-sky-400 animate-pulse" />
        <div className="flex flex-col">
          <span className="font-bold text-white uppercase tracking-wider text-[10px]">Engine status</span>
          <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1">
            <ShieldCheck size={10} />
            48.0 kHz | buffer 2048 | latency ~42ms
          </span>
        </div>
      </div>

      {/* Crossfader Telemetry */}
      <div className="flex flex-col gap-1 min-w-[120px]">
        <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider">Crossfader Split</span>
        <div className="w-full bg-black/40 h-2 rounded-full overflow-hidden flex">
          <div className="bg-cyan-500 h-full transition-all duration-75" style={{ width: `${splitA}%` }} />
          <div className="bg-rose-500 h-full transition-all duration-75" style={{ width: `${splitB}%` }} />
        </div>
        <div className="flex justify-between font-mono text-[9px] text-gray-400">
          <span>A: {splitA}%</span>
          <span>B: {splitB}%</span>
        </div>
      </div>

      {/* Audio Routing Telemetry */}
      <div className="flex gap-4">
        {/* Master Output */}
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
            <Volume2 size={14} />
          </div>
          <div className="flex flex-col max-w-[150px]">
            <span className="text-[9px] font-bold text-gray-500 uppercase">Master Device</span>
            <span className="text-[10px] text-white truncate font-mono" title={masterDevice}>
              {masterDevice || "Default Audio Output"}
            </span>
          </div>
        </div>

        {/* Cue Output */}
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400">
            <Headphones size={14} />
          </div>
          <div className="flex flex-col max-w-[150px]">
            <span className="text-[9px] font-bold text-gray-500 uppercase">Cue Device</span>
            <span className="text-[10px] text-white truncate font-mono" title={cueDevice}>
              {cueDevice || "Default Headphone Output"}
            </span>
          </div>
        </div>
      </div>

      {/* Recording status banner */}
      <div className="flex items-center gap-2 bg-black/30 px-3 py-1.5 rounded-xl border border-white/5">
        <div className={`w-2 h-2 rounded-full ${isRecording ? 'bg-red-500 animate-ping' : 'bg-gray-600'}`} />
        <span className="font-mono text-[10px] font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1">
          <Radio size={12} className="text-gray-400" />
          {isRecording ? "REC STREAMING LOCK-FREE" : "NOT RECORDING"}
        </span>
      </div>
    </div>
  );
}
