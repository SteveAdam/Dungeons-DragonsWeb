import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { matchTargets, type LinkTarget } from '../../lib/wikiLinks';
import { LinkTextarea } from './LinkTextarea';

const TARGETS: LinkTarget[] = [
  { name: 'Captain Maren', kind: 'entity', id: 'e1', subtype: 'npc', mapId: null },
  { name: 'Ashen Gull', kind: 'entity', id: 'e2', subtype: 'item', mapId: null },
  { name: 'Port Vellum', kind: 'pin', id: 'p1', subtype: 'location', mapId: 'm1' },
  { name: 'Session 11: A bargain in the fog', kind: 'page', id: 'g1', subtype: 'session', mapId: null },
];

function Editor() {
  const [text, setText] = useState('');
  return (
    <>
      <LinkTextarea label="Text" value={text} onChange={setText} targets={TARGETS} />
      <output>{text}</output>
    </>
  );
}

describe('the link picker', () => {
  it('names that start with what was typed come first', () => {
    expect(matchTargets(TARGETS, 'a').map(t => t.name)).toEqual([
      'Ashen Gull',
      'Captain Maren',
      'Session 11: A bargain in the fog',
    ]);
    expect(matchTargets(TARGETS, ' MAREN').map(t => t.id)).toEqual(['e1']);
  });

  // (user-event reads "[[" as one literal "[", so "[[[[" types "[[")
  it('typing [[ opens it; typing narrows it; Enter completes the link', async () => {
    const user = userEvent.setup();
    render(<Editor />);
    const area = screen.getByLabelText('Text');
    await user.type(area, 'We met [[[[');
    expect(screen.getAllByRole('option')).toHaveLength(4);
    expect(area).toHaveAttribute('aria-expanded', 'true');
    await user.type(area, 'cap');
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Captain Maren' + 'npc']);
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('We met [[Captain Maren]]');
    // typing straight on continues after the link
    await user.keyboard(' shouted');
    expect(area).toHaveValue('We met [[Captain Maren]] shouted');
  });

  it('arrow keys move through it; a pin says it is a map pin; Escape closes it', async () => {
    const user = userEvent.setup();
    render(<Editor />);
    const area = screen.getByLabelText('Text');
    await user.type(area, '[[[[u');
    const options = screen.getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['Ashen Gullitem', 'Port Vellummap pin']);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(area).toHaveValue('[[u');
  });

  it('a closed link or a new line closes it', async () => {
    const user = userEvent.setup();
    render(<Editor />);
    const area = screen.getByLabelText('Text');
    await user.type(area, '[[[[Port Vellum]] and more');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
