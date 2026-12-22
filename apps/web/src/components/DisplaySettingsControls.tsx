import { useDisplaySettings } from '../state/displaySettings';
import { Toggle } from './ui';

/** The display settings as switches. Used in the header menu and on /theme. */
export function DisplaySettingsControls() {
  const { reduceTexture, plainFont, dice3d, setReduceTexture, setPlainFont, setDice3d } = useDisplaySettings();
  return (
    <>
      <Toggle checked={reduceTexture} onChange={setReduceTexture} label="Reduce texture" />
      <Toggle checked={plainFont} onChange={setPlainFont} label="Plain font" />
      <Toggle checked={dice3d} onChange={setDice3d} label="3D dice" />
    </>
  );
}
