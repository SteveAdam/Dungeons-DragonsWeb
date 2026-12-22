// P6-3: the DM's rests, in the Party tab: the players' requests to approve or decline, the rests under way (who
// has chosen their Hit Point Dice, end now, interrupt with a random encounter roll), starting a rest for any group,
// and the rest log. Approving a rest that moves the clock while another group is busy asks the DM first.
import { useId, useState, type FormEvent } from 'react';
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';
import { Button, Input } from '../../../components/ui';
import type { CharacterSummary } from '../../../data/characters';
import { friendlyMessage } from '../../../data/errors';
import type { PartyGroup } from '../../../data/partyGroups';
import {
  OPEN_STATUSES,
  RestWarning,
  type ApproveOptions,
  type EncounterRoll,
  type RestKind,
  type RestRequest,
} from '../../../data/rest';
import { usePartyGroups } from '../../../hooks/useHere';
import { useEndWhenDue, useRestAction, useRestLog, useRestRequests, useRestsLive } from '../../../hooks/useRest';
import { RestWarningDialog } from '../../characters/rest/RestWarningDialog';
import { describeResult, describeLogEntry, describeStatus, RestName, restName } from '../../characters/rest/restText';
import styles from '../../characters/rest/rest.module.css';
import party from './party.module.css';

type Who = { groupId: string } | { characterId: string };
type Approval = { request: RestRequest } | { start: { who: Who; kind: RestKind } };

const nameOf = (r: RestRequest, groups: readonly PartyGroup[], names: Map<string, string>) =>
  r.groupId
    ? (groups.find(g => g.id === r.groupId)?.name ?? 'A group')
    : (names.get(r.characterId ?? '') ?? 'A character');

