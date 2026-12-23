import { useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ArrowDown, ArrowUpRight, Disc3, Pause, Play } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { artistProfile, coverArt, fitTitle, shortTitle, yearRange } from '../data/music-catalog';
import { useReleases } from '../data/ReleasesContext';
import { usePlayer } from '../player/PlayerContext';
import { useScene } from '../three/useScene';
import DeckStage from './DeckStage';
import Turntable from './Turntable';
import styles from './Hero.module.css';

// Turkish ablative after a year, by how the number is read aloud: 2023’ten, 2026’dan, 2030’dan.
const LAST_DIGIT = ['', 'den', 'den', 'ten', 'ten', 'ten', 'dan', 'den', 'den', 'dan'];
const TENS = ['den', 'dan', 'den', 'dan', 'tan', 'den', 'tan', 'ten', 'den', 'dan'];
const since = (year) => LAST_DIGIT[year % 10] || TENS[Math.floor(year / 10) % 10];

// Rendered width of the sleeve (Hero.module.css); seo.js preloads the same candidate.
const SLEEVE_SIZES = '(max-width: 800px) 50vw, 29vw';

export default function Hero() {
  const rootRef = useRef(null);
  const progress = useRef(0);
  const deckRef = useRef(null);
  const { scene, attempt, ready, fail, lose } = useScene();
  const [picked, setPicked] = useState(0);
  const { lang } = useTranslation();
  const english = lang === 'en';
  // The sleeve and the main call to action always point at the newest release.
  const { releases } = useReleases();
  const latest = releases[0];
  const first = yearRange(releases)?.[0];
  const { release, playing, play, toggle } = usePlayer();
  // The turntable holds whatever is playing; at rest, the record picked from the crate.
  const onDeck = release ?? releases[picked] ?? latest;
  const latestPlaying = playing && release?.id === latest.id;
  const kindOf = { album: english ? 'album' : 'albüm', ep: 'EP', single: 'single' };
  const cueName = shortTitle(onDeck);
  const latestKind = kindOf[latest.type] ?? (english ? 'recording' : 'kayıt');
  const tracks = onDeck.tracks && (english ? `${onDeck.tracks} ${onDeck.tracks === 1 ? 'track' : 'tracks'}` : `${onDeck.tracks} parça`);
  const kind = { album: english ? 'Album' : 'Albüm', ep: 'EP', single: 'Single' }[onDeck.type];

  const record = useMemo(
    () => ({ title: onDeck.title, year: onDeck.year, kind, tracks, trackCount: onDeck.tracks, cover: coverArt(onDeck, true) }),
    [onDeck, kind, tracks],
  );

  const drop = (at) => play(onDeck, at);
  const park = () => { if (playing) toggle(); };
  const nextRecord = () => {
    const from = releases.findIndex((candidate) => candidate.id === onDeck.id);
    const next = (from + 1) % releases.length;
    setPicked(next);
    if (release) play(releases[next]);
  };

  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add('(prefers-reduced-motion: no-preference)', () => {
        const scrollTrigger = {
          trigger: rootRef.current,
          start: 'top top',
          end: 'bottom bottom',
          scrub: true,
          onUpdate: ({ progress: at }) => {
            progress.current = at;
            deckRef.current?.scrollTo(at);
          },
        };
        gsap.timeline({ scrollTrigger, defaults: { ease: 'none' } })
          // Opacity alone: the page's only h1 must stay there for screen readers.
          .to(`.${styles.title}`, { yPercent: -26, opacity: 0, duration: 0.42 }, 0.06)
          .to([`.${styles.bottomline}`, `.${styles.topline}`], { autoAlpha: 0, y: -24, duration: 0.26 }, 0.04)
          .fromTo(`.${styles.record}`, { rotation: 0 }, { rotation: 95, duration: 1 }, 0)
          .fromTo(`.${styles.cue}`, { autoAlpha: 0, y: 34 }, { autoAlpha: 1, y: 0, duration: 0.22 }, 0.62)
          .to({}, { duration: 0.16 });
      });
      return () => media.revert();
    },
    { scope: rootRef },
  );

  return (
    <section id="hero" ref={rootRef} className={styles.hero} data-scene={scene}>
      <div className={styles.frame}>
      <div className={styles.topline}>
        <span>{english ? 'Composer · Pianist · Producer' : 'Besteci · Piyanist · Prodüktör'}</span>
        <a href={artistProfile.spotifyUrl} target="_blank" rel="noopener">
          {english ? 'Hasan Arthur on Spotify' : 'Spotify’da Hasan Arthur'}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      </div>
      <h1 className={styles.title}>
        <span>Hasan</span>{' '}
        <span>
          Arthur<span className={styles.period}>.</span>
        </span>
        <small className="sr-only">
          {english
            ? ' Altuntaş, composer of cinematic music for film and games'
            : ' Altuntaş, sinematik film ve oyun müziği bestecisi'}
        </small>
      </h1>
      {/* Pointer-only extra: the play button below is the accessible control. */}
      <div className={styles.recordStage} aria-hidden="true" data-playing={playing ? '' : undefined}>
        <div className={styles.sleeve}>
          <img
            key={onDeck.id}
            src={coverArt(onDeck, true)}
            srcSet={`${coverArt(onDeck)} 300w, ${coverArt(onDeck, true)} 640w`}
            sizes={SLEEVE_SIZES}
            alt=""
            width="640"
            height="640"
            fetchPriority="high"
            decoding="async"
          />
        </div>
        <div className={styles.record}>
          <Turntable onTap={() => play(onDeck)} beatTarget={rootRef}>
            <div className={styles.recordLabel}>
              <img src="/assets/images/logo-mark-224.webp" srcSet="/assets/images/logo-mark-112.webp 84w, /assets/images/logo-mark-224.webp 168w" sizes="(max-width: 800px) 11vw, 7vw" alt="" width="105" height="140" loading="lazy" />
              <span>Hasan Arthur Altuntaş</span>
              <i />
            </div>
          </Turntable>
        </div>
      </div>
      {/* Pointer-only like the record above: each gesture has a button that does the same. */}
      <div className={styles.sceneFrame} aria-hidden="true">
        {scene !== 'none' && (
          <DeckStage
            key={attempt}
            record={record}
            progress={progress}
            beatTarget={rootRef}
            onTap={() => play(onDeck)}
            onDrop={drop}
            onPark={park}
            onReady={(deck) => { deckRef.current = deck; ready(); }}
            onFail={() => { deckRef.current = null; fail(); }}
            onLost={() => { deckRef.current = null; lose(); }}
          />
        )}
      </div>
      <div className={styles.cue}>
        <span className={styles.cueState}>
          {playing && <i className="live-dot" aria-hidden="true" />}
          {playing ? (english ? 'Playing' : 'Çalıyor') : (english ? 'On the deck' : 'Plakta')}
        </span>
        <h2 className={styles.cueTitle} {...fitTitle(cueName)}>{cueName}</h2>
        <span className={styles.cueFacts}>{[kind, onDeck.year, tracks].filter(Boolean).join(' · ')}</span>
        <div className={styles.cueActions}>
          <button type="button" className={styles.listen} onClick={() => play(onDeck)}>
            {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
            {playing ? (english ? 'Stop the platter' : 'Plağı durdur') : (english ? 'Drop the needle' : 'İğneyi indir')}
          </button>
          <button type="button" className={styles.swap} onClick={nextRecord}>
            <Disc3 size={18} aria-hidden="true" />
            {english ? 'Next record' : 'Sıradaki plak'}
          </button>
        </div>
      </div>
      <div className={styles.bottomline}>
        <p>
          {first && (
            <strong>
              {english ? `${releases.length} recordings since ${first}.` : `${first}’${since(first)} bu yana ${releases.length} kayıt.`}
            </strong>
          )}{' '}
          {english
            ? 'Film and game music reworked for piano and orchestra, and pieces of my own.'
            : 'Piyano ve orkestra için yeniden düzenlenmiş film ve oyun müzikleri, bir de kendi parçalarım.'}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.listen}
            onClick={() => play(latest)}
            title={latest.title}
            aria-pressed={latestPlaying}
          >
            {latestPlaying ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
            <span className={styles.listenKicker}>{english ? `New ${latestKind}` : `Yeni ${latestKind}`}</span>
            <span className={styles.listenTitle}>{latest.title}</span>
          </button>
          <a className={styles.explore} href="#project-list">
            {english ? 'Browse the records' : 'Plaklara göz at'}
            <ArrowDown size={19} aria-hidden="true" />
          </a>
        </div>
      </div>
      </div>
    </section>
  );
}
