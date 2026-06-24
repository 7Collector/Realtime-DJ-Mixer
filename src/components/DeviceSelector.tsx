import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { DeviceInfo } from '../types';
import { Headphones, Volume2, RefreshCw } from 'lucide-react';

interface DeviceSelectorProps {
  masterDeviceId: string;
  cueDeviceId: string;
}

export function DeviceSelector({ masterDeviceId, cueDeviceId }: DeviceSelectorProps) {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchDevices = async () => {
    setLoading(true);
    try {
      const devList = await invoke<DeviceInfo[]>('list_audio_devices');
      setDevices(devList);
    } catch (err) {
      console.error("Failed to fetch audio devices:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDevices();
  }, []);

  const handleDeviceChange = async (bus: 'master' | 'cue', deviceId: string) => {
    try {
      await invoke('set_output_device', { bus, deviceId });
    } catch (err) {
      console.error(`Failed to set ${bus} device:`, err);
    }
  };

  return (
    <div className="glass-panel rounded-xl p-4 flex flex-col gap-4 text-sm w-full md:w-auto min-w-[280px]">
      <div className="flex justify-between items-center border-b border-white/5 pb-2">
        <h3 className="font-bold text-sky-400 uppercase tracking-wider text-xs">Audio Routing</h3>
        <button 
          onClick={fetchDevices} 
          disabled={loading}
          className="text-gray-400 hover:text-white transition duration-150 disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {/* Master Routing */}
      <div className="flex flex-col gap-1.5">
        <label className="flex items-center gap-1.5 text-xs text-gray-400 font-medium">
          <Volume2 size={14} className="text-emerald-400" />
          Master Output (Speakers)
        </label>
        <select
          value={masterDeviceId}
          onChange={(e) => handleDeviceChange('master', e.target.value)}
          className="bg-black/40 border border-white/10 rounded-lg py-1.5 px-3 text-white focus:outline-none focus:border-sky-500 cursor-pointer w-full text-xs"
        >
          {devices.length === 0 ? (
            <option value="">No devices found</option>
          ) : (
            devices.map((d) => (
              <option key={`master-${d.id}`} value={d.id}>
                {d.name}
              </option>
            ))
          )}
        </select>
      </div>

      {/* Cue Routing */}
      <div className="flex flex-col gap-1.5">
        <label className="flex items-center gap-1.5 text-xs text-gray-400 font-medium">
          <Headphones size={14} className="text-amber-400" />
          Cue Output (Headphones)
        </label>
        <select
          value={cueDeviceId}
          onChange={(e) => handleDeviceChange('cue', e.target.value)}
          className="bg-black/40 border border-white/10 rounded-lg py-1.5 px-3 text-white focus:outline-none focus:border-sky-500 cursor-pointer w-full text-xs"
        >
          {devices.length === 0 ? (
            <option value="">No devices found</option>
          ) : (
            devices.map((d) => (
              <option key={`cue-${d.id}`} value={d.id}>
                {d.name}
              </option>
            ))
          )}
        </select>
      </div>
    </div>
  );
}
