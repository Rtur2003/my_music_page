import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import * as engine from './engine';

// One player for the whole page: start a record anywhere and it keeps playing
// while you scroll. Releases with an Apple preview play on the page's own
// turntable (engine.js); the rest, or anyone who asks for the full track, get
// the plain Spotify / Apple Music embed. No third-party script runs on the page.
const PlayerContext = createContext(null);
// Playback time ticks a few times a second; only the transport listens to it.
const StatusContext = createContext(engine.status());

export function PlayerProvider({ children }) {
  const [release, setRelease] = useState(null);
  const [mode, setMode] = useState(null); // 'deck' | 'embed'
  // The record that lies on the turntable. It stays there when the music is over.
  const [platter, setPlatter] = useState(null);
  // From the 3D scene (RoomStage.jsx): brings a record over from the crate, and says whether it
  // does. The sound then waits for the needle.
  const courier = useRef(null);
  const setCourier = useCallback((bring) => { courier.current = bring; }, []);
  const [status, setStatus] = useState(engine.status);

  useEffect(() => engine.subscribe(() => setStatus(engine.status())), []);

  // `at` (0 to 1) starts part-way in, as when the needle is dropped by hand.
  const play = useCallback((next, at) => {
    if (release?.id === next.id && mode === 'deck' && at === undefined) {
      engine.toggle();
      return;
    }
    setRelease(next);
    setPlatter(next);
    const onItsWay = Boolean(courier.current?.(next));
    if (!next.preview) {
      engine.stop();
      setMode('embed');
      return;
    }
    setMode('deck');
    engine.start(next.preview, at, onItsWay).catch((error) => {
      // A pause or another record interrupts play() with AbortError. That is not a failure.
      if (error?.name !== 'AbortError') setMode('embed');
    });
  }, [release, mode]);

  // Puts a record on without playing it.
  const put = useCallback((next) => {
    courier.current?.(next);
    setPlatter(next);
  }, []);
  const toggle = useCallback(() => engine.toggle(), []);
  const fullTrack = useCallback(() => {
    engine.stop();
    setMode('embed');
  }, []);
  const close = useCallback(() => {
    engine.stop();
    setRelease(null);
    setMode(null);
  }, []);

  const playing = mode === 'deck' && status.playing;
  const value = useMemo(
    () => ({ release, mode, playing, platter, setCourier, play, put, toggle, fullTrack, close }),
    [release, mode, playing, platter, setCourier, play, put, toggle, fullTrack, close],
  );
  return (
    <PlayerContext.Provider value={value}>
      <StatusContext.Provider value={status}>{children}</StatusContext.Provider>
    </PlayerContext.Provider>
  );
}

// eslint-disable-next-line react/only-export-components -- hook is colocated with its provider
export const usePlayerStatus = () => useContext(StatusContext);

// eslint-disable-next-line react/only-export-components -- hook is colocated with its provider
export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within a PlayerProvider');
  return ctx;
}
