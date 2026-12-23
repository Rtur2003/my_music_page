import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

const RETRIES = 2;

// Where a 3D scene stands: 'flat' while the plain page shows, 'deep' once the scene is
// drawn, 'none' when this browser cannot show it. A busy graphics card may drop a scene
// at any moment; it gets a fresh canvas (`attempt` is its key) before we give up on it.
export function useScene() {
  const [scene, setScene] = useState('flat');
  const [attempt, setAttempt] = useState(0);
  const retry = useRef(0);
  useEffect(() => () => window.clearTimeout(retry.current), []);
  // Giving up shortens the page, so scroll-linked effects need fresh positions.
  useEffect(() => {
    if (scene === 'none') ScrollTrigger.refresh();
  }, [scene]);

  const ready = useCallback(() => setScene('deep'), []);
  const fail = useCallback(() => setScene('none'), []);
  const lose = useCallback(() => {
    if (attempt >= RETRIES) return setScene('none');
    setScene('flat');
    window.clearTimeout(retry.current);
    retry.current = window.setTimeout(() => setAttempt(attempt + 1), 1200);
    return undefined;
  }, [attempt]);
  return { scene, attempt, ready, fail, lose };
}
