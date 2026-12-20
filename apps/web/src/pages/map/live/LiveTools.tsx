// P4-11: the live table's tool column: talk as an NPC, (later) run combat, keep notes. The tab that was open is
// remembered per campaign.
import { Feather, MessagesSquare, Swords } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { LoadingRunes } from '../../../components/LoadingRunes';
import { Paper, RibbonTabs } from '../../../components/ui';
import { friendlyMessage } from '../../../data/errors';
import { useEntities } from '../../../hooks/useEntities';
import { useLastTabStore } from '../../../state/lastTab';
import { LiveNotes } from './LiveNotes';
import styles from './live.module.css';

const DialogueTool = lazy(() => import('../../dialogue/DialoguePage').then(m => ({ default: m.DialogueTool })));

const TABS = [
  { id: 'dialogue', label: 'Dialogue', icon: MessagesSquare },
  { id: 'combat', label: 'Combat', icon: Swords },
  { id: 'notes', label: 'Notes', icon: Feather },
];

function LiveDialogue({ campaignId }: { campaignId: string }) {
  const entities = useEntities(campaignId, true);
  const npcs = (entities.data ?? []).filter(e => e.type === 'npc');
  const [chosen, setChosen] = useState<string | null>(null);
  const npc = npcs.find(n => n.id === chosen) ?? npcs[0];

  if (entities.isPending) return <p role="status">Gathering the folk…</p>;
  if (entities.isError)
    return (
      <p role="alert" className={styles.alert}>
        {friendlyMessage(entities.error)}
      </p>
    );
  if (!npc) return <p className={styles.muted}>No NPCs yet. Make one in the Codex, then speak as them here.</p>;
  return (
    <div className={styles.form}>
      <label className={styles.field}>
        Speak as
        <select className={styles.select} value={npc.id} onChange={e => setChosen(e.target.value)}>
          {npcs.map(n => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </label>
      <Suspense fallback={<LoadingRunes>Finding the NPC…</LoadingRunes>}>
        <DialogueTool key={npc.id} campaignId={campaignId} npcId={npc.id} compact />
      </Suspense>
    </div>
  );
}

export function LiveTools({ campaignId }: { campaignId: string }) {
  const stored = useLastTabStore(s => s.tabs[campaignId]?.tools);
  const remember = useLastTabStore(s => s.remember);
  const tab = TABS.some(t => t.id === stored) ? stored! : 'dialogue';
  const label = TABS.find(t => t.id === tab)!.label;
  return (
    <Paper as="aside" texture="flat" aria-label="Table tools" className={styles.tools}>
      <RibbonTabs
        aria-label="Table tools"
        tabs={TABS}
        value={tab}
        onChange={next => remember(campaignId, 'tools', next)}
        className={styles.toolTabs}
      />
      <div role="tabpanel" aria-label={label} className={styles.toolBody}>
        {tab === 'dialogue' ? (
          <LiveDialogue campaignId={campaignId} />
        ) : tab === 'notes' ? (
          <LiveNotes campaignId={campaignId} />
        ) : (
          <p className={styles.muted}>
            The initiative order and the fight itself arrive with combat, in a later update. Until then, Roll for party
            on the bar below can roll everyone’s saves.
          </p>
        )}
      </div>
    </Paper>
  );
}
