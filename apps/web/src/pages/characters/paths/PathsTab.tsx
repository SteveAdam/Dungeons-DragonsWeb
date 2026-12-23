// P6-6: the character's Paths tab. A list of paths, and the selected one in detail (the chain graph, requirements,
// steps, odds). The player sees their paths through get_my_paths (revealed steps only), asks for new ones and reads
// their path news; the DM sees every step, the requests for this character, and the tools to write and run paths.
import { useEffect, useId, useState } from 'react';
import { useAuth } from '../../../auth/authContext';
import { ErrorNotice } from '../../../components/ErrorNotice';
import { Button } from '../../../components/ui';
import type { PlayerPath } from '../../../data/paths';
import { useCharacter } from '../../../hooks/useCharacters';
import { useMyRole } from '../../../hooks/useMembers';
import {
  useMyPaths,
  usePathAction,
  usePathNotices,
  usePathRequests,
  usePathsDm,
  usePathsLive,
} from '../../../hooks/usePaths';
import { PathDetail } from './PathDetail';
import { goalText, PATH_STATUS_NAMES } from './pathText';
import { RequestPathForm } from './RequestPathForm';
import { PathEditor } from './dm/PathEditor';
import { PathRequestQueue } from './dm/PathRequestQueue';
import { PathWizard } from './dm/PathWizard';
import restStyles from '../rest/rest.module.css';
import styles from './paths.module.css';

export function PathsTab({ campaignId, characterId }: { campaignId: string; characterId: string }) {
  const id = useId();
  const role = useMyRole(campaignId);
  const isDm = role.data === 'dm';
  const character = useCharacter(characterId);
  const name = character.data?.name ?? 'This character';
  const { session } = useAuth();
  // the character's own player (a spectator, or another player, sees no paths)
  const mine = role.data === 'player' && !!character.data && character.data.ownerId === session?.user.id;
  const playerView = useMyPaths(characterId, mine);
  const dmView = usePathsDm(campaignId, characterId, isDm);
  const requests = usePathRequests(campaignId, mine);
  const notices = usePathNotices(characterId, mine);
  const action = usePathAction(campaignId);
  // the DM listens here; a player's notices arrive through the app-wide listener, which refreshes these lists too
  usePathsLive(campaignId, isDm);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const view = isDm ? dmView : playerView;
  const paths: PlayerPath[] = view.data ?? [];
  const current = paths.find(p => p.id === selected) ?? paths[0] ?? null;
  const unseen = (notices.data ?? []).filter(n => !n.seen).length;
  const seen = action.mutate;
  useEffect(() => {
    if (mine && unseen > 0) seen({ action: 'seen', characterId });
  }, [mine, unseen, seen, characterId]);

  if (role.data && !isDm && character.data && !mine) {
    return (
      <p className={restStyles.muted}>
        Only {name}’s player and the DM see {name}’s paths.
      </p>
    );
  }
  if (view.isError) return <ErrorNotice error={view.error} onRetry={() => view.refetch()} />;
  if (!role.data || view.isPending) {
    return (
      <p role="status" className={restStyles.status}>
        Tracing the paths…
      </p>
    );
  }

  return (
    <div className={styles.detail}>
      {isDm && (
        <>
          <PathRequestQueue
            campaignId={campaignId}
            characters={[{ id: characterId, name }]}
            characterId={characterId}
            live={false}
          />
          <div className={restStyles.actions}>
            <Button variant="ghost" onClick={() => setCreating(true)}>
              New path for {name}…
            </Button>
          </div>
        </>
      )}

      <div className={styles.layout}>
        <nav aria-labelledby={`${id}-list`}>
          <h3 id={`${id}-list`} className={restStyles.label}>
            Paths
          </h3>
          {paths.length === 0 ? (
            <p className={restStyles.muted}>
              {isDm ? `${name} has no paths yet.` : 'No paths yet. Ask the DM for one below.'}
            </p>
          ) : (
            <ul className={styles.pathList}>
              {paths.map(p => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={styles.pathButton}
                    aria-current={p.id === current?.id}
                    onClick={() => setSelected(p.id)}
                  >
                    <span className={styles.pathName}>{p.name}</span>
                    <span className={styles.meta}>
                      {goalText(p.goal)}: {PATH_STATUS_NAMES[p.status]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {current && (
          <div className={styles.detail}>
            <PathDetail campaignId={campaignId} characterId={characterId} path={current} isDm={isDm} canAsk={mine} />
            {isDm && dmView.data && (
              <PathEditor
                campaignId={campaignId}
                characterName={name}
                path={dmView.data.find(p => p.id === current.id)!}
              />
            )}
          </div>
        )}
      </div>

      {mine && (notices.data ?? []).length > 0 && (
        <section className={restStyles.box} aria-labelledby={`${id}-news`}>
          <h3 id={`${id}-news`} className={restStyles.label}>
            Path news
          </h3>
          <ul className={styles.lines}>
            {(notices.data ?? []).map(n => (
              <li key={n.id} className={styles.line}>
                {n.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {mine && <RequestPathForm campaignId={campaignId} characterId={characterId} requests={requests.data ?? []} />}

      {creating && (
        <PathWizard
          campaignId={campaignId}
          characterId={characterId}
          characterName={name}
          source={{ goal: { kind: 'spell', ref: '' } }}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}
