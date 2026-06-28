mod models;
mod state;
mod commands;
mod library;
mod waveform;
mod bpm;
mod engine;

use std::sync::Arc;
use std::sync::atomic::Ordering;
use tauri::Emitter;
use crate::state::{AppState, DeckAtomics, MixerAtomics};
use crate::engine::start_engine;
use crate::library::load_library;
use cpal::traits::{DeviceTrait, HostTrait};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 1. Initialize atomics and state
    let deck_a = Arc::new(DeckAtomics::new());
    let deck_b = Arc::new(DeckAtomics::new());
    let mixer = Arc::new(MixerAtomics::new());

    // 2. Start engine
    let (channels, master_stream, cue_stream) = start_engine(deck_a.clone(), deck_b.clone(), mixer.clone());

    // Get default device names
    let host = cpal::default_host();
    let default_master = host.default_output_device().and_then(|d| d.name().ok()).unwrap_or_default();
    let default_cue = host.default_output_device().and_then(|d| d.name().ok()).unwrap_or_default();

    let deck_a_emit = deck_a.clone();
    let deck_b_emit = deck_b.clone();
    let mixer_emit = mixer.clone();
    let master_device_id_emit = Arc::new(std::sync::Mutex::new(default_master.clone()));
    let cue_device_id_emit = Arc::new(std::sync::Mutex::new(default_cue.clone()));

    // 3. Create app state
    let app_state = AppState {
        library: std::sync::Mutex::new(load_library()),
        deck_a: deck_a.clone(),
        deck_b: deck_b.clone(),
        mixer: mixer.clone(),
        deck_a_sender: channels.deck_a_sender,
        deck_b_sender: channels.deck_b_sender,
        mixer_sender: channels.mixer_sender,
        master_stream: std::sync::Mutex::new(Some(state::SendStream(master_stream))),
        cue_stream: std::sync::Mutex::new(Some(state::SendStream(cue_stream))),
        master_device_id: master_device_id_emit.clone(),
        cue_device_id: cue_device_id_emit.clone(),
        recording_path: std::sync::Mutex::new(None),
        recorder_active_flag: std::sync::Mutex::new(None),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            commands::get_library,
            commands::import_tracks,
            commands::load_track,
            commands::play,
            commands::pause,
            commands::seek,
            commands::set_volume,
            commands::set_eq,
            commands::set_crossfader,
            commands::set_filter,
            commands::set_master_volume,
            commands::set_cue_source,
            commands::list_audio_devices,
            commands::set_output_device,
            commands::start_recording,
            commands::stop_recording,
            commands::create_playlist,
            commands::add_to_playlist,
            commands::set_cue_point,
            commands::jump_to_cue,
            commands::clear_cue,
            commands::set_pitch,
            commands::set_loop,
            commands::clear_loop,
            commands::get_waveform_peaks,
            commands::select_audio_files,
        ])
        .setup(move |app| {
            let app_handle = app.handle().clone();

            // Spawn 20 Hz state emitter loop
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(std::time::Duration::from_millis(50));

                    let track_a = {
                        let guard = deck_a_emit.track_id.lock().unwrap();
                        *guard
                    };
                    let loop_a = {
                        let guard = deck_a_emit.active_loop.lock().unwrap();
                        guard.clone()
                    };
                    let pos_a = deck_a_emit.position_ms.load(Ordering::Relaxed) as f64 / 1000.0;
                    
                    let track_b = {
                        let guard = deck_b_emit.track_id.lock().unwrap();
                        *guard
                    };
                    let loop_b = {
                        let guard = deck_b_emit.active_loop.lock().unwrap();
                        guard.clone()
                    };
                    let pos_b = deck_b_emit.position_ms.load(Ordering::Relaxed) as f64 / 1000.0;

                    let cue_b = mixer_emit.cue_source_deck.load(Ordering::Relaxed);
                    let master_dev = master_device_id_emit.lock().unwrap().clone();
                    let cue_dev = cue_device_id_emit.lock().unwrap().clone();

                    // Emit state
                    let payload = serde_json::json!({
                        "decks": {
                            "a": {
                                "deck_id": "a",
                                "track_id": track_a,
                                "position_secs": pos_a,
                                "playing": deck_a_emit.playing.load(Ordering::Relaxed),
                                "volume": deck_a_emit.get_f32(&deck_a_emit.volume),
                                "eq_low": deck_a_emit.get_f32(&deck_a_emit.eq_low),
                                "eq_mid": deck_a_emit.get_f32(&deck_a_emit.eq_mid),
                                "eq_high": deck_a_emit.get_f32(&deck_a_emit.eq_high),
                                "pitch": deck_a_emit.get_f32(&deck_a_emit.playback_rate),
                                "filter_freq": deck_a_emit.get_f32(&deck_a_emit.filter_freq),
                                "active_loop": loop_a,
                            },
                            "b": {
                                "deck_id": "b",
                                "track_id": track_b,
                                "position_secs": pos_b,
                                "playing": deck_b_emit.playing.load(Ordering::Relaxed),
                                "volume": deck_b_emit.get_f32(&deck_b_emit.volume),
                                "eq_low": deck_b_emit.get_f32(&deck_b_emit.eq_low),
                                "eq_mid": deck_b_emit.get_f32(&deck_b_emit.eq_mid),
                                "eq_high": deck_b_emit.get_f32(&deck_b_emit.eq_high),
                                "pitch": deck_b_emit.get_f32(&deck_b_emit.playback_rate),
                                "filter_freq": deck_b_emit.get_f32(&deck_b_emit.filter_freq),
                                "active_loop": loop_b,
                            }
                        },
                        "mixer": {
                            "crossfader": mixer_emit.get_f32(&mixer_emit.crossfader),
                            "master_volume": mixer_emit.get_f32(&mixer_emit.master_volume),
                            "cue_source_deck": if cue_b { "b" } else { "a" },
                            "recording": mixer_emit.recording.load(Ordering::Relaxed),
                            "master_device_id": master_dev,
                            "cue_device_id": cue_dev,
                        }
                    });

                    let _ = app_handle.emit("playback_state", payload);
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
