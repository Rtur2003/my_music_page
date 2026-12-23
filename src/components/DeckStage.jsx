import { useEffect, useRef } from 'react';
import { supports3D, whenIdle } from '../three/whenIdle';
import styles from './Hero.module.css';

// The hero's 3D turntable. The page works without it: the sleeve and record in the
// HTML stay until the scene has its first frame, and stay for good where WebGL is missing.
// The contact section at the foot of the page shows the same deck: the canvas moves there,
// so the page never pays for a second one.
export default function DeckStage({ record, progress, beatTarget, onTap, onDrop, onPark, onReady, onFail, onLost }) {
  const homeRef = useRef(null);
  const deckRef = useRef(null);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { record, onTap, onDrop, onPark, onReady, onFail, onLost };
  });

  useEffect(() => {
    let gone = false;
    let lost = false;
    let leave = () => {};
    // React must not know this canvas: it travels.
    const canvas = document.createElement('canvas');
    canvas.className = styles.scene;
    homeRef.current.append(canvas);
    const cancel = whenIdle(async () => {
      if (!supports3D()) return latest.current.onFail();
      try {
        const { createDeck } = await import('../three/deck');
        if (gone) return;
        const deck = await createDeck(canvas, {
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
        leave = travel(deck, canvas, homeRef.current);
      } catch (error) {
        if (gone) return;
        console.warn('turntable', error);
        latest.current.onFail();
      }
    });
    return () => {
      gone = true;
      cancel();
      leave();
      canvas.remove();
      deckRef.current?.dispose();
      deckRef.current = null;
    };
  }, [beatTarget, progress]);

  useEffect(() => {
    deckRef.current?.show(record);
  }, [record]);

  return <div ref={homeRef} className={styles.scene} />;
}

function travel(deck, canvas, home) {
  const slot = document.querySelector('[data-deck-slot]');
  if (!slot) return () => {};
  const places = new Map([[home, false], [slot, true]]);
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || canvas.parentElement === target) continue;
      const end = places.get(target);
      target.append(canvas);
      slot.toggleAttribute('data-deck', end);
      deck.setEnd(end, slot.dataset.deckSlot);
    }
  }, { rootMargin: '40% 0px' });
  for (const place of places.keys()) watcher.observe(place);
  const lift = ({ type, target }) => {
    if (target.closest?.('[data-lift-needle]')) deck.raise(type !== 'pointerout' && type !== 'focusout');
  };
  const signs = ['pointerover', 'pointerout', 'focusin', 'focusout'];
  for (const sign of signs) document.addEventListener(sign, lift);
  return () => {
    watcher.disconnect();
    for (const sign of signs) document.removeEventListener(sign, lift);
    slot.removeAttribute('data-deck');
  };
}
