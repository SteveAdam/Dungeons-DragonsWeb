import { describe, expect, it } from 'vitest';
import { parseInline, parseMarkup, plainText, safeHref } from './markup';

describe('blocks', () => {
  it('headings, paragraphs, lists, quotes and rules', () => {
    const blocks = parseMarkup(
      [
        '# Session 12',
        '',
        'The fog lifted.',
        'Then fire.',
        '',
        '- one',
        '- two',
        '',
        '1. first',
        '> Mira: hi',
        '---',
      ].join('\n'),
    );
    expect(blocks.map(b => b.type)).toEqual(['heading', 'paragraph', 'list', 'list', 'quote', 'rule']);
    expect(blocks[1]).toEqual({
      type: 'paragraph',
      children: [{ type: 'text', text: 'The fog lifted.' }, { type: 'break' }, { type: 'text', text: 'Then fire.' }],
    });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: 'one' }], [{ text: 'two' }]] });
    expect(blocks[3]).toMatchObject({ ordered: true });
  });

  it('a quote holds blocks, but not another quote', () => {
    const [quote] = parseMarkup('> **Mira**: hi\n> > nested');
    expect(quote).toMatchObject({ type: 'quote' });
    expect(plainText('> > nested')).toBe('> nested');
  });
});

describe('inline', () => {
  it('bold, italic and both kinds of link', () => {
    expect(parseInline('**bold** and *it* and _it_ [[Mira|her]] [site](https://example.com)')).toEqual([
      { type: 'strong', children: [{ type: 'text', text: 'bold' }] },
      { type: 'text', text: ' and ' },
      { type: 'em', children: [{ type: 'text', text: 'it' }] },
      { type: 'text', text: ' and ' },
      { type: 'em', children: [{ type: 'text', text: 'it' }] },
      { type: 'text', text: ' ' },
      { type: 'wiki', name: 'Mira', label: 'her' },
      { type: 'text', text: ' ' },
      { type: 'link', href: 'https://example.com/', children: [{ type: 'text', text: 'site' }] },
    ]);
  });

  it('nested brackets: only the inner link is a link, the rest is text', () => {
    expect(parseInline('[[a [[Mira]] b]]')).toEqual([
      { type: 'text', text: '[[a ' },
      { type: 'wiki', name: 'Mira', label: null },
      { type: 'text', text: ' b]]' },
    ]);
  });

  it('a lone star or underscore is text', () => {
    expect(parseInline('2 * 3 = 6 and snake_case')).toEqual([{ type: 'text', text: '2 * 3 = 6 and snake_case' }]);
  });
});

describe('addresses', () => {
  it('only http and https are links', () => {
    expect(safeHref('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(safeHref('http://example.com')).toBe('http://example.com/');
    for (const bad of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox',
      '//example.com',
      '/campaigns/x',
      'https://',
      'java\tscript:alert(1)',
    ])
      expect(safeHref(bad), bad).toBeNull();
  });

  it('a link with a bad address stays as its text', () => {
    expect(parseInline('[click](javascript:alert(1))')).toEqual([
      { type: 'text', text: '[click](javascript:alert(1))' },
    ]);
  });
});

describe('plain text', () => {
  it('drops the marks and shows links by their text', () => {
    expect(plainText('# Hi\n**Mira** met [[Port Vellum|the port]].')).toBe('Hi Mira met the port.');
  });
});
