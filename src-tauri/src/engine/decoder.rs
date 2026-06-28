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
use rubato::{Resampler, FastFixedIn, PolynomialDegree};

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
    let mut resampler: Option<FastFixedIn<f32>> = None;
    let mut source_rate: u32 = 48000;
    let mut track_id: u32 = 0;
    let mut current_decode_samples: u64 = 0;
    let mut file_finished = false;
    let mut playing = false;

    let mut fifo_l: VecDeque<f32> = VecDeque::with_capacity(32768);
    let mut fifo_r: VecDeque<f32> = VecDeque::with_capacity(32768);

    // Fixed chunk size for resampling — FastFixedIn always takes this many input frames
    let chunk_size = 1024;
    // Max output frames the resampler can produce per call (at max ratio)
    let mut max_output_frames: usize = 2048;

    println!("[Decoder {}] Thread started", deck_id);

    loop {
        // Track if any work was done this iteration — used to decide whether to sleep
        let mut did_work = false;

        // 1. Get command
        let mut command = cmd_receiver.try_recv().ok();
        
        // If not playing or no track, block waiting for a command
        if command.is_none() && (!playing || format_reader.is_none()) {
            command = cmd_receiver.recv_timeout(Duration::from_millis(10)).ok();
        }

        if let Some(cmd) = command {
            did_work = true;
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
                    // Reset pitch to neutral on new track
                    atomics.playback_rate.store(1.0f32.to_bits(), Ordering::Relaxed);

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

                    // Validate sample rate — refuse obviously bogus values
                    if !(8000..=192000).contains(&source_rate) {
                        eprintln!("[Decoder {}] Bogus sample rate {} Hz, defaulting to 48000", deck_id, source_rate);
                        source_rate = 48000;
                    }

                    let dec = match symphonia::default::get_codecs().make(&s_track.codec_params, &DecoderOptions::default()) {
                        Ok(d) => d,
                        Err(e) => {
                            eprintln!("[Decoder {}] Failed to create decoder: {:?}", deck_id, e);
                            continue;
                        }
                    };

                    format_reader = Some(reader);
                    decoder = Some(dec);

                    // Always create a FastFixedIn resampler (even at 48kHz) for pitch control.
                    // Base ratio = 48000 / source_rate — converts source to 48kHz at neutral pitch.
                    let base_ratio = 48000.0 / source_rate as f64;
                    match FastFixedIn::<f32>::new(
                        base_ratio,
                        1.5,  // max relative ratio — covers ±50% pitch range
                        PolynomialDegree::Cubic,
                        chunk_size,
                        2,
                    ) {
                        Ok(r) => {
                            println!("[Decoder {}] Resampler created: base_ratio={:.4}, source_rate={} Hz", deck_id, base_ratio, source_rate);
                            resampler = Some(r);
                            max_output_frames = resampler.as_ref().unwrap().output_frames_max();
                        }
                        Err(e) => {
                            eprintln!("[Decoder {}] Failed to create resampler: {:?}", deck_id, e);
                            // Without a resampler we can't play — mark error
                            continue;
                        }
                    }

                    atomics.flush_requested.store(true, Ordering::SeqCst);
                }
                DecoderCommand::SetPitch(pitch) => {
                    // pitch: 1.0 = normal, <1 = faster, >1 = slower
                    atomics.set_f32(&atomics.playback_rate, pitch as f32);
                    if let Some(ref mut resamp) = resampler {
                        // Ignore error — ratio bounds are handled by the frontend
                        let _ = resamp.set_resample_ratio_relative(pitch, true);
                    }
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
                                if let Some(ref mut resamp) = resampler {
                                    resamp.reset();
                                    // Re-apply pitch after reset
                                    let pitch = atomics.get_f32(&atomics.playback_rate);
                                    let _ = resamp.set_resample_ratio_relative(pitch as f64, false);
                                }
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
                                if let Some(ref mut resamp) = resampler {
                                    resamp.reset();
                                    let pitch = atomics.get_f32(&atomics.playback_rate);
                                    let _ = resamp.set_resample_ratio_relative(pitch as f64, false);
                                }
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
                                if let Some(ref mut resamp) = resampler {
                                    resamp.reset();
                                    let pitch = atomics.get_f32(&atomics.playback_rate);
                                    let _ = resamp.set_resample_ratio_relative(pitch as f64, false);
                                }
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

        // 3. Check for active loop — do this BEFORE the auto-stop checks so we don't
        //    accidentally stop while the loop seeks back and refills
        let has_active_loop = {
            let guard = atomics.active_loop.lock().unwrap();
            guard.is_some()
        };

        if playing && has_active_loop {
            let current_time_secs = current_decode_samples as f64 / source_rate as f64;
            let loop_reg = {
                let guard = atomics.active_loop.lock().unwrap();
                guard.clone()
            };

            if let Some(loop_reg) = loop_reg {
                if current_time_secs >= loop_reg.end_secs {
                    if let (Some(reader), Some(dec)) = (&mut format_reader, &mut decoder) {
                        println!("[Decoder {}] Loop wrap: seeking back to {}", deck_id, loop_reg.start_secs);
                        let seek_to = SeekTo::Time {
                            time: symphonia::core::units::Time::from(loop_reg.start_secs),
                            track_id: Some(track_id),
                        };
                        if let Ok(_) = reader.seek(SeekMode::Coarse, seek_to) {
                            dec.reset();
                            if let Some(ref mut resamp) = resampler {
                                resamp.reset();
                                let pitch = atomics.get_f32(&atomics.playback_rate);
                                let _ = resamp.set_resample_ratio_relative(pitch as f64, false);
                            }
                            fifo_l.clear();
                            fifo_r.clear();
                            file_finished = false;
                            current_decode_samples = (loop_reg.start_secs * source_rate as f64) as u64;
                            atomics.position_ms.store((loop_reg.start_secs * 1000.0) as u64, Ordering::SeqCst);
                            atomics.flush_requested.store(true, Ordering::SeqCst);
                            did_work = true;
                        }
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
                                    did_work = true;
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

        // 5. If we have finished decoding and the FIFO has leftovers, pad to chunk_size
        if file_finished && !fifo_l.is_empty() && fifo_l.len() < chunk_size {
            while fifo_l.len() < chunk_size {
                fifo_l.push_back(0.0);
                fifo_r.push_back(0.0);
            }
        }

        // 6. Process resampling and push to ring buffer
        // FastFixedIn always consumes chunk_size input frames and produces variable output.
        // We always have a resampler (created on Load) for pitch control.
        if let Some(ref mut resamp) = resampler {
            // Check if the ring buffer has enough space for max possible output
            if fifo_l.len() >= chunk_size && producer.slots() >= 2 * max_output_frames {
                let mut input_l = Vec::with_capacity(chunk_size);
                let mut input_r = Vec::with_capacity(chunk_size);
                for _ in 0..chunk_size {
                    input_l.push(fifo_l.pop_front().unwrap());
                    input_r.push(fifo_r.pop_front().unwrap());
                }

                match resamp.process(&[input_l, input_r], None) {
                    Ok(output) => {
                        let out_l = &output[0];
                        let out_r = &output[1];
                        let out_len = out_l.len();
                        for i in 0..out_len {
                            let _ = producer.push(out_l[i]);
                            let _ = producer.push(out_r[i]);
                        }
                        did_work = true;
                    }
                    Err(e) => {
                        eprintln!("[Decoder {}] Resample error: {:?}", deck_id, e);
                    }
                }
            } else if producer.slots() < 2 * max_output_frames {
                // Ring buffer is full, sleep briefly
                std::thread::sleep(Duration::from_millis(5));
            }
        }

        // 7. Auto-stop only when: no loop is active, file is finished, and FIFO is drained
        if !has_active_loop && file_finished && fifo_l.is_empty() && playing {
            playing = false;
            atomics.playing.store(false, Ordering::SeqCst);
            println!("[Decoder {}] Track finished playing", deck_id);
        }

        // 8. If no work was done and we're playing, briefly yield CPU
        //    to avoid spinning at 100% on one core
        if playing && !did_work {
            std::thread::sleep(Duration::from_millis(1));
        }
    }
}
