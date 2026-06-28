use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use crate::state::{DeckAtomics, MixerAtomics};
use crate::engine::ring::{Consumer, Producer};
use crate::engine::eq::ThreeBandEq;
use crate::engine::crossfade::crossfade_gains;

pub enum MixerCommand {
    StartRecording(Producer<f32>),
    StopRecording,
    UpdateMaster(Producer<f32>),
    UpdateCue(Producer<f32>),
}

pub fn run_mixer_thread(
    deck_a_atomics: Arc<DeckAtomics>,
    deck_b_atomics: Arc<DeckAtomics>,
    mixer_atomics: Arc<MixerAtomics>,
    mut deck_a_consumer: Consumer<f32>,
    mut deck_b_consumer: Consumer<f32>,
    mut master_producer: Producer<f32>,
    mut cue_producer: Producer<f32>,
    cmd_receiver: crossbeam_channel::Receiver<MixerCommand>,
) {
    let mut eq_a = ThreeBandEq::new(48000.0);
    let mut eq_b = ThreeBandEq::new(48000.0);

    let mut record_producer: Option<Producer<f32>> = None;

    let mut frames_a: u32 = 0;
    let mut frames_b: u32 = 0;

    println!("[Mixer] Thread started");

    loop {
        // 1. Process any mixer command (start/stop recording, update outputs)
        while let Ok(cmd) = cmd_receiver.try_recv() {
            match cmd {
                MixerCommand::StartRecording(producer) => {
                    println!("[Mixer] Started recording");
                    record_producer = Some(producer);
                }
                MixerCommand::StopRecording => {
                    println!("[Mixer] Stopped recording");
                    record_producer = None;
                }
                MixerCommand::UpdateMaster(producer) => {
                    println!("[Mixer] Updated Master producer");
                    master_producer = producer;
                }
                MixerCommand::UpdateCue(producer) => {
                    println!("[Mixer] Updated Cue producer");
                    cue_producer = producer;
                }
            }
        }

        // 2. Check flush flags (e.g. after seeks)
        if deck_a_atomics.flush_requested.load(Ordering::SeqCst) {
            // Drain Deck A buffer
            while deck_a_consumer.pop().is_ok() {}
            frames_a = 0;
            deck_a_atomics.flush_requested.store(false, Ordering::SeqCst);
            println!("[Mixer] Flushed Deck A buffer");
        }
        if deck_b_atomics.flush_requested.load(Ordering::SeqCst) {
            // Drain Deck B buffer
            while deck_b_consumer.pop().is_ok() {}
            frames_b = 0;
            deck_b_atomics.flush_requested.store(false, Ordering::SeqCst);
            println!("[Mixer] Flushed Deck B buffer");
        }

        // 3. Get mixer parameters
        let vol_a = deck_a_atomics.get_f32(&deck_a_atomics.volume);
        let vol_b = deck_b_atomics.get_f32(&deck_b_atomics.volume);

        let eq_low_a = deck_a_atomics.get_f32(&deck_a_atomics.eq_low);
        let eq_mid_a = deck_a_atomics.get_f32(&deck_a_atomics.eq_mid);
        let eq_high_a = deck_a_atomics.get_f32(&deck_a_atomics.eq_high);

        let eq_low_b = deck_b_atomics.get_f32(&deck_b_atomics.eq_low);
        let eq_mid_b = deck_b_atomics.get_f32(&deck_b_atomics.eq_mid);
        let eq_high_b = deck_b_atomics.get_f32(&deck_b_atomics.eq_high);

        let crossfader = mixer_atomics.get_f32(&mixer_atomics.crossfader);
        let master_volume = mixer_atomics.get_f32(&mixer_atomics.master_volume);
        let cue_source_b = mixer_atomics.cue_source_deck.load(Ordering::Relaxed);

        // 4. Update EQ filters + resonant filters
        eq_a.update(eq_low_a, eq_mid_a, eq_high_a);
        eq_b.update(eq_low_b, eq_mid_b, eq_high_b);
        eq_a.update_filter(deck_a_atomics.get_f32(&deck_a_atomics.filter_freq));
        eq_b.update_filter(deck_b_atomics.get_f32(&deck_b_atomics.filter_freq));

        // 5. Get crossfade gains
        let (xfade_a, xfade_b) = crossfade_gains(crossfader);

        // 6. Check free space in output buffers
        let master_slots = master_producer.slots();
        let cue_slots = cue_producer.slots();

        // We process in stereo frames (2 samples)
        let master_frames = master_slots / 2;
        let cue_frames = cue_slots / 2;

        let mut max_frames = master_frames.min(cue_frames);

        // Cap processing block size to 512 frames to prevent long runs and keep parameter updates responsive
        max_frames = max_frames.min(512);

        if max_frames == 0 {
            // Buffer is full, wait a bit
            std::thread::sleep(Duration::from_millis(2));
            continue;
        }

        for _ in 0..max_frames {
            // Process Deck A
            let mut sa_l = 0.0;
            let mut sa_r = 0.0;
            if deck_a_atomics.playing.load(Ordering::Relaxed) {
                if let (Ok(l), Ok(r)) = (deck_a_consumer.pop(), deck_a_consumer.pop()) {
                    sa_l = l * vol_a;
                    sa_r = r * vol_a;
                    // Apply EQ
                    let (eq_l, eq_r) = eq_a.process(sa_l, sa_r);
                    sa_l = eq_l;
                    sa_r = eq_r;

                    // Increment position every 48 frames (1 ms at 48kHz)
                    frames_a += 1;
                    if frames_a >= 48 {
                        let pos = deck_a_atomics.position_ms.load(Ordering::Relaxed);
                        deck_a_atomics.position_ms.store(pos + 1, Ordering::Relaxed);
                        frames_a = 0;
                    }
                }
            }

            // Process Deck B
            let mut sb_l = 0.0;
            let mut sb_r = 0.0;
            if deck_b_atomics.playing.load(Ordering::Relaxed) {
                if let (Ok(l), Ok(r)) = (deck_b_consumer.pop(), deck_b_consumer.pop()) {
                    sb_l = l * vol_b;
                    sb_r = r * vol_b;
                    // Apply EQ
                    let (eq_l, eq_r) = eq_b.process(sb_l, sb_r);
                    sb_l = eq_l;
                    sb_r = eq_r;

                    // Increment position every 48 frames (1 ms at 48kHz)
                    frames_b += 1;
                    if frames_b >= 48 {
                        let pos = deck_b_atomics.position_ms.load(Ordering::Relaxed);
                        deck_b_atomics.position_ms.store(pos + 1, Ordering::Relaxed);
                        frames_b = 0;
                    }
                }
            }

            // Mix Master (equal-power crossfade + master volume)
            let master_l = (sa_l * xfade_a + sb_l * xfade_b) * master_volume;
            let master_r = (sa_r * xfade_a + sb_r * xfade_b) * master_volume;

            let _ = master_producer.push(master_l);
            let _ = master_producer.push(master_r);

            // Record Master if recording is active
            if let Some(ref mut rec) = record_producer {
                if rec.slots() >= 2 {
                    let _ = rec.push(master_l);
                    let _ = rec.push(master_r);
                }
            }

            // Mix Cue (independent cue source deck, pre-fader/pre-crossfader)
            let (cue_l, cue_r) = if !cue_source_b {
                (sa_l, sa_r)
            } else {
                (sb_l, sb_r)
            };

            let _ = cue_producer.push(cue_l);
            let _ = cue_producer.push(cue_r);
        }

        // Brief yield to cap mixer CPU usage.
        // The mixer produces in batches (up to 512 frames per iteration),
        // so sleeping 1ms per batch is negligible for throughput but
        // prevents spinning at 100%.
        std::thread::sleep(Duration::from_millis(1));
    }
}
