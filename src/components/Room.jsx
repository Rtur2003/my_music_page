import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../i18n/LanguageContext';
import { stopsOf } from '../data/music-catalog';
import { useReleases } from '../data/ReleasesContext';
import { usePlayer } from '../player/PlayerContext';
import { useScene } from '../three/useScene';
import { RoomContext } from './RoomContext';
import RoomStage from './RoomStage';
import styles from './Room.module.css';

// The turntable and the record crate stand on one table: a single canvas stays behind the first
// two sections, and scrolling carries the camera from one to the other.
export default function Room({ children }) {
  const room = useRef(null);
  const { scene: deck, attempt, ready, fail, lose } = useScene();
  const [stocked, setStocked] = useState(null); // whether the crate could be built
  const { lang } = useTranslation();
  const { releases } = useReleases();
  const { platter } = usePlayer();
  const [picked, setPicked] = useState(() => releases[stopsOf(releases)[0]].id);
  const chosen = Math.max(releases.findIndex(({ id }) => id === picked), 0);
  const onDeck = platter ?? releases[0];
  const choose = useCallback((i) => setPicked(releases[Math.min(Math.max(i, 0), releases.length - 1)].id), [releases]);

  const crate = deck === 'none' || stocked === false ? 'none' : stocked && deck === 'deep' ? 'deep' : 'flat';
  const shared = useMemo(() => ({ room, deck, crate, chosen, choose, onDeck }), [deck, crate, chosen, choose, onDeck]);

  return (
    <RoomContext.Provider value={shared}>
      <div className={styles.room}>
        {/* Pointer-only: each gesture has a button that does the same. */}
        {deck !== 'none' && (
          <RoomStage
            key={attempt}
            en={lang === 'en'}
            onReady={ready}
            onStocked={setStocked}
            onFail={fail}
            onLost={() => { setStocked(null); lose(); }}
          />
        )}
        {children}
      </div>
    </RoomContext.Provider>
  );
}
