// P4-11: the phone shell of a player with a character: where its four tabs lead, and which one is open. Null when there
// is no shell: on a wider screen, for a DM, or before the player has a character.
import { useMatch } from 'react-router-dom';
import { useAuth } from '../auth/authContext';
import { useLastTabStore } from '../state/lastTab';
import { useCharacters } from './useCharacters';
import { usePartyGroups } from './useHere';
import { useMaps } from './useMaps';
import { useMedia } from './useMedia';
import { useMyRole } from './useMembers';

export const PHONE_TABS = ['here', 'sheet', 'pack', 'notes'] as const;
export type PhoneTab = (typeof PHONE_TABS)[number];
const isPhoneTab = (t: string | undefined): t is PhoneTab => PHONE_TABS.includes(t as PhoneTab);

export interface PlayerShell {
  characterId: string;
  links: Record<PhoneTab, string>;
  /** The tab on screen, or null on a screen that is none of them. */
  active: PhoneTab | null;
  /** The tab this person had open last in this campaign. */
  last: PhoneTab;
}

/** True while it is not yet known whether there is a shell (the role or the characters are still loading). */
export type ShellState = { shell: PlayerShell | null; pending: boolean };

export function usePlayerShell(campaignId: string | undefined): ShellState {
  const phone = useMedia('phone');
  const id = phone ? campaignId : undefined;
  const { session } = useAuth();
  const role = useMyRole(id);
  const plays = role.data === 'player' || role.data === 'spectator';
  const characters = useCharacters(id);
  const groups = usePartyGroups(id ?? '', !!id && plays);
  const maps = useMaps(plays ? id : undefined, false);
  const stored = useLastTabStore(s => (id ? s.tabs[id]?.phone : undefined));
  const onMap = useMatch('/campaigns/:campaignId/maps/:mapId');
  const onCharacter = useMatch('/campaigns/:campaignId/characters/:characterId/:tab?');
  const onNotes = useMatch('/campaigns/:campaignId/notes');

  if (!id) return { shell: null, pending: false };
  if (role.isPending || (plays && characters.isPending)) return { shell: null, pending: true };
  const mine = (characters.data ?? []).filter(c => c.ownerId === session?.user.id);
  const viewed = onCharacter?.params.characterId;
  const character = mine.find(c => c.id === viewed) ?? mine[0];
  if (!plays || !character) return { shell: null, pending: false };

  // the map the character's group is on, as long as the player may see it; otherwise the campaign's first map
  const list = maps.data ?? [];
  const groupMap = groups.data?.find(g => g.characterIds.includes(character.id))?.mapId;
  const map = list.find(m => m.id === groupMap) ?? list[0];
  const base = `/campaigns/${id}`;
  const sheet = `${base}/characters/${character.id}`;
  return {
    pending: maps.isPending || groups.isPending,
    shell: {
      characterId: character.id,
      links: {
        // with no map to show yet, what is here opens over the character sheet
        here: map ? `${base}/maps/${map.id}` : `${sheet}?here=1`,
        sheet,
        pack: `${sheet}/pack`,
        notes: `${base}/notes`,
      },
      active: onMap
        ? 'here'
        : viewed === character.id
          ? onCharacter?.params.tab === 'pack'
            ? 'pack'
            : 'sheet'
          : onNotes
            ? 'notes'
            : null,
      last: isPhoneTab(stored) ? stored : 'here',
    },
  };
}
