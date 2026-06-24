# Real-Time DJ Mixing and Audio Processing System

A digital DJ platform featuring low-latency dual-deck playback, real-time mixing (equal-power crossfader + 3-band biquad EQ), interactive canvas waveforms, multi-device audio routing (Master speakers vs. Cue headphones), offline BPM detection, and session recording.

Built using **Tauri v2**, **React (TypeScript + TailwindCSS v4)**, and a custom **Rust Audio DSP Engine**.

---

## 🛠️ System Architecture

The application is structured into a frontend user interface and a background multithreaded audio engine, communicating via Tauri's Inter-Process Communication (IPC) layer.

```
┌─────────────────────────────────────────────────────────┐
│              React Frontend (Tauri Webview)             │
│   - Renders faders, knobs, active cue pads, library     │
│   - Receives events @ 20Hz, sends commands on user click│
└────────────────────────────┬────────────────────────────┘
                             │
            Tauri IPC (invoke commands / emit events)
                             │
┌────────────────────────────▼────────────────────────────┐
│                  Rust Backend (Tauri App)               │
│                                                         │
│   ┌───────────────────┐           ┌───────────────────┐ │
│   │  Decoder Thread A │           │  Decoder Thread B │ │
│   └─────────┬─────────┘           └─────────┬─────────┘ │
│             │ lock-free SPSC buffer         │           │
│             └──────────────┐ ┌──────────────┘           │
│                            ▼ ▼                          │
│                   ┌───────────────────┐                 │
│                   │   Mixer Thread    │ ◄── [Atomics]   │
│                   └────────┬──────────┘  (Vol/EQ/Fade)  │
│             ┌──────────────┴──────────────┐             │
│             ▼                             ▼             │
│     [Master Buffer]                [Cue Buffer]         │
│             │                             │             │
│     cpal Output Stream            cpal Output Stream    │
│    (Master Speakers)              (Cue Headphones)      │
└─────────────────────────────────────────────────────────┘
```

### 1. React Frontend (Vite + TypeScript + TailwindCSS v4)
* **User Interface:** Renders the mixer panels, volume sliders, EQ knobs, cue pads, active loop controls, device selectors, track library, and playlists.
* **Canvas Waveforms:** Draws audio amplitude peaks onto a `<canvas>` dynamically. Moves the playhead using state updates received from Rust.
* **State Syncing:** Subscribes to a 20Hz `playback_state` Tauri event broadcasted from Rust to update faders, progress bars, and track positions synchronously.

### 2. Tauri App Shell & Bridge
* **Inter-Process Communication:** Routes frontend commands (like `play`, `seek`, `load_track`) into Rust handlers (`tauri::command`) and serializes track database information into JSON.
* **Native OS Dialogs:** Handles file dialogue wrappers allowing users to browse and import audio files securely from their local disk.

### 3. Rust Backend (Audio Engine & DSP)
* **File Decoding (`symphonia`):** Decodes compressed files (MP3, FLAC, OGG, WAV) into float PCM sample packets. Runs on dedicated background threads (one per deck).
* **Audio Resampling (`rubato`):** Standardizes all decoded audio to a uniform internal sample rate of **48,000 Hz** before mixing.
* **Mixer & DSP Thread:** Computes the equal-power crossfader blend and applies 3-band EQ coefficients (low shelf at 250 Hz, peaking mid at 1 kHz, high shelf at 4 kHz) based on Robert Bristow-Johnson's audio EQ cookbook formulas.
* **Lock-Free Channels (`rtrb`):** Transfers raw PCM data between decoders, the mixer, and output streams using lock-free, single-producer single-consumer (SPSC) ring buffers. This prevents audio thread blocking and dropouts.
* **Audio Routing (`cpal`):** Spawns output audio streams to route the Master mix to one audio device (e.g. speakers) and the cue mix to a separate device (e.g. headphones). Includes an in-callback linear resampler to adapt to target device rates.
* **BPM Detection (`rustfft`):** Runs an autocorrelation envelope pass over the first 60 seconds of imported tracks to detect and cache track tempos.
* **Mix Recording (`hound`):** Drains a tapped mixer channel to write the session mix directly into a stereo 48kHz WAV file.

---

## 🧠 Understanding the Boilerplate & Stack Responsibilities

Tauri applications feature a split-architecture boilerplate. The codebase is divided into a **Frontend (web-based UI)** and a **Backend (native system/Rust)**.

```
                  ┌─────────────────────────────────┐
                  │          package.json           │
                  │   Vite + React Configuration    │
                  └────────────────┬────────────────┘
                                   │
      ┌────────────────────────────┴────────────────────────────┐
      ▼                                                         ▼
┌───────────────────────────┐                             ┌───────────────────────────┐
│     src/ (Vite/React)     │                             │    src-tauri/ (Cargo)     │
│  - User Interface Component│                             │  - Rust DSP Audio Engine  │
│  - Tailwind CSS Styling   │◄───────── Tauri IPC ────────►│  - Native File Access     │
│  - User Input & Canvas    │                             │  - Symphonia & CPAL Audio │
└───────────────────────────┘                             └───────────────────────────┘
```

### 🔌 What does Tauri do?
Tauri acts as the **bridge** and the **native desktop application runtime wrapper**:
* **Native Desktop Window:** Instead of running inside a standard web browser (like Chrome or Firefox), Tauri bundles your React app and renders it in a native window using the OS's lightweight webview (WebKitGTK on Linux, WebKit on macOS, and WebView2 on Windows).
* **Inter-Process Communication (IPC) Bridge:** It routes messages, commands, and events between the Javascript/React frontend and the Rust backend.
* **System Integrations:** Tauri grants the app access to native APIs (like system files, notifications, and window controls) that are locked down in a standard browser.
* **Security & Package Footprint:** By leveraging native webviews instead of embedding Chromium (like Electron does), Tauri compiles to an extremely small binary executable (~15-20MB instead of 150MB+) and uses far less RAM.

