import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { projectUrl, TRACKS } from '../data/projects';
import repos from '../data/repos.json' with { type: 'json' };
import styles from './Software.module.css';

export default function Software() {
  const { lang } = useTranslation();
  const en = lang === 'en';
  const updated = new Intl.DateTimeFormat(en ? 'en-GB' : 'tr-TR', { month: 'long', year: 'numeric' });

  return (
    <section id="software" className={`${styles.software} defer-render`} aria-labelledby="software-heading">
      <div className={`section-head ${styles.head}`}>
        <h2 id="software-heading">{en ? 'Software' : 'Yazılım'}</h2>
        <span>{TRACKS.length} {en ? 'projects' : 'proje'}</span>
      </div>
      <div className={styles.copy}>
        <p>{en ? 'Projects on sound and AI. Most are open source, with the code on GitHub.' : 'Ses ve yapay zekâ üzerine projeler. Çoğu açık kaynak, kodları GitHub’da.'}</p>
        <div className={styles.links}>
          <a href="https://hasan-arthur-altuntas.xyz" target="_blank" rel="me noopener">
            {en ? 'CrownCode platform' : 'CrownCode platformu'}
            <ArrowUpRight size={18} aria-hidden="true" />
          </a>
          <a href="https://github.com/Rtur2003" target="_blank" rel="me noopener">
            {en ? 'All projects on GitHub' : 'Tüm projeler GitHub’da'}
            <ArrowUpRight size={18} aria-hidden="true" />
          </a>
        </div>
      </div>

      <ol className={styles.tracklist}>
        {TRACKS.map((track) => {
          const repo = repos[track.repo];
          const url = projectUrl(track, repos, lang);
          const body = (
            <>
              <span className={styles.name}>{track.name}</span>
              <span className={styles.hook}>
                {track[lang]}
                <span className={styles.stack}>{track.stack}</span>
              </span>
              <span className={styles.date}>
                {repo?.pushedAt && <><span className="sr-only">{en ? 'Updated' : 'Güncellendi:'} </span>{updated.format(new Date(repo.pushedAt))}</>}
                {!url && <span>{en ? 'Code not public' : 'Kodu kapalı'}</span>}
              </span>
            </>
          );
          return (
            <li key={track.repo}>
              {url ? (
                <a href={url} target="_blank" rel="noopener" className={styles.track}>
                  {body}
                  <ArrowUpRight className={styles.arrow} size={18} aria-hidden="true" />
                </a>
              ) : <div className={styles.track}>{body}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
