pub mod decoder;
pub mod ring;
pub mod mixer;
pub mod eq;
pub mod crossfade;
pub mod output;
pub mod recorder;

use std::sync::Arc;
use crossbeam_channel::{unbounded, Sender};
use crate::state::{DeckAtomics, MixerAtomics, DecoderCommand};
use crate::engine::ring::create_buffer;
use crate::engine::decoder::run_decoder_thread;
use crate::engine::mixer::{run_mixer_thread, MixerCommand};
use crate::engine::output::build_output_stream;
use cpal::traits::{HostTrait, DeviceTrait};

pub struct EngineChannels {
    pub deck_a_sender: Sender<DecoderCommand>,
    pub deck_b_sender: Sender<DecoderCommand>,
    pub mixer_sender: Sender<MixerCommand>,
}

pub fn start_engine(
    deck_a: Arc<DeckAtomics>,
    deck_b: Arc<DeckAtomics>,
    mixer: Arc<MixerAtomics>,
) -> (EngineChannels, cpal::Stream, cpal::Stream) {
    // 1. Create ring buffers
    // Decks to Mixer
    // 32768 samples = 16384 stereo frames (~340ms)
    let (deck_a_prod, deck_a_cons) = create_buffer(32768);
    let (deck_b_prod, deck_b_cons) = create_buffer(32768);

    // Mixer to Output Streams
    // 4096 samples = 2048 stereo frames (~42ms)
    let (master_prod, master_cons) = create_buffer(4096);
    let (cue_prod, cue_cons) = create_buffer(4096);

    // 2. Command channels
    let (deck_a_sender, deck_a_receiver) = unbounded::<DecoderCommand>();
    let (deck_b_sender, deck_b_receiver) = unbounded::<DecoderCommand>();
    let (mixer_sender, mixer_receiver) = unbounded::<MixerCommand>();

    // 3. Spawn Decoder threads
    let deck_a_clone = deck_a.clone();
    std::thread::spawn(move || {
        run_decoder_thread("A".to_string(), deck_a_clone, deck_a_receiver, deck_a_prod);
    });

    let deck_b_clone = deck_b.clone();
    std::thread::spawn(move || {
        run_decoder_thread("B".to_string(), deck_b_clone, deck_b_receiver, deck_b_prod);
    });

    // 4. Spawn Mixer thread
    let deck_a_mixer_clone = deck_a.clone();
    let deck_b_mixer_clone = deck_b.clone();
    let mixer_clone = mixer.clone();
    std::thread::spawn(move || {
        run_mixer_thread(
            deck_a_mixer_clone,
            deck_b_mixer_clone,
            mixer_clone,
            deck_a_cons,
            deck_b_cons,
            master_prod,
            cue_prod,
            mixer_receiver,
        );
    });

    // 5. Setup default output streams
    let host = cpal::default_host();
    
    let default_device = host.default_output_device()
        .expect("No default output device found");
    println!("[Engine] Using default Master device: {}", default_device.name().unwrap_or_default());
    let master_stream = build_output_stream(&default_device, master_cons)
        .expect("Failed to build master stream");

    let cue_device = host.default_output_device()
        .expect("No default cue device found");
    println!("[Engine] Using default Cue device: {}", cue_device.name().unwrap_or_default());
    let cue_stream = build_output_stream(&cue_device, cue_cons)
        .expect("Failed to build cue stream");

    (
        EngineChannels {
            deck_a_sender,
            deck_b_sender,
            mixer_sender,
        },
        master_stream,
        cue_stream,
    )
}
