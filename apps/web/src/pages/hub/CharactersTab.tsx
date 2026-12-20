import { ScrollText, UserPlus } from 'lucide-react';
import { ErrorNotice } from '../../components/ErrorNotice';
import { IconLink, Tag } from '../../components/ui';
import { useCharacters } from '../../hooks/useCharacters';
import { useMyRole } from '../../hooks/useMembers';
import styles from './hub.module.css';

/** The characters the viewer may see: their own, or every one for the DM. Each opens its sheet. */
export function CharactersTab({ campaignId }: { campaignId: string }) {
  const characters = useCharacters(campaignId);
  const role = useMyRole(campaignId);
  if (characters.isPending)
    return (
      <p role="status" className={styles.status}>
        Gathering the party…
      </p>
    );
  if (characters.isError) return <ErrorNotice error={characters.error} onRetry={() => characters.refetch()} />;
  // P2-9: every member makes their own characters with the creation wizard, except spectators (P4-10)
  const create = role.data !== 'spectator' && (
    <IconLink to={`/campaigns/${campaignId}/characters/new`} icon={UserPlus}>
      Create a character
    </IconLink>
  );
  if (characters.data.length === 0)
    return (
      <>
        <p className={styles.status}>No characters yet.</p>
        {create}
      </>
    );
  return (
    <>
      {create}
      <ul className={styles.list}>
        {characters.data.map(c => (
          <li key={c.id} className={styles.row}>
            <IconLink to={`/campaigns/${campaignId}/characters/${c.id}`} icon={ScrollText}>
              {c.name}
            </IconLink>
            {c.ownerId === null && <Tag>No player</Tag>}
          </li>
        ))}
      </ul>
    </>
  );
}
