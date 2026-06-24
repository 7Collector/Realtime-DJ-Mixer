use std::fs::File;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub fn estimate_bpm(path: &str) -> Result<f32, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let hint = Hint::new();
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| e.to_string())?;
    let mut reader = probed.format;
    
    let s_track = reader.tracks()
        .iter()
        .find(|t| t.codec_params.codec != symphonia::core::codecs::CODEC_TYPE_NULL)
        .ok_or_else(|| "No audio track found".to_string())?;
        
    let track_id = s_track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&s_track.codec_params, &DecoderOptions::default())
        .map_err(|e| e.to_string())?;

    let source_rate = s_track.codec_params.sample_rate.unwrap_or(44100);

    // Decode first 60 seconds
    let max_samples = 60 * source_rate as usize;
    let mut samples = Vec::new();

    while let Ok(packet) = reader.next_packet() {
        if packet.track_id() == track_id {
            if let Ok(decoded) = decoder.decode(&packet) {
                let mut sample_buf = symphonia::core::audio::SampleBuffer::<f32>::new(
                    decoded.capacity() as u64,
                    *decoded.spec(),
                );
                let channels = decoded.spec().channels.count();
                sample_buf.copy_interleaved_ref(decoded);
                let s = sample_buf.samples();
                if channels == 1 {
                    for &val in s {
                        samples.push(val);
                    }
                } else if channels >= 2 {
                    for chunk in s.chunks(channels) {
                        let mono = (chunk[0] + chunk[1]) * 0.5;
                        samples.push(mono);
                    }
                }
            }
        }
        if samples.len() >= max_samples {
            break;
        }
    }

    if samples.is_empty() {
        return Err("No samples decoded".to_string());
    }

    // Envelope calculations
    let hop_size = 512;
    let frame_size = 1024;
    let mut energy = Vec::new();

    let mut i = 0;
    while i + frame_size <= samples.len() {
        let mut sum = 0.0;
        for j in 0..frame_size {
            let val = samples[i + j];
            sum += val * val;
        }
        energy.push(sum);
        i += hop_size;
    }

    if energy.len() < 10 {
        // Fallback for very short files
        return Ok(120.0);
    }

    // Compute rectified first difference (onset strength)
    let mut onset = Vec::with_capacity(energy.len());
    onset.push(0.0);
    for idx in 1..energy.len() {
        let diff = energy[idx] - energy[idx - 1];
        onset.push(diff.max(0.0));
    }

    // Autocorrelation limits for 60 to 180 BPM
    let t_hop = hop_size as f32 / source_rate as f32;
    let k_min = (60.0 / (180.0 * t_hop)).round() as usize;
    let k_max = (60.0 / (60.0 * t_hop)).round() as usize;

    let k_min = k_min.max(1);
    let k_max = k_max.min(onset.len() - 1);

    if k_min >= k_max {
        return Ok(120.0);
    }

    let mut max_acf = 0.0;
    let mut best_lag = 0;

    for k in k_min..=k_max {
        let mut sum = 0.0;
        for idx in 0..(onset.len() - k) {
            sum += onset[idx] * onset[idx + k];
        }
        if sum > max_acf {
            max_acf = sum;
            best_lag = k;
        }
    }

    if best_lag == 0 {
        return Ok(120.0);
    }

    let bpm = 60.0 / (best_lag as f32 * t_hop);
    // Standardize to realistic ranges or clamp
    let bpm = if bpm < 60.0 { bpm * 2.0 } else if bpm > 180.0 { bpm * 0.5 } else { bpm };

    Ok(bpm.clamp(60.0, 180.0))
}
