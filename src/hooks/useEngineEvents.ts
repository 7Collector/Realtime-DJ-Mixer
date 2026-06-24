import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { PlaybackStatePayload } from '../types';

export function useEngineEvents() {
  const [playbackState, setPlaybackState] = useState<PlaybackStatePayload | null>(null);

  useEffect(() => {
    let unlistenFn: (() => void) | null = null;

    async function setupListener() {
      try {
        const unlisten = await listen<PlaybackStatePayload>('playback_state', (event) => {
          setPlaybackState(event.payload);
        });
        unlistenFn = unlisten;
      } catch (err) {
        console.error("Failed to set up tauri event listener:", err);
      }
    }

    setupListener();

    return () => {
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, []);

  return playbackState;
}
