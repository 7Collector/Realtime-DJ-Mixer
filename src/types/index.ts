export interface LoopRegion {
  start_secs: number;
  end_secs: number;
}

export interface Track {
  id: string;
  path: string;
  title: string;
  artist: string;
  duration_secs: number;
  bpm: number | null;
  cue_points: number[];
  loop_regions: LoopRegion[];
  waveform_peaks_path: string | null;
}

export interface DeckState {
  deck_id: "a" | "b";
  track_id: string | null;
  position_secs: number;
  playing: boolean;
  volume: number;
  eq_low: number;
  eq_mid: number;
  eq_high: number;
  pitch: number;        // 1.0 = normal, <1 = faster, >1 = slower
  filter_freq: number;  // >0 = LPF cutoff Hz, <0 = HPF cutoff Hz, 0 = bypass
  active_loop: LoopRegion | null;
}

export interface MixerState {
  crossfader: number;
  master_volume: number;
  cue_source_deck: "a" | "b";
  recording: boolean;
  master_device_id: string;
  cue_device_id: string;
}

export interface Playlist {
  id: string;
  name: string;
  track_ids: string[];
}

export interface Library {
  tracks: Track[];
  playlists: Playlist[];
}

export interface PlaybackStatePayload {
  decks: {
    a: DeckState;
    b: DeckState;
  };
  mixer: MixerState;
}

export interface DeviceInfo {
  id: string;
  name: string;
}
