import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './Timeline.module.css';

// Every release on one time axis: a mark per record at its release date, its height the
// number of tracks. It is the slider of the crate above: pull along it, or use the arrow
// keys, and the hand in the crate goes to that record. Enter plays it.
const APART = [3, 4.5]; // pixels from one mark to the next, at least: narrow and wide

// Moves neighbours in a crowded month apart, evenly to both sides, and leaves the others alone.
function spread(places, apart, width) {
  const groups = [];
  places.forEach((place, i) => {
    let group = { sum: place - i * apart, count: 1 };
    while (groups.length && groups.at(-1).sum / groups.at(-1).count > group.sum / group.count) {
      const before = groups.pop();
      group = { sum: before.sum + group.sum, count: before.count + group.count };
    }
    groups.push(group);
  });
  const last = width - (places.length - 1) * apart;
  return groups.flatMap(({ sum, count }) => Array(count).fill(sum / count)).map((base, i) => Math.min(base, last) + i * apart);
}

export default function Timeline({ releases, chosen, current, playing, onSeek, onPlay, en }) {
  const plotRef = useRef(null);
  const [hovered, setHovered] = useState(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    if (!plotRef.current) return undefined;
    const sizer = new ResizeObserver(([entry]) => setWidth(Math.max(Math.round(entry.contentRect.width), 200)));
    sizer.observe(plotRef.current);
    return () => sizer.disconnect();
  }, []);

  const model = useMemo(() => {
    // Turned round before sorting, so records of one day keep the crate's order too.
    const dated = releases
      .filter((r) => r.date)
      .map((r) => ({ release: r, t: Date.parse(r.date) }))
      .reverse()
      .sort((a, b) => a.t - b.t);
    if (dated.length < 2) return null;
    const firstYear = new Date(dated[0].t).getUTCFullYear();
    const lastYear = new Date(dated[dated.length - 1].t).getUTCFullYear();
    const start = Date.UTC(firstYear, 0, 1);
    const end = Date.UTC(lastYear + 1, 0, 1);
    const maxTracks = Math.max(...dated.map((d) => d.release.tracks ?? 1), 2);
    const places = spread(dated.map(({ t }) => ((t - start) / (end - start)) * width), APART[width < 600 ? 0 : 1], width);
    const marks = dated.map((d, i) => ({
      ...d,
      x: (places[i] / width) * 100,
      h: ((d.release.tracks ?? 1) - 1) / (maxTracks - 1),
    }));
    const years = [];
    for (let y = firstYear; y <= lastYear; y++) {
      const first = marks.findIndex((m) => new Date(m.t).getUTCFullYear() === y);
      years.push({ y, first, x: ((Date.UTC(y, 0, 1) - start) / (end - start)) * 100 });
    }
    return { marks, years };
  }, [releases, width]);

  if (!model) return null;
  const { marks, years } = model;
  const at = marks.findIndex((m) => m.release.id === chosen.id);
  const playingIndex = marks.findIndex((m) => m.release.id === current?.id);
  const tip = hovered === null || hovered === at ? null : marks[hovered];

  const dateLabel = (release) => new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(release.date));
  const tracksLabel = (n) => (en ? `${n} ${n === 1 ? 'track' : 'tracks'}` : `${n} parça`);
  const describe = (release) => `${release.title}, ${dateLabel(release)}, ${tracksLabel(release.tracks ?? 1)}`;

  const nearest = (clientX) => {
    const box = plotRef.current.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * 100;
    let best = 0;
    for (let i = 1; i < marks.length; i++) if (Math.abs(marks[i].x - x) < Math.abs(marks[best].x - x)) best = i;
    return best;
  };
  const seek = (i) => onSeek(marks[Math.min(Math.max(i, 0), marks.length - 1)].release);

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    seek(nearest(event.clientX));
  };
  const onPointerMove = (event) => {
    const i = nearest(event.clientX);
    if (event.pointerType === 'mouse') setHovered(i);
    if (event.currentTarget.hasPointerCapture(event.pointerId) && i !== at) seek(i);
  };
  const onKeyDown = (event) => {
    const last = marks.length - 1;
    const next = {
      ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1,
      PageDown: at - 10, PageUp: at + 10, Home: 0, End: last,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      seek(next);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onPlay(chosen);
    }
  };

  return (
    <div className={styles.timeline}>
      <div
        ref={plotRef}
        className={styles.plot}
        tabIndex={0}
        role="slider"
        aria-orientation="horizontal"
        aria-label={en ? 'Recordings by date. Arrow keys browse, Enter plays.' : 'Tarihe göre kayıtlar. Ok tuşlarıyla gezin, Enter ile çal.'}
        aria-valuemin={1}
        aria-valuemax={marks.length}
        aria-valuenow={at + 1}
        aria-valuetext={describe(chosen)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHovered(null)}
        onKeyDown={onKeyDown}
      >
        {years.map(({ y, x }) => <span key={y} className={styles.line} style={{ left: `${x}%` }} aria-hidden="true" />)}
        {marks.map((m, i) => (
          <span
            key={m.release.id}
            className={styles.mark}
            style={{ left: `${m.x}%`, '--h': m.h }}
            data-chosen={i === at ? '' : undefined}
            data-hovered={i === hovered ? '' : undefined}
            data-playing={i === playingIndex && playing ? '' : undefined}
            aria-hidden="true"
          />
        ))}
        {tip && (
          <span className={styles.tip} style={{ left: `${tip.x}%`, '--x': tip.x }} aria-hidden="true">
            <strong>{tip.release.title}</strong>
            <span>{dateLabel(tip.release)} · {tracksLabel(tip.release.tracks ?? 1)}</span>
          </span>
        )}
      </div>
      <div className={styles.years} role="group" aria-label={en ? 'Go to a year' : 'Yıla git'}>
        {years.map(({ y, x, first }) => (
          <button key={y} type="button" style={{ left: `${x}%`, width: `${100 / years.length}%` }} onClick={() => seek(first)} disabled={first < 0}><span>{y}</span></button>
        ))}
      </div>
      <p className={styles.key}>
        {en ? 'Height: number of tracks' : 'Çizgi boyu: parça sayısı'}
      </p>
    </div>
  );
}
