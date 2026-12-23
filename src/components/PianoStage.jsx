import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Keyboard } from 'lucide-react';
import * as sampler from '../player/piano';
import { supports3D, whenIdle } from '../three/whenIdle';
import { keyForCode, MIDDLE_C, noteName, shiftOctave } from '../three/keyboard';
import styles from './About.module.css';

// The grand piano behind the statement. Scrolling walks around it and ends at the
// keyboard, where it can be played: by pointer, by touch, or from the computer keyboard.
export default function PianoStage({ rootRef, lang, onReady, onFail, onLost }) {
  const en = lang === 'en';
  const canvasRef = useRef(null);
  const pianoRef = useRef(null);
  const [typing, setTyping] = useState(false);
  const [note, setNote] = useState(null);
  const [octave, setOctave] = useState(0);
  const octaveRef = useRef(0);

  const shift = (by) => {
    octaveRef.current = shiftOctave(octaveRef.current, by);
    pianoRef.current?.slideTo(octaveRef.current);
    setOctave(octaveRef.current);
  };
  const press = (key, velocity) => {
    sampler.press(key, velocity);
    pianoRef.current?.strike(key);
    setNote(key);
  };
  const release = (key) => {
    sampler.release(key);
    pianoRef.current?.lift(key);
  };
  const hands = useRef({ press, release, shift });
  useEffect(() => {
    hands.current = { press, release, shift };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let gone = false;
    let lost = false;
    let progress = calm ? 1 : -1;
    let asked = false; // for the samples
    let cancel = () => {};

    const build = async () => {
      if (!supports3D()) return onFail();
      try {
        const { createPiano } = await import('../three/piano');
        if (gone) return;
        const piano = await createPiano(canvas, {
          onPress: (key, velocity) => hands.current.press(key, velocity),
          onRelease: (key) => hands.current.release(key),
          onLost: () => {
            lost = true;
            onLost();
          },
          mirror: window.matchMedia('(min-width: 801px)').matches ? 1024 : 512,
        });
        if (gone) return piano.dispose();
        pianoRef.current = piano;
        piano.slideTo(octaveRef.current);
        piano.scrollTo(Math.max(progress, 0));
        await piano.ready();
        if (!gone && !lost) onReady();
      } catch (error) {
        if (gone) return;
        console.warn('piano', error);
        onFail();
      }
    };
    // Two screens ahead is early enough to be ready, and late enough not to cost the first load.
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      cancel = whenIdle(build);
    }, { rootMargin: '200% 0px' });
    near.observe(root);

    // Read straight from the layout: the pinned stage above changes the page's length late.
    const runway = root.querySelector('[data-runway]');
    let frame = 0;
    const walk = () => {
      frame = 0;
      const { top, height } = runway.getBoundingClientRect();
      const next = calm ? 1 : Math.min(Math.max(-top / Math.max(height - window.innerHeight, 1), 0), 1);
      root.toggleAttribute('data-seated', next > 0.8);
      if (next > 0.8 && pianoRef.current && !asked) {
        asked = true;
        sampler.prepare();
      }
      if (next === progress) return;
      progress = next;
      root.style.setProperty('--walk', progress.toFixed(3));
      pianoRef.current?.scrollTo(progress);
    };
    const onScroll = () => { frame ||= requestAnimationFrame(walk); };
    // Reading the layout costs time, so listen only while the section is around.
    const around = new IntersectionObserver((entries) => {
      if (entries.at(-1).isIntersecting) window.addEventListener('scroll', onScroll, { passive: true });
      else window.removeEventListener('scroll', onScroll);
      onScroll();
    }, { rootMargin: '30% 0px' });
    around.observe(root);
    walk();
    return () => {
      gone = true;
      cancel();
      near.disconnect();
      around.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      sampler.releaseAll();
      pianoRef.current?.dispose();
      pianoRef.current = null;
    };
  }, [rootRef, onReady, onFail, onLost]);

  // Typing plays only after the visitor asks for it, and only while the piano is on screen:
  // a page must not take over single keys on its own (WCAG 2.1.4).
  useEffect(() => {
    if (!typing) return undefined;
    sampler.prepare();
    let seen = true;
    const down = new Map();
    const watcher = new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; }, { threshold: 0.3 });
    watcher.observe(canvasRef.current);
    const onDown = (event) => {
      if (!seen) return undefined;
      if (event.key === 'Escape') {
        event.stopPropagation(); // the player closes on Escape too: one thing at a time
        return setTyping(false);
      }
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return undefined;
      if (event.code === 'KeyZ' || event.code === 'KeyX') hands.current.shift(event.code === 'KeyX' ? 1 : -1);
      const key = keyForCode(event.code, octaveRef.current);
      if (key === null) return undefined;
      event.preventDefault();
      if (!down.has(event.code)) {
        down.set(event.code, key);
        hands.current.press(key, 0.72);
      }
      return undefined;
    };
    const onUp = (event) => {
      if (!down.has(event.code)) return;
      hands.current.release(down.get(event.code));
      down.delete(event.code);
    };
    const letGo = () => {
      down.forEach((key) => hands.current.release(key));
      down.clear();
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', letGo);
    return () => {
      letGo();
      watcher.disconnect();
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', letGo);
    };
  }, [typing]);

  return (
    <>
      <div className={styles.sceneFrame} aria-hidden="true">
        <canvas ref={canvasRef} className={styles.scene} />
      </div>
      <div className={styles.play}>
        <p>
          <strong>{en ? 'The piano is yours.' : 'Piyano sende.'}</strong>{' '}
          <span className={styles.byTouch}>{en ? 'Touch the keys.' : 'Tuşlara dokun.'}</span>
          <span className={styles.byMouse}>
            {en ? 'Click the keys, or play from your keyboard.' : 'Tuşlara tıkla ya da klavyenden çal.'}
          </span>
        </p>
        <div className={styles.octaves} role="group" aria-label={en ? 'Octave' : 'Oktav'}>
          <button type="button" onClick={() => shift(-1)} disabled={octave === -3} aria-label={en ? 'One octave down' : 'Bir oktav aşağı'}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <output aria-label={en ? 'Middle of the view' : 'Görünen yerin ortası'}>{noteName(MIDDLE_C + octave * 12, en ? 'en' : 'tr')}</output>
          <button type="button" onClick={() => shift(1)} disabled={octave === 3} aria-label={en ? 'One octave up' : 'Bir oktav yukarı'}>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
        <button type="button" className={styles.typing} aria-pressed={typing} onClick={() => setTyping((on) => !on)}>
          <Keyboard size={18} aria-hidden="true" />
          {typing ? (en ? 'Keyboard is on' : 'Klavye açık') : (en ? 'Play with the keyboard' : 'Klavyeyle çal')}
        </button>
        <span className={styles.map} data-on={typing ? '' : undefined}>
          <kbd>A</kbd>–<kbd>L</kbd> {en ? 'white keys' : 'beyaz tuşlar'} · <kbd>W</kbd> <kbd>E</kbd> <kbd>T</kbd> <kbd>Y</kbd> <kbd>U</kbd>{' '}
          {en ? 'black keys' : 'siyah tuşlar'} · <kbd>Z</kbd> <kbd>X</kbd> {en ? 'octave' : 'oktav'} · <kbd>Esc</kbd> {en ? 'off' : 'kapat'}
        </span>
        <output className={styles.note} aria-hidden="true">{note === null ? '' : noteName(note, en ? 'en' : 'tr')}</output>
      </div>
    </>
  );
}
