import { render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutosave } from './useAutosave';

function Editor() {
  const [text, setText] = useState('');
  useAutosave(text, async () => {});
  return <textarea aria-label="Text" value={text} onChange={e => setText(e.target.value)} />;
}

const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;

afterEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('autosave under fast typing', () => {
  it('a burst of keystrokes, each handled on its own (as a fast browser does), loses none', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { getByLabelText } = render(<Editor />);
    // outside act: each input event is its own discrete update, as in a real browser
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
    const area = getByLabelText('Text') as HTMLTextAreaElement;
    const words =
      ' shouted from [[Port Vellum]] by [[The Old Lighthouse]]; nobody read [[Cult plans]]. <script>x</script>';
    let typed = '';
    for (const ch of words) {
      typed += ch;
      setValue.call(area, typed);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(area.value).toBe(words);
    expect(errors.mock.calls.map(c => String(c[0])).filter(m => m.includes('Maximum update depth'))).toEqual([]);
    errors.mockRestore();
  });
});
