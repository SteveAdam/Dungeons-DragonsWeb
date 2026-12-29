import { useMatch } from 'react-router-dom';
import { useDmMode } from '../hooks/useDmMode';
import { useDmIndicator } from '../state/dmIndicator';
import styles from './DmModeSwitch.module.css';
import { GameIcon } from './ui';

/**
 * Lives in the header: the DM's wax switch for DM mode, on every page of a campaign they run, and the wax-red rule
 * across the top of the window while the page on screen shows DM-only content. Players see neither.
 */
export function DmModeIndicator() {
  const campaignId = useMatch('/campaigns/:campaignId/*')?.params.campaignId;
  const { isDm, dmMode, setDmMode } = useDmMode(campaignId);
  const active = useDmIndicator(s => s.active);
  if (!isDm) return null;
  return (
    <>
      {active && <span aria-hidden="true" className={styles.rule} />}
      <label
        className={styles.switch}
        title={dmMode ? 'Hidden maps, pins and notes are visible to you' : 'You are seeing what players see'}
      >
        <GameIcon name="torch" className={dmMode ? styles.torch : undefined} />
        <input
          type="checkbox"
          role="switch"
          checked={dmMode}
          onChange={e => setDmMode(e.target.checked)}
          className={styles.input}
        />
        <span className={styles.label}>DM mode</span>
        <span aria-hidden="true" className={styles.track}>
          <span className={styles.thumb} />
        </span>
      </label>
    </>
  );
}
