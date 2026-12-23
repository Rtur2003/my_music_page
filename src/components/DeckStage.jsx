import { useEffect, useRef } from 'react';
import { supports3D, whenIdle } from '../three/whenIdle';
import styles from './Hero.module.css';

// The hero's 3D turntable. The page works without it: the sleeve and record in the
// HTML stay until the scene has its first frame, and stay for good where WebGL is missing.
export default function DeckStage({ record, progress, beatTarget, onTap, onDrop, onPark, onReady, onFail, onLost }) {
  const canvasRef = useRef(null);
  const deckRef = useRef(null);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { record, onTap, onDrop, onPark, onReady, onFail, onLost };
  });

  useEffect(() => {
    let gone = false;
    let lost = false;
    const cancel = whenIdle(async () => {
      if (!supports3D()) return latest.current.onFail();
      try {
        const { createDeck } = await import('../three/deck');
        if (gone) return;
        const deck = await createDeck(canvasRef.current, {
          onTap: () => latest.current.onTap(),
          onDrop: (at) => latest.current.onDrop(at),
          onPark: () => latest.current.onPark(),
          onBeat: (beat) => beatTarget.current?.style.setProperty('--beat', beat.toFixed(3)),
          onLost: () => {
            lost = true;
            latest.current.onLost();
          },
        });
        if (gone) return deck.dispose();
        deckRef.current = deck;
        await deck.show(latest.current.record);
        deck.scrollTo(progress.current);
        await deck.ready();
        if (gone || lost) return;
        deck.scrollTo(progress.current);
        latest.current.onReady(deck);
      } catch (error) {
        if (gone) return;
        console.warn('turntable', error);
        latest.current.onFail();
      }
    });
    return () => {
      gone = true;
      cancel();
      deckRef.current?.dispose();
      deckRef.current = null;
    };
  }, [beatTarget, progress]);

  useEffect(() => {
    deckRef.current?.show(record);
  }, [record]);

  return <canvas ref={canvasRef} className={styles.scene} />;
}
