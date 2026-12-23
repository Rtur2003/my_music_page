import { useEffect, useRef, useState } from 'react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowUpRight, Pause, Play } from 'lucide-react';
import { artistProfile, coverArt, coverThumb } from '../data/music-catalog';
import { useReleases } from '../data/ReleasesContext';
import { usePlayer } from '../player/PlayerContext';
import { useTranslation } from '../i18n/LanguageContext';
import Crate from './Crate';
import styles from './ProjectList.module.css';

// The index shows this many records until "show all"; the rest stay in the HTML for crawlers.
const COLLAPSED_COUNT = 14;

export default function ProjectList() {
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(false);
  const [spotifyLoaded, setSpotifyLoaded] = useState(false);
  const { release: current, playing, play } = usePlayer();
  const { lang } = useTranslation();
  const en = lang === 'en';
  const { releases } = useReleases();
  const filtered = releases.filter(
    (release) => filter === 'all' || (filter === 'albums') === (release.type === 'album'),
  );
  const typeLabel = { album: en ? 'Album' : 'Albüm', ep: 'EP', single: 'Single' };
  const dateOf = (release) => (release.date
    ? new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(release.date))
    : release.year);

  // The index's height changed: scroll-linked effects need fresh positions.
  // (Not on first render: ScrollTrigger refreshes itself once the page has loaded.)
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return undefined;
    }
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(frame);
  }, [filter, releases, expanded]);

  return (
    <section id="project-list" className={styles.section}>
      <Crate en={en} />
      <div id="discography" className={`${styles.catalog} defer-render`}>
        <div className="section-head">
          <h3>{en ? 'Index of the crate' : 'Kasanın listesi'}</h3>
          <div className={styles.filters} role="group" aria-label={en ? 'Filter recordings' : 'Kayıtları filtrele'}>
            {[
              ['all', en ? 'All' : 'Tümü'],
              ['albums', en ? 'Albums' : 'Albümler'],
              ['singles', en ? 'Singles & EPs' : 'Single & EP'],
            ].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          {filtered.length} {en ? 'shown' : 'gösteriliyor'}
        </p>
        <div className={styles.catalogBody}>
          <aside className={styles.popular} aria-labelledby="popular-heading">
            <h3 id="popular-heading">{en ? 'Most played on Spotify' : 'Spotify’da en çok dinlenenler'}</h3>
            {/* Spotify's player sets third-party cookies, so it loads only when asked. */}
            {spotifyLoaded ? (
              <iframe
                title={en ? 'Hasan Arthur Altuntaş on Spotify: popular tracks' : 'Spotify’da Hasan Arthur Altuntaş: popüler parçalar'}
                src={`https://open.spotify.com/embed/artist/${artistProfile.spotifyId}?utm_source=generator&theme=0`}
                width="100%"
                height="352"
                allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              />
            ) : (
              <div className={styles.facade}>
                <p>{en ? 'Spotify’s own player, with the current top tracks. It sets Spotify cookies once loaded.' : 'Spotify’ın kendi oynatıcısı, güncel en çok dinlenenlerle. Yüklenince Spotify çerezleri kullanılır.'}</p>
                <button type="button" onClick={() => setSpotifyLoaded(true)}>
                  <Play size={15} aria-hidden="true" />
                  {en ? 'Load the Spotify player' : 'Spotify oynatıcısını yükle'}
                </button>
                <a href={artistProfile.spotifyUrl} target="_blank" rel="noopener">
                  {en ? 'Open in Spotify' : 'Spotify’da aç'} <ArrowUpRight size={14} aria-hidden="true" />
                </a>
              </div>
            )}
          </aside>
          <div className={styles.listing}>
            <ul id="discography-list" className={`${styles.index} ${expanded ? '' : styles.collapsed}`}>
              {filtered.map((track) => {
                const spinning = playing && current?.id === track.id;
                return (
                  <li key={track.id}>
                    <button type="button" className={styles.row} onClick={() => play(track)} aria-pressed={spinning} data-on-deck={current?.id === track.id ? '' : undefined}>
                      <span className={styles.thumb}>
                        <img src={coverThumb(track)} srcSet={`${coverThumb(track)} 64w, ${coverArt(track)} 300w`} sizes="48px" alt="" width="48" height="48" loading="lazy" decoding="async" />
                        <span aria-hidden="true">{spinning ? <Pause size={18} /> : <Play size={18} />}</span>
                      </span>
                      <span className={styles.rowTitle}>
                        {spinning && <i className="live-dot" aria-hidden="true" />}
                        {track.title}
                      </span>
                      <span className={styles.rowType}>{typeLabel[track.type]}{track.tracks > 1 && ` · ${track.tracks}`}</span>
                      <span className={styles.rowDate}>{dateOf(track)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {filtered.length > COLLAPSED_COUNT && (
              <button type="button" className={styles.showAll} aria-expanded={expanded} aria-controls="discography-list" onClick={() => setExpanded((v) => !v)}>
                {expanded
                  ? (en ? 'Show fewer' : 'Daha az göster')
                  : (en ? `Show all ${filtered.length}` : `Tümünü göster (${filtered.length})`)}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
