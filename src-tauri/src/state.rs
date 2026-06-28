use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use crossbeam_channel::Sender;
use uuid::Uuid;
use crate::models::{Library, Track, LoopRegion};
use crate::engine::mixer::MixerCommand;

pub struct DeckAtomics {
    pub playing: AtomicBool,
    pub volume: AtomicU32,       // f32 bits
    pub eq_low: AtomicU32,       // f32 bits (dB)
    pub eq_mid: AtomicU32,       // f32 bits (dB)
    pub eq_high: AtomicU32,      // f32 bits (dB)
    pub playback_rate: AtomicU32, // f32 bits — 1.0 = normal, <1 = faster, >1 = slower
    pub filter_freq: AtomicU32,   // f32 bits — >0 = LPF cutoff Hz, <0 = HPF cutoff Hz, 0 = bypass
    pub position_ms: AtomicU64,  // u64 ms
    pub duration_ms: AtomicU64,  // u64 ms
    pub flush_requested: AtomicBool,
    pub track_id: Mutex<Option<Uuid>>,
    pub active_loop: Mutex<Option<LoopRegion>>,
}

impl DeckAtomics {
    pub fn new() -> Self {
        Self {
            playing: AtomicBool::new(false),
            volume: AtomicU32::new(1.0f32.to_bits()),
            eq_low: AtomicU32::new(0.0f32.to_bits()),
            eq_mid: AtomicU32::new(0.0f32.to_bits()),
            eq_high: AtomicU32::new(0.0f32.to_bits()),
            playback_rate: AtomicU32::new(1.0f32.to_bits()),
            filter_freq: AtomicU32::new(0.0f32.to_bits()),
            position_ms: AtomicU64::new(0),
            duration_ms: AtomicU64::new(0),
            flush_requested: AtomicBool::new(false),
            track_id: Mutex::new(None),
            active_loop: Mutex::new(None),
        }
    }

    pub fn set_f32(&self, atom: &AtomicU32, value: f32) {
        atom.store(value.to_bits(), Ordering::Relaxed);
    }

    pub fn get_f32(&self, atom: &AtomicU32) -> f32 {
        f32::from_bits(atom.load(Ordering::Relaxed))
    }
}

pub struct MixerAtomics {
    pub crossfader: AtomicU32,      // f32 bits (0.0 to 1.0)
    pub master_volume: AtomicU32,   // f32 bits (0.0 to 1.0)
    pub cue_source_deck: AtomicBool, // false = A, true = B
    pub recording: AtomicBool,
}

impl MixerAtomics {
    pub fn new() -> Self {
        Self {
            crossfader: AtomicU32::new(0.5f32.to_bits()),
            master_volume: AtomicU32::new(1.0f32.to_bits()),
            cue_source_deck: AtomicBool::new(false),
            recording: AtomicBool::new(false),
        }
    }

    pub fn set_f32(&self, atom: &AtomicU32, value: f32) {
        atom.store(value.to_bits(), Ordering::Relaxed);
    }

    pub fn get_f32(&self, atom: &AtomicU32) -> f32 {
        f32::from_bits(atom.load(Ordering::Relaxed))
    }
}

#[derive(Clone, Debug)]
pub enum DecoderCommand {
    Load(Track),
    Play,
    Pause,
    Seek(f64),
    SetPitch(f64), // 1.0 = normal, <1 = faster, >1 = slower
    SetLoop(LoopRegion),
    ClearLoop,
    SetCuePoint(f64),
    JumpToCue(f64),
}

/// Wrapper to hold a cpal::Stream alive as a drop guard.
/// The inner field is never read directly — only constructed and dropped.
#[allow(dead_code)]
pub struct SendStream(pub cpal::Stream);
unsafe impl Send for SendStream {}
unsafe impl Sync for SendStream {}

pub struct AppState {
    pub library: Mutex<Library>,
    pub deck_a: Arc<DeckAtomics>,
    pub deck_b: Arc<DeckAtomics>,
    pub mixer: Arc<MixerAtomics>,
    pub deck_a_sender: Sender<DecoderCommand>,
    pub deck_b_sender: Sender<DecoderCommand>,
    pub mixer_sender: Sender<MixerCommand>,
    pub master_stream: Mutex<Option<SendStream>>,
    pub cue_stream: Mutex<Option<SendStream>>,
    pub master_device_id: Arc<Mutex<String>>,
    pub cue_device_id: Arc<Mutex<String>>,
    pub recording_path: Mutex<Option<String>>,
    pub recorder_active_flag: Mutex<Option<Arc<AtomicBool>>>,
}
