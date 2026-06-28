use std::fs::File;
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::collections::VecDeque;
use std::time::Duration;
use symphonia::core::codecs::{Decoder, DecoderOptions};
use symphonia::core::formats::{FormatReader, FormatOptions, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use rubato::{Resampler, FftFixedInOut};

use crate::models::{Track, LoopRegion};
use crate::state::{DeckAtomics, DecoderCommand};
use crate::engine::ring::Producer;

pub fn run_decoder_thread(
    deck_id: String,
    atomics: Arc<DeckAtomics>,
    cmd_receiver: crossbeam_channel::Receiver<DecoderCommand>,
    mut producer: Producer<f32>,
) {
    let mut format_reader: Option<Box<dyn FormatReader>> = None;
    let mut decoder: Option<Box<dyn Decoder>> = None;
    let mut resampler: Option<FftFixedInOut<f32>> = None;
    let mut source_rate: u32 = 48000;
    let mut track_id: u32 = 0;
    let mut current_decode_samples: u64 = 0;
    let mut file_finished = false;
    let mut playing = false;

    let mut fifo_l: VecDeque<f32> = VecDeque::with_capacity(32768);
    let mut fifo_r: VecDeque<f32> = VecDeque::with_capacity(32768);

    let chunk_size = 1024;

    println!("[Decoder {}] Thread started", deck_id);

    loop {
        // 1. Get command
        let mut command = cmd_receiver.try_recv().ok();
        
        // If not playing or no track, block waiting for a command
        if command.is_none() && (!playing || format_reader.is_none()) {
            command = cmd_receiver.recv_timeout(Duration::from_millis(10)).ok();
        }

        if let Some(cmd) = command {
            match cmd {
                DecoderCommand::Load(track) => {
                    println!("[Decoder {}] Loading track: {}", deck_id, track.path);
                    file_finished = false;
                    fifo_l.clear();
                    fifo_r.clear();
                    current_decode_samples = 0;
                    atomics.position_ms.store(0, Ordering::SeqCst);
                    atomics.duration_ms.store((track.duration_secs * 1000.0) as u64, Ordering::SeqCst);
                    *atomics.track_id.lock().unwrap() = Some(track.id);
                    *atomics.active_loop.lock().unwrap() = None;

                    // Open file
                    let file = match File::open(&track.path) {
                        Ok(f) => f,
                        Err(e) => {
                            eprintln!("[Decoder {}] Failed to open file {}: {:?}", deck_id, track.path, e);
                            continue;
                        }
                    };
                    let mss = MediaSourceStream::new(Box::new(file), Default::default());
                    let hint = Hint::new();
                    let probed = match symphonia::default::get_probe()
                        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default()) {
                        Ok(p) => p,
                        Err(e) => {
                            eprintln!("[Decoder {}] Failed to probe format: {:?}", deck_id, e);
                            continue;
                        }
                    };
                    let reader = probed.format;
                    let s_track = match reader.tracks().iter().find(|t| t.codec_params.codec != symphonia::core::codecs::CODEC_TYPE_NULL) {
                        Some(t) => t,
                        None => {
                            eprintln!("[Decoder {}] No audio track found", deck_id);
                            continue;
                        }
                    };
                    track_id = s_track.id;
                    source_rate = s_track.codec_params.sample_rate.unwrap_or(48000);

                    let dec = match symphonia::default::get_codecs().make(&s_track.codec_params, &DecoderOptions::default()) {
                        Ok(d) => d,
                        Err(e) => {
                            eprintln!("[Decoder {}] Failed to create decoder: {:?}", deck_id, e);
                            continue;
                        }
                    };

                    format_reader = Some(reader);
                    decoder = Some(dec);

                    // Create resampler if needed
                    resampler = if source_rate != 48000 {
                        match FftFixedInOut::<f32>::new(source_rate as usize, 48000, chunk_size, 2) {
                            Ok(r) => Some(r),
                            Err(e) => {
                                eprintln!("[Decoder {}] Failed to create resampler: {:?}", deck_id, e);
                                None
                            }
                        }
                    } else {
                        None
                    };

                    atomics.flush_requested.store(true, Ordering::SeqCst);
                }
                DecoderCommand::Play => {
                    println!("[Decoder {}] Play command", deck_id);
                    if file_finished && fifo_l.is_empty() {
                        println!("[Decoder {}] Track was finished, restarting from beginning", deck_id);
                        if let (Some(reader), Some(dec)) = (&mut format_reader, &mut decoder) {
                            let seek_to = SeekTo::Time {
                                time: symphonia::core::units::Time::from(0.0),
                                track_id: Some(track_id),
                            };
                            if let Ok(_) = reader.seek(SeekMode::Coarse, seek_to) {
                                dec.reset();
                                fifo_l.clear();
                                fifo_r.clear();
                                file_finished = false;
                                current_decode_samples = 0;
                                atomics.position_ms.store(0, Ordering::SeqCst);
                                atomics.flush_requested.store(true, Ordering::SeqCst);
                            }
                        }
                    }
                    playing = true;
                    atomics.playing.store(true, Ordering::SeqCst);
                }
                DecoderCommand::Pause => {
                    println!("[Decoder {}] Pause command", deck_id);
                    playing = false;
                    atomics.playing.store(false, Ordering::SeqCst);
                }
                DecoderCommand::Seek(secs) => {
                    if let (Some(reader), Some(dec)) = (&mut format_reader, &mut decoder) {
                        println!("[Decoder {}] Seek to {} secs", deck_id, secs);
                        let seek_to = SeekTo::Time {
                            time: symphonia::core::units::Time::from(secs),
                            track_id: Some(track_id),
                        };
                        match reader.seek(SeekMode::Coarse, seek_to) {
                            Ok(_) => {
                                dec.reset();
                                fifo_l.clear();
                                fifo_r.clear();
                                file_finished = false;
                                current_decode_samples = (secs * source_rate as f64) as u64;
                                atomics.position_ms.store((secs * 1000.0) as u64, Ordering::SeqCst);
                                atomics.flush_requested.store(true, Ordering::SeqCst);
                            }
                            Err(e) => {
                                eprintln!("[Decoder {}] Seek error: {:?}", deck_id, e);
                            }
                        }
                    }
                }
                DecoderCommand::SetLoop(region) => {
                    println!("[Decoder {}] Set loop region: {} - {}", deck_id, region.start_secs, region.end_secs);
                    *atomics.active_loop.lock().unwrap() = Some(region);
                }
                DecoderCommand::ClearLoop => {
                    println!("[Decoder {}] Clear loop", deck_id);
                    *atomics.active_loop.lock().unwrap() = None;
                }
                DecoderCommand::SetCuePoint(secs) => {
                    println!("[Decoder {}] Set cue point at: {}", deck_id, secs);
                }
                DecoderCommand::JumpToCue(secs) => {
                    if let (Some(reader), Some(dec)) = (&mut format_reader, &mut decoder) {
                        println!("[Decoder {}] Jump to cue at {} secs", deck_id, secs);
                        let seek_to = SeekTo::Time {
                            time: symphonia::core::units::Time::from(secs),
                            track_id: Some(track_id),
                        };
                        match reader.seek(SeekMode::Coarse, seek_to) {
                            Ok(_) => {
                                dec.reset();
                                fifo_l.clear();
                                fifo_r.clear();
                                file_finished = false;
                                current_decode_samples = (secs * source_rate as f64) as u64;
                                atomics.position_ms.store((secs * 1000.0) as u64, Ordering::SeqCst);
                                atomics.flush_requested.store(true, Ordering::SeqCst);
                            }
                            Err(e) => {
                                eprintln!("[Decoder {}] Jump to cue seek error: {:?}", deck_id, e);
                            }
                        }
                    }
                }
            }
        }

        // 3. If playing, check loop markers
        let current_time_secs = current_decode_samples as f64 / source_rate as f64;
        let active_loop_region = {
            let guard = atomics.active_loop.lock().unwrap();
            guard.clone()
        };

        if let Some(loop_reg) = active_loop_region {
            if current_time_secs >= loop_reg.end_secs {
                if let (Some(reader), Some(dec)) = (&mut format_reader, &mut decoder) {
                    println!("[Decoder {}] Loop wrap: seeking back to {}", deck_id, loop_reg.start_secs);
                    let seek_to = SeekTo::Time {
                        time: symphonia::core::units::Time::from(loop_reg.start_secs),
                        track_id: Some(track_id),
                    };
                    if let Ok(_) = reader.seek(SeekMode::Coarse, seek_to) {
                        dec.reset();
                        fifo_l.clear();
                        fifo_r.clear();
                        file_finished = false;
                        current_decode_samples = (loop_reg.start_secs * source_rate as f64) as u64;
                        atomics.position_ms.store((loop_reg.start_secs * 1000.0) as u64, Ordering::SeqCst);
                    }
                }
            }
        }

        // 4. Decode next packet if we have space in the FIFO
        if !file_finished && fifo_l.len() < 16384 {
            if let (Some(reader), Some(dec)) = (&mut format_reader, &mut decoder) {
                match reader.next_packet() {
                    Ok(packet) => {
                        if packet.track_id() == track_id {
                            match dec.decode(&packet) {
                                Ok(decoded) => {
                                    let mut sample_buf = symphonia::core::audio::SampleBuffer::<f32>::new(
                                        decoded.capacity() as u64,
                                        *decoded.spec(),
                                    );
                                    let channels = decoded.spec().channels.count();
                                    let frames = decoded.frames() as u64;
                                    sample_buf.copy_interleaved_ref(decoded);
                                    let samples = sample_buf.samples();
                                    if channels == 1 {
                                        for &sample in samples {
                                            fifo_l.push_back(sample);
                                            fifo_r.push_back(sample);
                                        }
                                    } else if channels >= 2 {
                                        for chunk in samples.chunks(channels) {
                                            fifo_l.push_back(chunk[0]);
                                            fifo_r.push_back(chunk[1]);
                                        }
                                    }
                                    current_decode_samples += frames;
                                }
                                Err(e) => {
                                    eprintln!("[Decoder {}] Decode error: {:?}", deck_id, e);
                                }
                            }
                        }
                    }
                    Err(symphonia::core::errors::Error::IoError(ref e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => {
                        println!("[Decoder {}] Unexpected EOF", deck_id);
                        file_finished = true;
                    }
                    Err(e) => {
                        eprintln!("[Decoder {}] Reader error: {:?}", deck_id, e);
                        file_finished = true;
                    }
                }
            }
        }

        // 5. If we have finished decoding the file and the FIFO has leftovers, pad to chunk_size if resampler is present
        if file_finished && !fifo_l.is_empty() && resampler.is_some() && fifo_l.len() < chunk_size {
            while fifo_l.len() < chunk_size {
                fifo_l.push_back(0.0);
                fifo_r.push_back(0.0);
            }
        }

        // 6. Process resampling and push to ring buffer
        if let Some(ref mut resamp) = resampler {
            // Check if there is enough space in the output buffer to hold the max output size of the resampler
            let max_out_frames = resamp.output_frames_max();
            if fifo_l.len() >= chunk_size && producer.slots() >= 2 * max_out_frames {
                let mut input_l = Vec::with_capacity(chunk_size);
                let mut input_r = Vec::with_capacity(chunk_size);
                for _ in 0..chunk_size {
                    input_l.push(fifo_l.pop_front().unwrap());
                    input_r.push(fifo_r.pop_front().unwrap());
                }

                if let Ok(output) = resamp.process(&[input_l, input_r], None) {
                    let out_l = &output[0];
                    let out_r = &output[1];
                    let out_len = out_l.len();
                    for i in 0..out_len {
                        let _ = producer.push(out_l[i]);
                        let _ = producer.push(out_r[i]);
                    }
                }
            } else if producer.slots() < 2 * max_out_frames {
                // Ring buffer is full, sleep briefly
                std::thread::sleep(Duration::from_millis(5));
            }
        } else {
            // Source rate is 48000 (no resampling)
            if !fifo_l.is_empty() && producer.slots() >= 2 {
                let max_push = (producer.slots() / 2).min(fifo_l.len());
                for _ in 0..max_push {
                    let l = fifo_l.pop_front().unwrap();
                    let r = fifo_r.pop_front().unwrap();
                    let _ = producer.push(l);
                    let _ = producer.push(r);
                }
            } else if fifo_l.is_empty() && file_finished {
                // Loop has finished playing, auto-pause or loop
                if playing {
                    playing = false;
                    atomics.playing.store(false, Ordering::SeqCst);
                    println!("[Decoder {}] Track finished playing", deck_id);
                }
            } else {
                // Ring buffer is full, sleep briefly
                std::thread::sleep(Duration::from_millis(5));
            }
        }

        // If FIFO is empty and file is finished, pause
        if file_finished && fifo_l.is_empty() && playing {
            playing = false;
            atomics.playing.store(false, Ordering::SeqCst);
            println!("[Decoder {}] Track finished playing", deck_id);
        }
    }
}
