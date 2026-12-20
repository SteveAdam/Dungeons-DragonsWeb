// P4-11: the header's "keep the screen on" switch, while a campaign is live. Not shown where the browser cannot do it.
import { Sun, SunDim } from 'lucide-react';
import shell from '../App.module.css';
import { useConnectionState } from '../hooks/useRealtime';
import { useWakeLock, wakeLockSupported } from '../hooks/useWakeLock';
import { useWakeLockSetting } from '../state/wakeLock';
import { ICON_PROPS, iconClasses } from './ui';

export function WakeLockToggle() {
  const live = useConnectionState() !== null;
  const { keepAwake, setKeepAwake } = useWakeLockSetting();
  const held = useWakeLock(live && keepAwake);
  if (!live || !wakeLockSupported()) return null;
  const Icon = keepAwake ? Sun : SunDim;
  return (
    <button
      type="button"
      className={`${shell.signOut} ${iconClasses.host}`}
      aria-pressed={keepAwake}
      title={
        !keepAwake
          ? 'The screen may go to sleep'
          : held
            ? 'The screen stays on while this campaign is open'
            : 'Your device is not letting the screen stay on just now'
      }
      onClick={() => setKeepAwake(!keepAwake)}
    >
      <Icon {...ICON_PROPS} className={iconClasses.icon} />
      Keep screen on
    </button>
  );
}
