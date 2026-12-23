// P6-6: one path in detail: the goal with its tier badge, the mode (players cannot switch it), the requirements with
// what the character has, the steps, the odds of the check step through the server's preview (the percentage only
// when the DM shows odds), and "Ask the DM", which opens the message thread with the DM.
import { usePathInjuries } from '../../../hooks/useInjuries';
import { spellTier, stepBlockedBy, stepProgress, TIERS_OF_PLAY } from '@dnd-manager/rules-engine';
import { Tag } from '../../../components/ui';
import type { PlayerPath, PlayerPathStep } from '../../../data/paths';
import { useRollPreview } from '../../../hooks/useCharacters';
import { useSrdClasses, useSrdSpells } from '../../../hooks/useLibrary';
import { useMessagePanel } from '../../../state/messagePanel';
import { Button } from '../../../components/ui';
import { PathGraph } from './PathGraph';
import {
  chainNodes,
  checkName,
  goalText,
  GOAL_KIND_NAMES,
  MODE_NAMES,
  PATH_STATUS_NAMES,
  requirementLine,
  rewardResultText,
  stepDetail,
  stepTitle,
  STEP_STATE_NAMES,
} from './pathText';
import restStyles from '../rest/rest.module.css';
import styles from './paths.module.css';

/** The tier of play of a spell goal, from the library's class tables. */
export function GoalTier({ goal }: { goal: PlayerPath['goal'] }) {
  const isSpell = goal.kind === 'spell' && !!goal.ref;
  const spells = useSrdSpells(isSpell);
  const classes = useSrdClasses(isSpell);
  if (!isSpell || !spells.data || !classes.data) return null;
  const spell = spells.data.find(s => s.name.toLowerCase() === goal.ref!.trim().toLowerCase());
  if (!spell) return null;
  const tier = spellTier(spell, classes.data);
  if (tier === 'unknown') return null;
  const label = TIERS_OF_PLAY.find(t => t.tier === tier)?.label ?? '';
  return <Tag>{`Tier ${tier}${tier === 4 ? ', endgame' : ''} (${label.toLowerCase()})`}</Tag>;
}

/** A check step's odds, from the server's preview of the character's roll. */
function CheckOdds({
  campaignId,
  characterId,
  step,
  blocked,
  isDm,
}: {
  campaignId: string;
  characterId: string;
  step: PlayerPathStep;
  blocked: boolean;
  isDm: boolean;
}) {
  const skill = typeof step.params.skill === 'string' ? step.params.skill : null;
  const dc = typeof step.params.dc === 'number' ? step.params.dc : null;
  const showOdds = step.params.showOdds !== false;
  const preview = useRollPreview(
    skill && dc && step.state !== 'done' && (showOdds || isDm)
      ? { campaignId, characterId, kind: 'check', key: skill, target: dc }
      : null,
  );
  if (!skill || !dc || step.state === 'done') return null;
  const what = `${checkName(skill)} check, DC ${dc}`;
  let odds: string;
  if (!showOdds && !isDm) odds = 'The DM keeps the odds of this one to themselves.';
  else if (preview.data) {
    const bonus = preview.data.bonus < 0 ? `${preview.data.bonus}` : `+${preview.data.bonus}`;
    odds = preview.data.autoFail
      ? `It would fail now: ${preview.data.autoFail}.`
      : `Your bonus ${bonus}: ${Math.round(preview.data.chance * 100)}% chance.${!showOdds ? ' (Hidden from the player.)' : ''}`;
  } else if (preview.isError) odds = 'The odds could not be worked out just now.';
  else odds = 'Working out the odds…';
  return (
    <p className={styles.odds}>
      <strong>Final trial: {what}.</strong> {odds}
      {blocked && ' Opens once the steps before it are done.'}
    </p>
  );
}