export function RestQueue({ campaignId, characters }: { campaignId: string; characters: CharacterSummary[] }) {
  const requests = useRestRequests(campaignId);
  const log = useRestLog(campaignId);
  const groups = usePartyGroups(campaignId, true);
  const action = useRestAction(campaignId);
  const [approving, setApproving] = useState<Approval | null>(null);
  const [interrupting, setInterrupting] = useState<RestRequest | null>(null);
  useRestsLive(campaignId);

  const names = new Map(characters.map(c => [c.id, c.name]));
  const allGroups = groups.data ?? [];
  const open = (requests.data ?? []).filter(r => OPEN_STATUSES.includes(r.status));
  const error = action.isError && !(action.error instanceof RestWarning) ? friendlyMessage(action.error) : null;

  return (
    <section aria-labelledby="party-rests" className={`${party.section} ${party.wide}`}>
      <h2 id="party-rests" className={party.heading}>
        Rests
      </h2>
      {open.length === 0 ? (
        <p className={styles.muted}>No rest is waiting or under way.</p>
      ) : (
        <ul className={styles.queue} aria-label="Rest requests">
          {open.map(r => (
            <QueueItem
              key={r.id}
              campaignId={campaignId}
              request={r}
              who={nameOf(r, allGroups, names)}
              names={names}
              busy={action.isPending}
              onApprove={() => setApproving({ request: r })}
              onDecline={() => action.mutate({ action: 'decline', requestId: r.id })}
              onComplete={() => action.mutate({ action: 'complete', requestId: r.id })}
              onInterrupt={() => setInterrupting(r)}
            />
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      <StartRest
        groups={allGroups}
        characters={characters}
        onStart={(who, kind) => setApproving({ start: { who, kind } })}
      />

      <h3 className={styles.subLabel}>Rest log</h3>
      {log.data && log.data.length > 0 ? (
        <ul className={styles.log}>
          {log.data.map(e => (
            <li key={e.id}>
              <details>
                <summary>{describeLogEntry(e)}</summary>
                <ul className={styles.lines}>
                  {Object.entries(e.results).map(([id, res]) => (
                    <li key={id}>{`${res.name}: ${describeResult(res).join(' ')}`}</li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>No rests yet.</p>
      )}

      {approving && (
        <ApproveDialog
          approval={approving}
          title={
            'request' in approving
              ? `Approve the ${restName(approving.request.kind)}: ${nameOf(approving.request, allGroups, names)}`
              : `Start a ${restName(approving.start.kind)}`
          }
          campaignId={campaignId}
          onClose={() => setApproving(null)}
        />
      )}
      {interrupting && (
        <InterruptDialog campaignId={campaignId} request={interrupting} onClose={() => setInterrupting(null)} />
      )}
    </section>
  );
}

function QueueItem(props: {
  campaignId: string;
  request: RestRequest;
  who: string;
  names: Map<string, string>;
  busy: boolean;
  onApprove: () => void;
  onDecline: () => void;
  onComplete: () => void;
  onInterrupt: () => void;
}) {
  const { request: r, who, names, busy } = props;
  // the DM's screen ends a rest whose time has passed, too
  useEndWhenDue(props.campaignId, r, true);
  const chosen = Object.entries(r.hitDiceChoices).map(([id, n]) => `${names.get(id) ?? 'a character'} (${n})`);
  const waiting = r.members.filter(m => !(m in r.hitDiceChoices)).map(m => names.get(m) ?? 'a character');
  return (
    <li className={styles.item}>
      <span className={styles.who}>{`${RestName(r.kind)}: ${who}`}</span>
      <span className={styles.status}>{describeStatus(r)}</span>
      {r.note && <span className={styles.muted}>{`“${r.note}”`}</span>}
      {r.status === 'awaiting_choices' && (
        <span className={styles.muted}>
          {`Hit Point Dice chosen: ${chosen.length ? chosen.join(', ') : 'none yet'}${
            waiting.length ? `; waiting for ${waiting.join(', ')}` : ''
          }.`}
        </span>
      )}
      <div className={styles.actions}>
        {r.status === 'pending' ? (
          <>
            <Button disabled={busy} onClick={props.onApprove}>
              Approve
            </Button>
            <Button variant="ghost" disabled={busy} onClick={props.onDecline}>
              Decline
            </Button>
          </>
        ) : (
          <>
            <Button disabled={busy} onClick={props.onComplete}>
              End the rest now
            </Button>
            <Button variant="ghost" disabled={busy} onClick={props.onInterrupt}>
              Interrupt…
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function StartRest({
  groups,
  characters,
  onStart,
}: {
  groups: readonly PartyGroup[];
  characters: CharacterSummary[];
  onStart: (who: Who, kind: RestKind) => void;
}) {
  const id = useId();
  const grouped = new Set(groups.flatMap(g => g.characterIds));
  const loners = characters.filter(c => !grouped.has(c.id));
  const options = [
    ...groups.filter(g => g.characterIds.length > 0).map(g => ({ value: `g:${g.id}`, label: g.name })),
    ...loners.map(c => ({ value: `c:${c.id}`, label: `${c.name} (alone)` })),
  ];
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<RestKind>('short');
  const chosen = target || options[0]?.value || '';

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    const [k, value] = chosen.split(':');
    onStart(k === 'g' ? { groupId: value } : { characterId: value }, kind);
  }

  if (options.length === 0) return null;
  return (
    <form className={styles.actions} onSubmit={submit} aria-label="Start a rest now">
      <label htmlFor={`${id}-who`}>Start a rest for</label>
      <select id={`${id}-who`} value={chosen} onChange={e => setTarget(e.target.value)}>
        {options.map(o => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <label htmlFor={`${id}-kind`} className="visually-hidden">
        Kind of rest
      </label>
      <select id={`${id}-kind`} value={kind} onChange={e => setKind(e.target.value as RestKind)}>
        <option value="short">Short rest</option>
        <option value="long">Long rest</option>
      </select>
      <Button type="submit" variant="ghost">
        Start rest now
      </Button>
    </form>
  );
}

function ApproveDialog({
  approval,
  title,
  campaignId,
  onClose,
}: {
  approval: Approval;
  title: string;
  campaignId: string;
  onClose: () => void;
}) {
  const id = useId();
  const action = useRestAction(campaignId);
  const kind = 'request' in approval ? approval.request.kind : approval.start.kind;
  const [moveClock, setMoveClock] = useState(true);
  const [minutes, setMinutes] = useState(kind === 'short' ? '10' : '');
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const minutesValue = minutes.trim() === '' ? null : Number(minutes);
  const minutesOk =
    minutesValue === null || (Number.isInteger(minutesValue) && minutesValue >= 1 && minutesValue <= 240);

  function send(options: ApproveOptions) {
    action.mutate(
      'request' in approval
        ? { action: 'approve', requestId: approval.request.id, options }
        : { action: 'start', who: approval.start.who, kind, options },
      {
        onSuccess: onClose,
        onError: e => {
          if (e instanceof RestWarning) setWarnings(e.warnings);
        },
      },
    );
  }

  if (warnings) {
    return (
      <RestWarningDialog
        warnings={warnings}
        pending={action.isPending}
        onClose={() => setWarnings(null)}
        onMoveClockAnyway={() => send({ moveClock: true, acknowledgeWarnings: true, minutes: minutesValue })}
        onRestWithoutClock={() => send({ moveClock: false, minutes: minutesValue })}
      />
    );
  }
  return (
    <HandoutDialog title={title} kicker="Rest" onClose={onClose}>
      <form
        className={styles.field}
        onSubmit={e => {
          e.preventDefault();
          if (minutesOk) send({ moveClock, minutes: minutesValue });
        }}
      >
        <label className={styles.check}>
          <input type="checkbox" checked={moveClock} onChange={e => setMoveClock(e.target.checked)} data-autofocus />
          {`Move the game clock ${kind === 'short' ? '1 hour' : '8 hours'}`}
        </label>
        <label htmlFor={`${id}-minutes`}>
          {kind === 'short'
            ? 'Players have this many minutes to choose their Hit Point Dice'
            : 'End the rest by itself after this many minutes (leave empty to end it yourself)'}
        </label>
        <Input
          id={`${id}-minutes`}
          type="number"
          className={styles.number}
          min={1}
          max={240}
          value={minutes}
          onChange={e => setMinutes(e.target.value)}
        />
        {!minutesOk && <p className={styles.error}>From 1 to 240 minutes.</p>}
        {action.isError && !(action.error instanceof RestWarning) && (
          <p role="alert" className={styles.error}>
            {friendlyMessage(action.error)}
          </p>
        )}
        <div className={styles.actions}>
          <Button type="submit" disabled={!minutesOk || action.isPending}>
            {'request' in approval ? 'Approve' : 'Start the rest'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Back
          </Button>
        </div>
      </form>
    </HandoutDialog>
  );
}

function InterruptDialog({
  campaignId,
  request,
  onClose,
}: {
  campaignId: string;
  request: RestRequest;
  onClose: () => void;
}) {
  const id = useId();
  const action = useRestAction(campaignId);
  const full = request.kind === 'short' ? 1 : 8;
  const [hours, setHours] = useState(request.kind === 'short' ? '0.5' : '4');
  const [roll, setRoll] = useState(false);
  const [encounter, setEncounter] = useState<EncounterRoll | null | undefined>(undefined);
  const value = Number(hours);
  const ok = hours.trim() !== '' && Number.isFinite(value) && value >= 0 && value < full;

  return (
    <HandoutDialog title={`Interrupt the ${restName(request.kind)}`} kicker="Rest" onClose={onClose}>
      {encounter !== undefined ? (
        <>
          <p role="status" className={styles.status}>
            {encounter === null
              ? 'The rest is interrupted.'
              : encounter.results.length
                ? `The rest is interrupted. Encounter: ${encounter.results.map(x => `${x.name} ×${x.count}`).join(', ')}.`
                : 'The rest is interrupted. The encounter roll found nothing.'}
          </p>
          <Button onClick={onClose} data-autofocus>
            Done
          </Button>
        </>
      ) : (
        <form
          className={styles.field}
          onSubmit={e => {
            e.preventDefault();
            if (!ok) return;
            action.mutate(
              { action: 'interrupt', requestId: request.id, hours: value, rollEncounter: roll },
              { onSuccess: r => setEncounter('encounter' in r ? (r.encounter ?? null) : null) },
            );
          }}
        >
          <label htmlFor={`${id}-hours`}>{`Hours rested before the interruption (less than ${full})`}</label>
          <Input
            id={`${id}-hours`}
            type="number"
            className={styles.number}
            min={0}
            max={full}
            step={0.25}
            value={hours}
            onChange={e => setHours(e.target.value)}
            data-autofocus
          />
          <p className={styles.muted}>
            {request.kind === 'long'
              ? 'After at least an hour, an interrupted long rest still gives a short rest’s benefits (no Hit Point Dice are spent).'
              : 'An interrupted short rest gives no benefits.'}
            {request.moveClock ? ' The clock moves by the time rested.' : ''}
          </p>
          <label className={styles.check}>
            <input type="checkbox" checked={roll} onChange={e => setRoll(e.target.checked)} />
            Roll a random encounter for the group’s region
          </label>
          {action.isError && (
            <p role="alert" className={styles.error}>
              {friendlyMessage(action.error)}
            </p>
          )}
          <div className={styles.actions}>
            <Button type="submit" disabled={!ok || action.isPending}>
              Interrupt the rest
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Back
            </Button>
          </div>
        </form>
      )}
    </HandoutDialog>
  );
}
