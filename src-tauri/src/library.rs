use std::fs::{File, create_dir_all};
use std::io::{Read, Write};
use std::path::Path;
use uuid::Uuid;
use lofty::prelude::*;

use crate::models::{Library, Track};
use crate::bpm::estimate_bpm;
use crate::waveform::generate_peaks;

pub fn get_library_path() -> String {
    // Resolve from the app's current working directory (project root in dev, configurable in prod)
    std::env::current_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."))
        .join("library.json")
        .to_string_lossy()
        .to_string()
}

pub fn get_peaks_dir() -> String {
    std::env::current_dir()
        .unwrap_or_else(|_| std::path::PathBuf::from("."))
        .join(".peaks")
        .to_string_lossy()
        .to_string()
}

pub fn load_library() -> Library {
    let path_str = get_library_path();
    let path = Path::new(&path_str);
    if path.exists() {
        if let Ok(mut file) = File::open(path) {
            let mut content = String::new();
            if file.read_to_string(&mut content).is_ok() {
                if let Ok(lib) = serde_json::from_str::<Library>(&content) {
                    return lib;
                }
            }
        }
    }
    Library {
        tracks: Vec::new(),
        playlists: Vec::new(),
    }
}

pub fn save_library(library: &Library) -> Result<(), String> {
    let path_str = get_library_path();
    let content = serde_json::to_string_pretty(library)
        .map_err(|e| format!("Failed to serialize library: {:?}", e))?;
    
    let mut file = File::create(path_str)
        .map_err(|e| format!("Failed to create library file: {:?}", e))?;
        
    file.write_all(content.as_bytes())
        .map_err(|e| format!("Failed to write library file: {:?}", e))?;
        
    Ok(())
}

pub fn import_track(track_path: &str) -> Result<Track, String> {
    let path = Path::new(track_path);
    if !path.exists() {
        return Err(format!("File does not exist: {}", track_path));
    }

    // 1. Read metadata with lofty
    let tagged_file = lofty::read_from_path(track_path)
        .map_err(|e| format!("Failed to read metadata: {:?}", e))?;
        
    let properties = tagged_file.properties();
    let duration_secs = properties.duration().as_secs_f64();

    let mut title = String::new();
    let mut artist = String::new();

    if let Some(tag) = tagged_file.primary_tag() {
        title = tag.title().as_deref().unwrap_or("").to_string();
        artist = tag.artist().as_deref().unwrap_or("").to_string();
    } else if let Some(tag) = tagged_file.first_tag() {
        title = tag.title().as_deref().unwrap_or("").to_string();
        artist = tag.artist().as_deref().unwrap_or("").to_string();
    }

    if title.is_empty() {
        title = path.file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("Unknown Track")
            .to_string();
    }
    if artist.is_empty() {
        artist = "Unknown Artist".to_string();
    }

    let track_id = Uuid::new_v4();

    // 2. Estimate BPM offline
    let bpm = match estimate_bpm(track_path) {
        Ok(val) => Some(val),
        Err(e) => {
            eprintln!("BPM estimation failed for {}: {:?}", track_path, e);
            None
        }
    };

    // 3. Generate waveform peaks and save to a JSON file
    let peaks_dir_str = get_peaks_dir();
    create_dir_all(&peaks_dir_str)
        .map_err(|e| format!("Failed to create peaks directory: {:?}", e))?;

    let peaks_file_path = format!("{}/{}.json", peaks_dir_str, track_id);
    let peaks = match generate_peaks(track_path, 1000) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("Waveform generation failed for {}: {:?}", track_path, e);
            vec![0.0; 1000] // Empty/fallback waveform
        }
    };

    let peaks_json = serde_json::to_string(&peaks)
        .map_err(|e| format!("Failed to serialize peaks: {:?}", e))?;
        
    let mut file = File::create(&peaks_file_path)
        .map_err(|e| format!("Failed to create peaks file: {:?}", e))?;
        
    file.write_all(peaks_json.as_bytes())
        .map_err(|e| format!("Failed to write peaks file: {:?}", e))?;

    Ok(Track {
        id: track_id,
        path: track_path.to_string(),
        title,
        artist,
        duration_secs,
        bpm,
        cue_points: Vec::new(),
        loop_regions: Vec::new(),
        waveform_peaks_path: Some(peaks_file_path),
    })
}
