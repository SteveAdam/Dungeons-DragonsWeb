import { describe, expect, it } from 'vitest';
import { completeLink, linkNames, nameKey, openLinkAt, targetIndex, targetPath, type LinkTarget } from './wikiLinks';

describe('linkNames (the same rule as the database’s link_names)', () => {
  it('finds each name once, ignoring case and surrounding spaces', () => {
    expect(linkNames('[[Mira]] met [[ mira ]] and [[MIRA]] at [[Port Vellum]].')).toEqual(['mira', 'port vellum']);
  });

  it('takes the name before | and ignores the shown text', () => {
    expect(linkNames('See [[Port Vellum|the port]] and [[Port Vellum]].')).toEqual(['port vellum']);
  });

  it('in nested brackets, only the innermost complete link counts', () => {
    expect(linkNames('[[a [[Mira]] b]]')).toEqual(['mira']);
    expect(linkNames('[[[Mira]]]')).toEqual(['mira']);
  });

  it('ignores empty, unclosed and multi-line links', () => {
    expect(linkNames('[[]] [[   ]] [[Mira [[Port]] [[two\nlines]]')).toEqual(['port']);
  });

  it('keeps inner spaces and trims only spaces at the ends', () => {
    expect(nameKey('  The  Old Lighthouse ')).toBe('the  old lighthouse');
  });

  it('ignores names over 200 characters', () => {
    expect(linkNames(`[[${'x'.repeat(201)}]]`)).toEqual([]);
  });
});

describe('targets', () => {
  const pin: LinkTarget = { name: 'The Old Lighthouse', kind: 'pin', id: 'p1', subtype: 'location', mapId: 'm1' };
  const npc: LinkTarget = { name: 'Captain Maren', kind: 'entity', id: 'e1', subtype: 'npc', mapId: null };
  const page: LinkTarget = { name: 'The harbour burns', kind: 'page', id: 'g1', subtype: 'session', mapId: null };

  it('are found by name key', () => {
    const index = targetIndex([pin, npc]);
    expect(index.get(nameKey(' captain MAREN'))).toBe(npc);
  });

  it('go to the notes, the codex or the map with the pin focused', () => {
    expect(targetPath('c1', page)).toBe('/campaigns/c1/notes?page=g1');
    expect(targetPath('c1', npc)).toBe('/campaigns/c1/entities?entity=e1');
    expect(targetPath('c1', pin)).toBe('/campaigns/c1/maps/m1?pin=p1');
  });
});

describe('the link being typed', () => {
  it('is what follows an unclosed [[ on the caret’s line', () => {
    const text = 'We met [[Capt';
    expect(openLinkAt(text, text.length)).toEqual({ start: 7, query: 'Capt' });
    expect(openLinkAt('Line one [[x]]\nnow [[', 21)).toEqual({ start: 19, query: '' });
  });

  it('is nothing once closed, on another line, or with a bracket typed', () => {
    expect(openLinkAt('[[Mira]] then', 13)).toBeNull();
    expect(openLinkAt('[[Mi\nra', 7)).toBeNull();
    expect(openLinkAt('[[Mi|x', 6)).toBeNull();
  });

  it('completes to [[Name]] without doubling brackets already typed', () => {
    expect(completeLink('Met [[Cap', 9, 4, 'Captain Maren')).toEqual({ text: 'Met [[Captain Maren]]', caret: 21 });
    expect(completeLink('Met [[Cap]] today', 9, 4, 'Captain Maren')).toEqual({
      text: 'Met [[Captain Maren]] today',
      caret: 21,
    });
  });
});
