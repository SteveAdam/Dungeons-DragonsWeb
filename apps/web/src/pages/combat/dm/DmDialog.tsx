// P5-7: the DM's dialogs are the handout dialog's parchment card, drawn on the page itself (a portal) so the side
// panel they open from cannot trap them under the board or the log.
import type { ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { HandoutDialog } from '../../../components/handouts/HandoutDialog';

export function DmDialog(props: ComponentProps<typeof HandoutDialog>) {
  return createPortal(<HandoutDialog {...props} />, document.body);
}
