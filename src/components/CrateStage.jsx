import { useEffect, useRef } from 'react';
import { coverArt } from '../data/music-catalog';
import { supports3D, whenIdle } from '../three/whenIdle';
import styles from './Crate.module.css';

// The 3D record crate. The flat sleeve in the HTML stays until its first frame is drawn,
// and stays for good where WebGL is missing.
export default function CrateStage({ rootRef, releases, card, describe, chosen, onDeck, arrival, onPick, onPlay, onReady, onFail, onLost }) {
  const canvasRef = useRef(null);
  const crateRef = useRef(null);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { releases, card, describe, chosen, onDeck, onPick, onPlay, onReady, onFail, onLost };
  });

  useEffect(() => {
    let gone = false;
    let lost = false;
    let cancel = () => {};
    const build = async () => {
      if (!supports3D()) return latest.current.onFail();
      try {
        const { createCrate } = await import('../three/crate');
        if (gone) return;
        const crate = await createCrate(canvasRef.current, {
          releases: latest.current.releases,
          card: latest.current.card,
          cover: coverArt,
          describe: latest.current.describe,
          onPick: (i) => latest.current.onPick(i),
          onPlay: (i) => latest.current.onPlay(i),
          onLost: () => {
            lost = true;
            latest.current.onLost();
          },
        });
        if (gone) return crate.dispose();
        crate.seek(latest.current.chosen, { quiet: true, now: true });
        crate.setOnDeck(latest.current.onDeck);
        crate.scrollTo(arrival.current);
        await crate.ready();
        if (gone || lost) return;
        crateRef.current = crate;
        crate.seek(latest.current.chosen, { quiet: true });
        crate.setOnDeck(latest.current.onDeck);
        crate.scrollTo(arrival.current);
        latest.current.onReady(crate);
      } catch (error) {
        if (gone) return;
        console.warn('crate', error);
        latest.current.onFail();
      }
    };
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      cancel = whenIdle(build);
    }, { rootMargin: '150% 0px' });
    near.observe(rootRef.current);
    return () => {
      gone = true;
      near.disconnect();
      cancel();
      crateRef.current?.dispose();
      crateRef.current = null;
    };
  }, [rootRef, arrival]);

  useEffect(() => {
    crateRef.current?.seek(chosen, { quiet: true });
  }, [chosen]);
  useEffect(() => {
    crateRef.current?.setOnDeck(onDeck);
  }, [onDeck]);

  return <canvas ref={canvasRef} className={styles.scene} />;
}
