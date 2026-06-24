use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use hound::{WavWriter, WavSpec, SampleFormat};
use crate::engine::ring::Consumer;

pub fn run_recorder_thread(
    path: String,
    mut consumer: Consumer<f32>,
    active_flag: Arc<AtomicBool>,
) {
    let spec = WavSpec {
        channels: 2,
        sample_rate: 48000,
        bits_per_sample: 32,
        sample_format: SampleFormat::Float,
    };

    let mut writer = match WavWriter::create(&path, spec) {
        Ok(w) => w,
        Err(e) => {
            eprintln!("[Recorder] Failed to create WAV writer at {}: {:?}", path, e);
            active_flag.store(false, Ordering::SeqCst);
            return;
        }
    };

    println!("[Recorder] Recording started to {}", path);

    while active_flag.load(Ordering::SeqCst) || !consumer.is_empty() {
        let mut sample_written = false;
        
        while let Ok(sample) = consumer.pop() {
            if let Err(e) = writer.write_sample(sample) {
                eprintln!("[Recorder] Error writing sample: {:?}", e);
                break;
            }
            sample_written = true;
        }

        if !sample_written {
            // Sleep briefly when no samples are available
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    if let Err(e) = writer.finalize() {
        eprintln!("[Recorder] Error finalizing WAV file: {:?}", e);
    } else {
        println!("[Recorder] Recording finalized successfully");
    }
}