### 🎨 What does React do?
React handles the **visual interface (UI) and user-facing state**:
* **Controls & Visual Elements:** It builds the visual components for mixing (knobs, sliders, buttons, device selection menus, and the track library list).
* **Captures User Inputs:** Recognizes click and drag inputs from the faders/knobs and immediately sends instructions (via Tauri commands) to the backend.
* **Visual Rendering:** Draws the moving waveform audio peaks on a `<canvas>` element and scrolls them dynamically.
* **UI State Syncing:** Automatically renders state updates (like track titles, loaded waveforms, playlists) and updates visual positions at 20Hz based on events received from Rust.
* **Crucial Note:** React does **not** process any audio in this app. Audio processing in Javascript is subject to garbage collection pauses, which would cause audible pops, clicks, or dropouts.

### 🦀 What does Rust do?
Rust handles the **low-latency background operations and the real-time DSP engine**:
* **Real-time Audio Streams (`cpal`):** Spawns low-level platform audio threads that feed samples straight to the soundcard DAC without blocking the user interface.
* **Audio File Decompression (`symphonia`):** Reads compressed audio files (like MP3, FLAC, or OGG) and decodes them into raw PCM samples on background threads.
* **DSP & Equal-Power Mixing:** Computes the mathematical mixing of channels, the equal-power crossfader curve, and filters frequencies using a 3-band Biquad EQ (Robert Bristow-Johnson's filter design cookbook).
* **Offline Audio Analysis:** Computes waveform amplitude peaks and runs fast autocorrelation algorithms (`rustfft`) to find a track's BPM.
* **Zero-Allocation Routing:** Controls where audio goes (Master vs Cue devices) and ensures the real-time thread remains lock-free and allocation-free to prevent playback glitches.

---

### 🔄 Responsibility & Communication Matrix

| Feature / Action | Who Initiates It? | Who Computes/Handles It? | Communication Pathway |
| :--- | :--- | :--- | :--- |
| **Import Audio Track** | **React** (User clicks "Import") | **Rust** (Launches Native file picker, decodes metadata, saves to library) | Tauri command: `import_track` $\rightarrow$ returns track metadata JSON |
| **Play / Pause Deck** | **React** (User clicks play) | **Rust** (Toggles deck playback state, starts streaming decoded frames) | Tauri command: `play_deck` / `pause_deck` |
| **Move Slider/Fader** | **React** (User drags slider) | **Rust** (Applies EQ coefficients or gain levels inside the mixer loop) | Tauri command: `set_deck_volume` or `set_eq_gain` |
| **BPM / Waveform Analysis** | **Rust** (Triggered upon import) | **Rust** (Performs FFT correlation and peak calculations off-thread) | Computed in background, cached as file, paths sent to frontend |
| **Headphones Cue Routing** | **React** (User selects device) | **Rust** (Configures separate CPAL output stream for Cue channels) | Tauri command: `set_cue_device` |
| **Playhead Progress** | **Rust** (Mixer updates position) | **React** (Repaints `<canvas>` playhead) | Tauri Event: `playback_state` emitted from Rust to JS @ 20Hz |

---

## 📂 Repository Structure

```
dj-mixer/
├── src-tauri/                 # Rust Backend (Tauri App & Audio Engine)
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs            # Entry point (prevents cmd window on Windows)
│       ├── lib.rs             # Tauri App builder, background emitter, invoke setup
│       ├── state.rs           # Shared AppState & lock-free atomics
│       ├── models.rs          # Data structures (Track, DeckState, Playlist)
│       ├── library.rs         # Metadata scanning (lofty), JSON persistence
│       ├── waveform.rs        # Offline audio peak calculation
│       ├── bpm.rs             # Autocorrelation tempo analysis
│       └── engine/            # Real-time audio engine
│           ├── mod.rs         # Thread spawning and engine startup
│           ├── decoder.rs     # Symphonia file reading & loop control
│           ├── mixer.rs       # Mixing loop: EQ, volumes, crossfader, cue routing
│           ├── ring.rs        # Lock-free rtrb ring-buffer helpers
│           ├── eq.rs          # Biquad filter equations
│           ├── crossfade.rs   # Equal-power crossfade curves
│           ├── output.rs      # CPAL audio device configuration & linear resampler
│           └── recorder.rs    # Hound WAV recorder thread
├── src/                       # React Frontend
│   ├── main.tsx
│   ├── App.tsx                # Layout and page shell
│   ├── App.css
│   ├── assets/                # Logos and static visual assets
│   ├── components/            # UI components (Decks, Mixer, Waveforms, Library)
│   ├── hooks/                 # Custom hooks for Tauri events and commands
│   └── types/                 # TypeScript interfaces
├── package.json
└── vite.config.ts             # TailwindCSS v4 plugin integration
```

---

## 🚀 Running the Project

### Prerequisites
1. **Node.js** (v18+) and **npm**.
2. **Rust & Cargo** (automatically configured on PATH).
3. **OS-specific build headers** (installed via apt on Debian/Ubuntu):
   ```bash
   sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libssl-dev librsvg2-dev libayatana-appindicator3-dev
   ```

### Setup & Run
1. Install node dependencies:
   ```bash
   npm install
   ```
2. Start the application in development mode:
   ```bash
   npm run tauri dev
   ```

Tauri will compile the Rust backend, compile the React frontend, and boot up the desktop application.
