// P7-2: development and staging builds only (AppShell drops it from a production build): throws an error on purpose,
// to check that it reaches the error tracker with the build's release and no personal data (docs/monitoring.md).
import { useState } from 'react';

export const TEST_ERROR_MESSAGE = 'Test error from the DM Manager error check (P7-2)';

export default function TestErrorButton({
  raise = (e: Error) =>
    setTimeout(() => {
      throw e;
    }),
}: {
  raise?: (e: Error) => void;
}) {
  const [sent, setSent] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        // thrown outside React, as an uncaught error is: the tracker's own handler catches it
        raise(new Error(TEST_ERROR_MESSAGE));
        setSent(true);
      }}
    >
      {sent ? 'Test error thrown' : 'Throw a test error'}
    </button>
  );
}
