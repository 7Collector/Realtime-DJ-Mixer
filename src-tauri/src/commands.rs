use std::sync::Arc;
use std::sync::atomic::Ordering;
use uuid::Uuid;
use crate::models::{Library, Track, LoopRegion, Playlist};
use crate::state::{AppState, DecoderCommand, SendStream};
use crate::engine::mixer::MixerCommand;
use crate::engine::output::{get_audio_devices, find_device_by_name, build_output_stream, DeviceInfo};
use crate::library::{save_library, import_track};

#[tauri::command]
pub fn get_library(state: tauri::State<'_, AppState>) -> Library {
    let lib = state.library.lock().unwrap();
    lib.clone()
}

#[tauri::command]
pub fn import_tracks(
    state: tauri::State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<Track>, String> {
    let mut imported = Vec::new();
    let mut lib = state.library.lock().unwrap();

    for path in paths {
        // Avoid duplicate paths
        if lib.tracks.iter().any(|t| t.path == path) {
            continue;
        }

        match import_track(&path) {
            Ok(track) => {
                lib.tracks.push(track.clone());
                imported.push(track);
            }
            Err(e) => {
                eprintln!("Failed to import track at {}: {:?}", path, e);
            }
        }
    }

    if !imported.is_empty() {
        if let Err(e) = save_library(&lib) {
            eprintln!("Failed to save library: {:?}", e);
        }
    }

    Ok(imported)
}

#[tauri::command]
pub fn load_track(
    state: tauri::State<'_, AppState>,
    deck: String,
    track_id: String,
) -> Result<(), String> {
    let uuid = Uuid::parse_str(&track_id)
        .map_err(|e| format!("Invalid UUID: {:?}", e))?;
    
    let track = {
        let lib = state.library.lock().unwrap();
        lib.tracks.iter().find(|t| t.id == uuid).cloned()
    }.ok_or_else(|| "Track not found in library".to_string())?;

    let sender = match deck.as_str() {
        "a" => &state.deck_a_sender,
        "b" => &state.deck_b_sender,
        _ => return Err("Invalid deck ID".to_string()),
    };

    sender.send(DecoderCommand::Load(track))
        .map_err(|e| format!("Failed to send load command: {:?}", e))?;

    Ok(())
}

#[tauri::command]
pub fn play(state: tauri::State<'_, AppState>, deck: String) -> Result<(), String> {
    let sender = match deck.as_str() {
        "a" => &state.deck_a_sender,
        "b" => &state.deck_b_sender,
        _ => return Err("Invalid deck ID".to_string()),
    };
    sender.send(DecoderCommand::Play).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn pause(state: tauri::State<'_, AppState>, deck: String) -> Result<(), String> {
    let sender = match deck.as_str() {
        "a" => &state.deck_a_sender,
        "b" => &state.deck_b_sender,
        _ => return Err("Invalid deck ID".to_string()),
    };
    sender.send(DecoderCommand::Pause).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn set_pitch(state: tauri::State<'_, AppState>, deck: String, pitch: f64) -> Result<(), String> {
    let (atomics, sender) = match deck.as_str() {
        "a" => (&state.deck_a, &state.deck_a_sender),
        "b" => (&state.deck_b, &state.deck_b_sender),
        _ => return Err("Invalid deck ID".to_string()),
    };
    // pitch: 1.0 = normal, <1 = faster (higher pitch), >1 = slower (lower pitch)
    atomics.set_f32(&atomics.playback_rate, pitch as f32);
    // Send to decoder thread so the resampler ratio gets updated
    sender.send(DecoderCommand::SetPitch(pitch)).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn seek(state: tauri::State<'_, AppState>, deck: String, position_secs: f64) -> Result<(), String> {
    let sender = match deck.as_str() {
        "a" => &state.deck_a_sender,
        "b" => &state.deck_b_sender,
        _ => return Err("Invalid deck ID".to_string()),
    };
    sender.send(DecoderCommand::Seek(position_secs)).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn set_volume(state: tauri::State<'_, AppState>, deck: String, value: f32) -> Result<(), String> {
    let atomics = match deck.as_str() {
        "a" => &state.deck_a,
        "b" => &state.deck_b,
        _ => return Err("Invalid deck ID".to_string()),
    };
    atomics.set_f32(&atomics.volume, value);
    Ok(())
}

#[tauri::command]
pub fn set_eq(state: tauri::State<'_, AppState>, deck: String, band: String, value_db: f32) -> Result<(), String> {
    let atomics = match deck.as_str() {
        "a" => &state.deck_a,
        "b" => &state.deck_b,
        _ => return Err("Invalid deck ID".to_string()),
    };
    match band.as_str() {
        "low" => atomics.set_f32(&atomics.eq_low, value_db),
        "mid" => atomics.set_f32(&atomics.eq_mid, value_db),
        "high" => atomics.set_f32(&atomics.eq_high, value_db),
        _ => return Err("Invalid EQ band".to_string()),
    }
    Ok(())
}

#[tauri::command]
pub fn set_filter(state: tauri::State<'_, AppState>, deck: String, filter_hz: f32) -> Result<(), String> {
    let atomics = match deck.as_str() {
        "a" => &state.deck_a,
        "b" => &state.deck_b,
        _ => return Err("Invalid deck ID".to_string()),
    };
    // >0 = LPF cutoff, <0 = HPF cutoff, 0 = bypass
    atomics.set_f32(&atomics.filter_freq, filter_hz);
    Ok(())
}

#[tauri::command]
pub fn set_crossfader(state: tauri::State<'_, AppState>, value: f32) -> Result<(), String> {
    state.mixer.set_f32(&state.mixer.crossfader, value);
    Ok(())
}

#[tauri::command]
pub fn set_master_volume(state: tauri::State<'_, AppState>, value: f32) -> Result<(), String> {
    state.mixer.set_f32(&state.mixer.master_volume, value);
    Ok(())
}

#[tauri::command]
pub fn set_cue_source(state: tauri::State<'_, AppState>, deck: String) -> Result<(), String> {
    let b = match deck.as_str() {
        "a" => false,
        "b" => true,
        _ => return Err("Invalid deck ID".to_string()),
    };
    state.mixer.cue_source_deck.store(b, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn list_audio_devices() -> Vec<DeviceInfo> {
    get_audio_devices()
}

#[tauri::command]
pub fn set_output_device(
    state: tauri::State<'_, AppState>,
    bus: String,
    device_id: String,
) -> Result<(), String> {
    let device = find_device_by_name(&device_id)
        .ok_or_else(|| format!("Device not found: {}", device_id))?;

    match bus.as_str() {
        "master" => {
            // Drop old stream first
            let mut stream_guard = state.master_stream.lock().unwrap();
            *stream_guard = None;

            // Recreate buffer and stream
            let (prod, cons) = crate::engine::ring::create_buffer(4096);
            let stream = build_output_stream(&device, cons)
                .map_err(|e| format!("Failed to build master stream: {}", e))?;

            *stream_guard = Some(SendStream(stream));
            *state.master_device_id.lock().unwrap() = device_id;

            // Send new producer to mixer
            state.mixer_sender.send(MixerCommand::UpdateMaster(prod))
                .map_err(|e| format!("Failed to update Master in mixer: {:?}", e))?;
        }
        "cue" => {
            // Drop old stream first
            let mut stream_guard = state.cue_stream.lock().unwrap();
            *stream_guard = None;

            // Recreate buffer and stream
            let (prod, cons) = crate::engine::ring::create_buffer(4096);
            let stream = build_output_stream(&device, cons)
                .map_err(|e| format!("Failed to build cue stream: {}", e))?;

            *stream_guard = Some(SendStream(stream));
            *state.cue_device_id.lock().unwrap() = device_id;

            // Send new producer to mixer
            state.mixer_sender.send(MixerCommand::UpdateCue(prod))
                .map_err(|e| format!("Failed to update Cue in mixer: {:?}", e))?;
        }
        _ => return Err("Invalid bus ID".to_string()),
    }

    Ok(())
}

#[tauri::command]
pub fn start_recording(state: tauri::State<'_, AppState>, output_path: String) -> Result<(), String> {
    let mut recording_path_guard = state.recording_path.lock().unwrap();
    let mut active_flag_guard = state.recorder_active_flag.lock().unwrap();

    if active_flag_guard.is_some() {
        return Err("Already recording".to_string());
    }

    let (prod, cons) = crate::engine::ring::create_buffer(65536);
    let active_flag = Arc::new(std::sync::atomic::AtomicBool::new(true));
    let active_flag_clone = active_flag.clone();
    let path_clone = output_path.clone();

    std::thread::spawn(move || {
        crate::engine::recorder::run_recorder_thread(path_clone, cons, active_flag_clone);
    });

    state.mixer_sender.send(MixerCommand::StartRecording(prod))
        .map_err(|e| format!("Failed to send recording producer to mixer: {:?}", e))?;

    *recording_path_guard = Some(output_path);
    *active_flag_guard = Some(active_flag);
    state.mixer.recording.store(true, Ordering::SeqCst);

    Ok(())
}

#[tauri::command]
pub fn stop_recording(state: tauri::State<'_, AppState>) -> Result<(), String> {
    let mut recording_path_guard = state.recording_path.lock().unwrap();
    let mut active_flag_guard = state.recorder_active_flag.lock().unwrap();

    if let Some(active_flag) = active_flag_guard.take() {
        let _ = state.mixer_sender.send(MixerCommand::StopRecording);
        active_flag.store(false, Ordering::SeqCst);
        *recording_path_guard = None;
        state.mixer.recording.store(false, Ordering::SeqCst);
        Ok(())
    } else {
        Err("Not recording".to_string())
    }
}

#[tauri::command]
pub fn create_playlist(state: tauri::State<'_, AppState>, name: String) -> Result<Playlist, String> {
    let mut lib = state.library.lock().unwrap();
    let playlist = Playlist {
        id: Uuid::new_v4(),
        name,
        track_ids: Vec::new(),
    };
    lib.playlists.push(playlist.clone());
    save_library(&lib)?;
    Ok(playlist)
}

#[tauri::command]
pub fn add_to_playlist(
    state: tauri::State<'_, AppState>,
    playlist_id: String,
    track_id: String,
) -> Result<(), String> {
    let pid = Uuid::parse_str(&playlist_id).map_err(|e| e.to_string())?;
    let tid = Uuid::parse_str(&track_id).map_err(|e| e.to_string())?;

    let mut lib = state.library.lock().unwrap();
    let playlist = lib.playlists.iter_mut()
        .find(|p| p.id == pid)
        .ok_or_else(|| "Playlist not found".to_string())?;

    if !playlist.track_ids.contains(&tid) {
        playlist.track_ids.push(tid);
        save_library(&lib)?;
    }

    Ok(())
}

#[tauri::command]
pub fn set_cue_point(state: tauri::State<'_, AppState>, deck: String, index: u8) -> Result<(), String> {
    let atomics = match deck.as_str() {
        "a" => &state.deck_a,
        "b" => &state.deck_b,
        _ => return Err("Invalid deck".to_string()),
    };

    let track_id = {
        let guard = atomics.track_id.lock().unwrap();
        *guard
    };

    if let Some(tid) = track_id {
        let pos_secs = atomics.position_ms.load(Ordering::Relaxed) as f64 / 1000.0;
        
        // Update in library
        let mut lib = state.library.lock().unwrap();
        if let Some(track) = lib.tracks.iter_mut().find(|t| t.id == tid) {
            let idx = index as usize;
            if idx >= track.cue_points.len() {
                track.cue_points.resize(idx + 1, 0.0);
            }
            track.cue_points[idx] = pos_secs;
            save_library(&lib)?;
        }

        // Send SetCuePoint to decoder just for logging/sync
        let sender = match deck.as_str() {
            "a" => &state.deck_a_sender,
            "b" => &state.deck_b_sender,
            _ => unreachable!(),
        };
        let _ = sender.send(DecoderCommand::SetCuePoint(pos_secs));
    }

    Ok(())
}

#[tauri::command]
pub fn jump_to_cue(state: tauri::State<'_, AppState>, deck: String, index: u8) -> Result<(), String> {
    let atomics = match deck.as_str() {
        "a" => &state.deck_a,
        "b" => &state.deck_b,
        _ => return Err("Invalid deck".to_string()),
    };

    let track_id = {
        let guard = atomics.track_id.lock().unwrap();
        *guard
    };

    if let Some(tid) = track_id {
        let lib = state.library.lock().unwrap();
        if let Some(track) = lib.tracks.iter().find(|t| t.id == tid) {
            let idx = index as usize;
            if idx < track.cue_points.len() {
                let cue_pos = track.cue_points[idx];
                let sender = match deck.as_str() {
                    "a" => &state.deck_a_sender,
                    "b" => &state.deck_b_sender,
                    _ => unreachable!(),
                };
                sender.send(DecoderCommand::JumpToCue(cue_pos)).map_err(|e| e.to_string())?;
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub fn clear_cue(state: tauri::State<'_, AppState>, deck: String, index: u8) -> Result<(), String> {
    let atomics = match deck.as_str() {
        "a" => &state.deck_a,
        "b" => &state.deck_b,
        _ => return Err("Invalid deck".to_string()),
    };

    let track_id = {
        let guard = atomics.track_id.lock().unwrap();
        *guard
    };

    if let Some(tid) = track_id {
        let mut lib = state.library.lock().unwrap();
        if let Some(track) = lib.tracks.iter_mut().find(|t| t.id == tid) {
            let idx = index as usize;
            if idx < track.cue_points.len() {
                track.cue_points[idx] = 0.0;
                save_library(&lib)?;
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub fn set_loop(
    state: tauri::State<'_, AppState>,
    deck: String,
    start_secs: f64,
    end_secs: f64,
) -> Result<(), String> {
    let sender = match deck.as_str() {
        "a" => &state.deck_a_sender,
        "b" => &state.deck_b_sender,
        _ => return Err("Invalid deck".to_string()),
    };

    let region = LoopRegion { start_secs, end_secs };
    sender.send(DecoderCommand::SetLoop(region)).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn clear_loop(state: tauri::State<'_, AppState>, deck: String) -> Result<(), String> {
    let sender = match deck.as_str() {
        "a" => &state.deck_a_sender,
        "b" => &state.deck_b_sender,
        _ => return Err("Invalid deck".to_string()),
    };
    sender.send(DecoderCommand::ClearLoop).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn get_waveform_peaks(peaks_path: String) -> Result<Vec<f32>, String> {
    use std::fs::File;
    use std::io::Read;
    let mut file = File::open(peaks_path).map_err(|e| e.to_string())?;
    let mut content = String::new();
    file.read_to_string(&mut content).map_err(|e| e.to_string())?;
    let peaks: Vec<f32> = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    Ok(peaks)
}

#[tauri::command]
pub fn select_audio_files() -> Result<Vec<String>, String> {
    let files = rfd::FileDialog::new()
        .add_filter("Audio Files", &["mp3", "wav", "flac", "ogg", "m4a", "mp4"])
        .pick_files();
    
    match files {
        Some(paths) => {
            let paths_str = paths.into_iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect();
            Ok(paths_str)
        }
        None => Ok(Vec::new()),
    }
}


