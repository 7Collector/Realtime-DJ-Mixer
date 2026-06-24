use std::fs::File;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub fn generate_peaks(path: &str, num_peaks: usize) -> Result<Vec<f32>, String> {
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
                        samples.push(val.abs());
                    }
                } else if channels >= 2 {
                        for chunk in s.chunks(channels) {
                            let mono = (chunk[0].abs() + chunk[1].abs()) * 0.5;
                            samples.push(mono);
                        }
                    }
                }
            }
        }

    if samples.is_empty() {
        return Err("No samples decoded".to_string());
    }

    // Downsample to num_peaks
    let mut peaks = Vec::with_capacity(num_peaks);
    let chunk_size = (samples.len() as f64 / num_peaks as f64).max(1.0);
    
    for i in 0..num_peaks {
        let start = (i as f64 * chunk_size) as usize;
        let end = (((i + 1) as f64 * chunk_size) as usize).min(samples.len());
        if start >= samples.len() {
            peaks.push(0.0);
            continue;
        }
        let mut max_val = 0.0f32;
        for j in start..end {
            if samples[j] > max_val {
                max_val = samples[j];
            }
        }
        peaks.push(max_val);
    }

    Ok(peaks)
}
