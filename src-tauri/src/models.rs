use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LoopRegion {
    pub start_secs: f64,
    pub end_secs: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Track {
    pub id: Uuid,
    pub path: String,
    pub title: String,
    pub artist: String,
    pub duration_secs: f64,
    pub bpm: Option<f32>,
    pub cue_points: Vec<f64>,
    pub loop_regions: Vec<LoopRegion>,
    pub waveform_peaks_path: Option<String>,
}

#[allow(dead_code)]
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeckState {
    pub deck_id: String, // "a" or "b"
    pub track_id: Option<Uuid>,
    pub position_secs: f64,
    pub playing: bool,
    pub volume: f32,           // 0.0 - 1.0
    pub eq_low: f32,           // dB, e.g. -26.0 - 6.0
    pub eq_mid: f32,
    pub eq_high: f32,
    pub pitch: f32,            // 1.0 = normal, <1 = faster, >1 = slower
    pub active_loop: Option<LoopRegion>,
}

#[allow(dead_code)]
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MixerState {
    pub crossfader: f32,       // 0.0 (full A) - 1.0 (full B)
    pub master_volume: f32,
    pub cue_source_deck: String, // "a" or "b"
    pub master_device_id: String,
    pub cue_device_id: String,
    pub recording: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Library {
    pub tracks: Vec<Track>,
    pub playlists: Vec<Playlist>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Playlist {
    pub id: Uuid,
    pub name: String,
    pub track_ids: Vec<Uuid>,
}
