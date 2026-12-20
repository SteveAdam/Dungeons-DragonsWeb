// P4-11: the player's bottom navigation on a phone (the mockup's dark bar): Here, Sheet, Pack and Notes. Here is the map
// with what is around the character over it; pressing it again on that map folds the sheet away or brings it back.
import { Backpack, MapPin, NotebookText, ScrollText, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useBottomBar } from '../../hooks/useBottomBar';
import { PHONE_TABS, usePlayerShell, type PhoneTab, type PlayerShell } from '../../hooks/usePlayerShell';
import { useHereSheet } from '../../state/hereSheet';
import { useLastTabStore } from '../../state/lastTab';
import { ICON_PROPS } from '../ui';
import styles from './PlayerNav.module.css';

const TABS: Record<PhoneTab, { label: string; icon: LucideIcon }> = {
  here: { label: 'Here', icon: MapPin },
  sheet: { label: 'Sheet', icon: ScrollText },
  pack: { label: 'Pack', icon: Backpack },
  notes: { label: 'Notes', icon: NotebookText },
};

export function PlayerNav({ campaignId }: { campaignId: string }) {
  const { shell } = usePlayerShell(campaignId);
  return shell && <Nav campaignId={campaignId} shell={shell} />;
}

function Nav({ campaignId, shell }: { campaignId: string; shell: PlayerShell }) {
  useBottomBar('nav');
  const { pathname, search } = useLocation();
  const { open, setOpen } = useHereSheet();
  const remember = useLastTabStore(s => s.remember);
  const { active } = shell;
  useEffect(() => {
    if (active) remember(campaignId, 'phone', active);
  }, [campaignId, active, remember]);
  // over the character sheet (no map yet) the Here tab is open when the address says so
  const overSheet = active === 'sheet' && new URLSearchParams(search).has('here');
  const current = overSheet ? 'here' : active;

  return (
    <nav aria-label="Your character" className={styles.nav}>
      {PHONE_TABS.map(id => {
        const { label, icon: Icon } = TABS[id];
        return (
          <Link
            key={id}
            to={shell.links[id]}
            className={styles.tab}
            aria-current={current === id ? 'page' : undefined}
            onClick={e => {
              if (id !== 'here') return;
              if (pathname === shell.links.here) {
                e.preventDefault();
                setOpen(!open);
              } else setOpen(true);
            }}
          >
            <Icon {...ICON_PROPS} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
