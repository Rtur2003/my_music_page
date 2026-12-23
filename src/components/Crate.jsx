import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { albumService, albumUrl, coverArt, featured, shortTitle, yearRange } from '../data/music-catalog';
import { useReleases } from '../data/ReleasesContext';
import { usePlayer } from '../player/PlayerContext';
import { useScene } from '../three/useScene';
import CrateStage from './CrateStage';
import Timeline from './Timeline';
import styles from './Crate.module.css';

const clamp = (value) => Math.min(Math.max(value, 0), 1);

// The whole discography in one record crate. Scrolling goes through it and stops at the
// featured records; drag, tap, the arrows and the release timeline reach every other one.
export default function Crate({ en }) {
  const rootRef = useRef(null);
  const crateRef = useRef(null);
  const arrival = useRef(0);
  const { scene, attempt, ready, fail, lose } = useScene();
  const { releases, live, updatedAt } = useReleases();
  const { release: current, playing, play } = usePlayer();
  const [picked, setPicked] = useState(releases[0].id);
  const chosen = Math.max(releases.findIndex((release) => release.id === picked), 0);
  const release = releases[chosen];
  const onDeck = current ? releases.findIndex(({ id }) => id === current.id) : -1;
  const sounding = playing && onDeck === chosen;

  const choose = useCallback((i) => setPicked(releases[Math.min(Math.max(i, 0), releases.length - 1)].id), [releases]);
  // The records that scrolling stops at, from the front of the crate to the back.
  const stops = useMemo(() => [...new Set([0, ...featured.map(({ id }) => releases.findIndex((r) => r.id === id))])]
    .filter((i) => i >= 0).sort((a, b) => a - b), [releases]);

  useEffect(() => {
    const root = rootRef.current;
    const runway = root.querySelector('[data-runway]');
    let stop = -1;
    let frame = 0;
    const walk = () => {
      frame = 0;
      const { top, height } = runway.getBoundingClientRect();
      const view = window.innerHeight;
      const spare = height - view;
      arrival.current = clamp((view - top) / (view * 1.3));
      crateRef.current?.scrollTo(arrival.current);
      // The crate has its own record: the small one that follows the page steps aside.
      document.documentElement.toggleAttribute('data-crate', top < view * 0.45 && top + height > view * 0.55);
      if (spare < view * 0.5) return;
      const next = Math.min(Math.floor(clamp((-top / spare - 0.1) / 0.8) * stops.length), stops.length - 1);
      if (next === stop) return;
      // Only a new stop moves the hand, so a record picked by the visitor stays up.
      if (stop >= 0 || next > 0) choose(stops[next]);
      stop = next;
    };
    const onScroll = () => { frame ||= requestAnimationFrame(walk); };
    const around = new IntersectionObserver((entries) => {
      if (entries.at(-1).isIntersecting) window.addEventListener('scroll', onScroll, { passive: true });
      else window.removeEventListener('scroll', onScroll);
      onScroll();
    }, { rootMargin: '30% 0px' });
    around.observe(root);
    return () => {
      around.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      document.documentElement.removeAttribute('data-crate');
    };
  }, [stops, choose]);

  const kinds = { album: en ? 'Album' : 'Albüm', ep: 'EP', single: 'Single' };
  const tracksOf = ({ tracks }) => tracks && (en ? `${tracks} ${tracks === 1 ? 'track' : 'tracks'}` : `${tracks} parça`);
  const dateOf = ({ date }, style) => date && new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', style).format(new Date(date));
  const years = yearRange(releases);
  const name = shortTitle(release);
  const isFeatured = featured.some(({ id }) => id === release.id);

  return (
    <div ref={rootRef} className={styles.crate} data-scene={scene}>
      <div data-runway className={styles.runway}>
        <div className={styles.frame}>
          <div className={`section-head ${styles.head}`}>
            <h2>{en ? 'Discography' : 'Diskografi'}</h2>
            <span>
              {live && <i className="live-dot" aria-hidden="true" />}
              {releases.length} {en ? 'releases' : 'yayın'}
              {live && updatedAt && ` · ${en ? 'updated' : 'güncellendi:'} ${dateOf({ date: updatedAt }, { day: 'numeric', month: 'long' })}`}
            </span>
          </div>

          <div className={styles.flat} aria-hidden="true">
            <span className={styles.flatDisc} />
            <img
              key={release.id}
              src={coverArt(release, true)}
              srcSet={`${coverArt(release)} 300w, ${coverArt(release, true)} 640w`}
              sizes="(max-width: 800px) 62vw, 34vw"
              alt=""
              width="640"
              height="640"
              loading="lazy"
              decoding="async"
            />
          </div>
          {/* Pointer-only: the buttons and the timeline below do the same. */}
          <div className={styles.sceneFrame} aria-hidden="true">
            {scene !== 'none' && (
              <CrateStage
                key={`${attempt} ${releases.length} ${releases[0].id}`}
                rootRef={rootRef}
                releases={releases}
                card={['Hasan Arthur', `${releases.length} ${en ? 'records' : 'kayıt'}${years ? ` · ${years[0]}–${years[1]}` : ''}`]}
                describe={(r) => ({ title: r.title, year: r.year, kind: kinds[r.type], tracks: tracksOf(r) })}
                chosen={chosen}
                onDeck={onDeck}
                arrival={arrival}
                onPick={choose}
                onPlay={(i) => play(releases[i])}
                onReady={(crate) => { crateRef.current = crate; ready(); }}
                onFail={() => { crateRef.current = null; fail(); }}
                onLost={() => { crateRef.current = null; lose(); }}
              />
            )}
          </div>

          <div className={styles.now}>
            <p className={styles.place}>
              {chosen + 1} / {releases.length}
              {isFeatured && <span>{en ? 'Selected recording' : 'Seçili kayıt'}</span>}
            </p>
            <h3 key={release.id} className={styles.title} data-long={name.length > 22 ? '' : undefined}>{name}</h3>
            <p className={styles.facts}>
              {name !== release.title && <span className={styles.full}>{release.title}</span>}
              {[kinds[release.type], dateOf(release, { day: 'numeric', month: 'long', year: 'numeric' }), tracksOf(release)].filter(Boolean).join(' · ')}
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.listen} onClick={() => play(release)} aria-pressed={sounding}>
                {sounding ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
                {sounding ? (en ? 'Pause' : 'Duraklat') : (en ? 'Listen' : 'Dinle')}
              </button>
              <a href={albumUrl(release)} target="_blank" rel="noopener" aria-label={`${release.title}, ${albumService(release)}`}>
                {albumService(release)} <ArrowUpRight size={15} aria-hidden="true" />
              </a>
              <span className={styles.steps} role="group" aria-label={en ? 'Go through the crate' : 'Kasada gezin'}>
                <button type="button" onClick={() => choose(chosen - 1)} disabled={chosen === 0} aria-label={en ? 'Previous record' : 'Önceki kayıt'}>
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => choose(chosen + 1)} disabled={chosen === releases.length - 1} aria-label={en ? 'Next record' : 'Sonraki kayıt'}>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>

          <Timeline releases={releases} chosen={release} current={current} playing={playing} onSeek={(r) => setPicked(r.id)} onPlay={play} en={en} />
        </div>
      </div>
    </div>
  );
}
