import { useEffect, useMemo, useRef } from 'react';
import { coverArt, labelOf, yearRange } from '../data/music-catalog';
import { useReleases } from '../data/ReleasesContext';
import { usePlayer } from '../player/PlayerContext';
import { supports3D, whenIdle } from '../three/whenIdle';
import { useRoom } from './RoomContext';
import styles from './Room.module.css';

// The canvas of the room. The page works without it: the flat sleeves and records in the HTML
// stay until the scene has its first frame, and stay for good where WebGL is missing.
// The contact section at the foot of the page shows the turntable again: the canvas moves there,
// so the page never pays for a second one.
export default function RoomStage({ en, onReady, onStocked, onFail, onLost }) {
  const homeRef = useRef(null);
  const { room, deck, chosen, choose, onDeck } = useRoom();
  const { releases } = useReleases();
  const { playing, play, toggle, setCourier } = usePlayer();
  const deckAt = Math.max(releases.findIndex(({ id }) => id === onDeck.id), 0);
  const label = useMemo(() => labelOf(onDeck, en), [onDeck, en]);
  const latest = useRef({});
  useEffect(() => {
    latest.current = { en, releases, chosen, choose, onDeck, deckAt, label, playing, play, toggle, onReady, onStocked, onFail, onLost };
  });

  useEffect(() => {
    let gone = false;
    let lost = false;
    let leave = () => {};
    let built = null;
    const hero = document.getElementById('hero');
    // React must not know this canvas: it travels.
    const canvas = document.createElement('canvas');
    canvas.className = styles.canvas;
    homeRef.current.append(canvas);
    const cancel = whenIdle(async () => {
      if (!supports3D()) return latest.current.onFail();
      try {
        const { createRoom } = await import('../three/room');
        if (gone) return;
        built = await createRoom(canvas, {
          onTap: () => latest.current.play(latest.current.onDeck),
          onDrop: (at) => latest.current.play(latest.current.onDeck, at),
          onPark: () => { if (latest.current.playing) latest.current.toggle(); },
          onBeat: (beat) => hero?.style.setProperty('--beat', beat.toFixed(3)),
          onLost: () => {
            lost = true;
            room.current = null;
            latest.current.onLost();
          },
        });
        if (gone) return built.dispose();
        await built.show(latest.current.label);
        await built.ready();
        if (gone || lost) return;
        room.current = built;
        leave = travel(built, canvas, homeRef.current);
        latest.current.onReady();
      } catch (error) {
        if (gone) return;
        console.warn('room', error);
        latest.current.onFail();
      }
    });
    return () => {
      gone = true;
      cancel();
      leave();
      canvas.remove();
      built?.dispose();
      room.current = null;
    };
  }, [room]);

  // The crate follows once the turntable stands, and again when the live list of releases arrives.
  const stock = `${releases.length} ${releases[0].id}`;
  useEffect(() => {
    if (deck !== 'deep') return undefined;
    let gone = false;
    const { current } = room;
    const cancel = whenIdle(async () => {
      const list = latest.current.releases;
      const years = yearRange(list);
      try {
        await current.addCrate({
          releases: list,
          card: years ? `${years[0]}–${years[1]}` : `${list.length}`,
          cover: coverArt,
          describe: (release) => labelOf(release, latest.current.en),
          onPick: (i) => latest.current.choose(i),
          onPlay: (i) => latest.current.play(latest.current.releases[i]),
        }, () => (gone ? null : { chosen: latest.current.chosen, onDeck: latest.current.deckAt }));
        if (!gone) latest.current.onStocked(true);
      } catch (error) {
        if (gone) return;
        console.warn('crate', error);
        if (!current.crate) latest.current.onStocked(false);
      }
    });
    return () => {
      gone = true;
      cancel();
    };
  }, [deck, stock, room]);

  // A record that starts to play, or is put on, may be brought over from the crate first.
  useEffect(() => {
    setCourier((release) => room.current?.put(latest.current.releases.findIndex(({ id }) => id === release.id)));
    return () => setCourier(null);
  }, [setCourier, room]);
  useEffect(() => {
    room.current?.show(label);
    room.current?.setOnDeck(deckAt);
  }, [label, deckAt, deck, room]);
  useEffect(() => {
    room.current?.crate?.seek(chosen, { quiet: true });
  }, [chosen, room]);

  return (
    <div className={styles.backdrop} aria-hidden="true">
      <div ref={homeRef} className={styles.stage} data-scene={deck} />
    </div>
  );
}

function travel(room, canvas, home) {
  const slot = document.querySelector('[data-deck-slot]');
  if (!slot) return () => {};
  const places = new Map([[home, false], [slot, true]]);
  const watcher = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || canvas.parentElement === target) continue;
      const end = places.get(target);
      target.append(canvas);
      slot.toggleAttribute('data-deck', end);
      room.setEnd(end, slot.dataset.deckSlot);
    }
  }, { rootMargin: '40% 0px' });
  for (const place of places.keys()) watcher.observe(place);
  const lift = ({ type, target }) => {
    if (target.closest?.('[data-lift-needle]')) room.raise(type !== 'pointerout' && type !== 'focusout');
  };
  const signs = ['pointerover', 'pointerout', 'focusin', 'focusout'];
  for (const sign of signs) document.addEventListener(sign, lift);
  return () => {
    watcher.disconnect();
    for (const sign of signs) document.removeEventListener(sign, lift);
    slot.removeAttribute('data-deck');
  };
}