export function PathDetail({
  campaignId,
  characterId,
  path,
  isDm,
  canAsk,
}: {
  campaignId: string;
  characterId: string;
  path: PlayerPath;
  isDm: boolean;
  canAsk: boolean;
}) {
  const showThread = useMessagePanel(s => s.setOpen);
  // P6-8: injuries this path would mend, through a visible path cure
  const mends = usePathInjuries(path.id);
  const progress = stepProgress(path);
  const checkStep = [...path.steps].reverse().find(s => s.kind === 'pass_check' && s.state !== 'hidden');
  return (
    <article className={styles.detail} aria-labelledby={`path-${path.id}`}>
      <h3 id={`path-${path.id}`} className={styles.heading}>
        {path.name}
      </h3>
      <div className={styles.badges}>
        <Tag>{`Goal: ${goalText(path.goal)}`}</Tag>
        <span className={styles.meta}>{GOAL_KIND_NAMES[path.goal.kind]}</span>
        <GoalTier goal={path.goal} />
        <Tag>{MODE_NAMES[path.mode]}</Tag>
        <Tag>{PATH_STATUS_NAMES[path.status]}</Tag>
      </div>
      {(mends.data ?? []).map(i => (
        <p key={i.injuryId} className={styles.meta}>
          {`Linked: this path would mend ${i.characterId === characterId ? 'your' : `${i.characterName}'s`} ${i.name}.`}
        </p>
      ))}
      <p className={styles.meta}>
        {path.mode === 'standard'
          ? 'Standard 5e: the SRD’s class and level rules apply.'
          : 'DM variant: the DM’s own road, with its own steps.'}
      </p>

      <PathGraph nodes={chainNodes(path)} name={goalText(path.goal)} />

      {path.status === 'completed' && <p className={restStyles.status}>{rewardResultText(path.rewardResult)}</p>}

      <section aria-label="Requirements" className={restStyles.box}>
        <h4 className={restStyles.subLabel}>Requirements</h4>
        {path.requirements.length === 0 ? (
          <p className={restStyles.muted}>None.</p>
        ) : (
          <ul className={styles.lines}>
            {path.requirements.map((r, i) => {
              const line = requirementLine(r);
              return (
                <li key={i} className={styles.line} data-met={line.met}>
                  <span className={styles.lineTitle}>
                    {line.text} <span className={styles.lineState}>({line.met ? 'met' : 'not met'})</span>
                  </span>
                  <span className={styles.lineState}>{line.actual}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label="Steps" className={restStyles.box}>
        <h4 className={restStyles.subLabel}>
          Quest steps{path.mode === 'variant' ? ' (DM variant)' : ''}
          {progress.total > 0 && `: ${progress.done} of ${progress.total} done`}
        </h4>
        {path.steps.length === 0 ? (
          <p className={restStyles.muted}>{isDm ? 'No steps yet.' : 'No steps to show yet.'}</p>
        ) : (
          <ol className={styles.lines}>
            {path.steps.map(s => {
              const detail = stepDetail(s);
              const note = s.result?.note;
              return (
                <li key={s.id} className={styles.line} data-state={s.state}>
                  <span className={styles.lineMain}>
                    <span className={styles.lineTitle}>
                      {stepTitle(s)}
                      {s.optional && ' (optional)'}
                    </span>
                    {detail && <span className={styles.lineState}>{detail}</span>}
                    {note && <span className={styles.lineState}>{note}</span>}
                    {s.result?.auto && s.result.event?.text && (
                      <span className={styles.lineState}>Done by itself: {s.result.event.text}</span>
                    )}
                  </span>
                  <span className={styles.lineState}>{STEP_STATE_NAMES[s.state]}</span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {checkStep && (
        <CheckOdds
          campaignId={campaignId}
          characterId={characterId}
          step={checkStep}
          blocked={stepBlockedBy(path, checkStep.id).length > 0}
          isDm={isDm}
        />
      )}

      {canAsk && !isDm && (
        <div className={restStyles.actions}>
          <Button variant="ghost" onClick={() => showThread(true)}>
            Ask the DM
          </Button>
        </div>
      )}
    </article>
  );
}
