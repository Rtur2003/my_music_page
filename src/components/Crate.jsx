import { useEffect, useMemo, useRef } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { albumService, albumUrl, coverArt, featured, fitTitle, labelOf, shortTitle, stopsOf } from '../data/music-catalog';
import { useReleases } from '../data/ReleasesContext';
import { useTranslation } from '../i18n/LanguageContext';
import { usePlayer } from '../player/PlayerContext';
import { useRoom } from './RoomContext';
import Timeline from './Timeline';
import styles from './Crate.module.css';

const clamp = (value) => Math.min(Math.max(value, 0), 1);

// The whole discography in one record crate, beside the turntable (Room.jsx). Scrolling goes
// through it and stops at the featured records; drag, tap, the arrows and the release timeline
// reach every other one. Everywhere, right means newer, and record 1 is the first release.
export default function Crate() {
  const rootRef = useRef(null);
  const { room, crate: scene, chosen, choose } = useRoom();
  const { lang } = useTranslation();
  const en = lang === 'en';
  const { releases, live, updatedAt } = useReleases();
  const { release: current, playing, play } = usePlayer();
  const release = releases[chosen];
  const sounding = playing && current?.id === release.id;
  // The records that scrolling stops at, from the front of the crate to the back.
  const stops = useMemo(() => stopsOf(releases), [releases]);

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
      // The first tenth of the way belongs to the caption that fades out (Hero.jsx).
      room.current?.travelTo(clamp((0.9 * view - top) / (0.9 * view)));
      root.toggleAttribute('data-here', top < view * 0.12);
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
    // `scene`: a room that has just been drawn asks where the page stands.
  }, [stops, choose, room, scene]);

  const { kind, tracks } = labelOf(release, en);
  const dateOf = ({ date }, style) => date && new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', style).format(new Date(date));
  const name = shortTitle(release);
  const isFeatured = featured.some(({ id }) => id === release.id);

  return (
    <section id="project-list" ref={rootRef} className={styles.crate} data-scene={scene}>
      <div data-runway className={styles.runway}>
        <div className={styles.frame}>
          <div className={`section-head ${styles.head}`}>
            <h2>{en ? 'Discography' : 'Diskografi'}</h2>
            <span>
              {live && <i className="live-dot" aria-hidden="true" />}
              {releases.length} {en ? 'recordings' : 'kayıt'}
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
          <div className={styles.now}>
            <p className={styles.place}>
              {releases.length - chosen} / {releases.length}
              {isFeatured && <span>{en ? 'Selected recording' : 'Seçili kayıt'}</span>}
            </p>
            <h3 key={release.id} className={styles.title} {...fitTitle(name)}>{name}</h3>
            <p className={styles.facts}>
              {name !== release.title && <span className={styles.full}>{release.title}</span>}
              {[kind, dateOf(release, { day: 'numeric', month: 'long', year: 'numeric' }), tracks].filter(Boolean).join(' · ')}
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
                <button type="button" onClick={() => choose(chosen + 1)} disabled={chosen === releases.length - 1} aria-label={en ? 'Older record' : 'Daha eski kayıt'}>
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => choose(chosen - 1)} disabled={chosen === 0} aria-label={en ? 'Newer record' : 'Daha yeni kayıt'}>
                  <ChevronRight size={20} aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>

          <Timeline releases={releases} chosen={release} current={current} playing={playing} onSeek={(r) => choose(releases.indexOf(r))} onPlay={play} en={en} />
        </div>
      </div>
    </section>
  );
}
