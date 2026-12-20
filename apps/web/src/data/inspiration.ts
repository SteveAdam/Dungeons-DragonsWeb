// P4-11: Inspiration, which the DM gives and takes back (set_inspiration, 0037). It is one key of the sheet.
import { supabase } from '../lib/supabase';
import { toDataError } from './errors';

/** The ids of the campaign's characters that have Inspiration, as far as the viewer may read them. */
export async function listInspired(campaignId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('characters')
    .select('id')
    .eq('campaign_id', campaignId)
    .eq('sheet->inspiration', 'true');
  if (error) throw toDataError(error);
  return (data ?? []).map(r => r.id);
}

/** DM only. The player is told with a toast. */
export async function setInspiration(characterId: string, on: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_inspiration', { p_character: characterId, p_on: on });
  if (error) throw toDataError(error);
}
