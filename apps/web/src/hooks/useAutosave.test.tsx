import { act, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageConflict } from '../data/pages';
import { AUTOSAVE_WORDS, useAutosave } from './useAutosave';

// what the harness hands the test: its setter and the hook's result, refreshed after every render
const handle: { setText: (t: string) => void; api: ReturnType<typeof useAutosave<string>> | null } = {
  setText: () => {},
  api: null,
};

function Harness({ save }: { save: (v: string) => Promise<void> }) {
  const [text, set] = useState('Fog.');
  const autosave = useAutosave(text, save);
  useEffect(() => {
    handle.setText = set;
    handle.api = autosave;
  }, [autosave]);
  return <p>{AUTOSAVE_WORDS[autosave.status]}</p>;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const type = (t: string) => act(() => handle.setText(t));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('autosave', () => {
  it('saves 1.5 seconds after the last change, once', async () => {
    const save = vi.fn(async () => {});
    render(<Harness save={save} />);
    expect(screen.getByText('Saved')).toBeInTheDocument();
    type('Fog lifted');
    await wait(1000);
    type('Fog lifted.');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    await wait(1400);
    expect(save).not.toHaveBeenCalled();
    await wait(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith('Fog lifted.');
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('says when a save failed, and tries again on the next change', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    render(<Harness save={save} />);
    type('One');
    await wait(1600);
    expect(screen.getByText('Not saved')).toBeInTheDocument();
    type('Two');
    await wait(1600);
    expect(save).toHaveBeenLastCalledWith('Two');
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('a conflict stops saving until the writer chooses; overwriting saves at once', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new PageConflict({ body: 'Theirs.', updatedAt: 't2' }))
      .mockResolvedValue(undefined);
    render(<Harness save={save} />);
    type('Mine.');
    await wait(1600);
    expect(screen.getByText('Changed elsewhere')).toBeInTheDocument();
    expect(handle.api!.conflict).toEqual({ body: 'Theirs.', updatedAt: 't2' });
    type('Mine, more.');
    await wait(3000);
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => handle.api!.resolve('overwrite'));
    await wait(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('Mine, more.');
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('taking their version saves nothing', async () => {
    const save = vi.fn().mockRejectedValueOnce(new PageConflict({ body: 'Theirs.', updatedAt: 't2' }));
    render(<Harness save={save} />);
    type('Mine.');
    await wait(1600);
    act(() => handle.api!.resolve({ take: 'Theirs.' }));
    type('Theirs.');
    await wait(3000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('flush saves now and says whether it worked', async () => {
    const save = vi.fn(async () => {});
    render(<Harness save={save} />);
    type('Now.');
    let ok = false;
    await act(async () => {
      ok = await handle.api!.flush();
    });
    expect(ok).toBe(true);
    expect(save).toHaveBeenCalledWith('Now.');
  });
});
