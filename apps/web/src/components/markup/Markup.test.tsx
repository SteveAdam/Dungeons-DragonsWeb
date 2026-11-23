import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { targetIndex, type LinkTarget } from '../../lib/wikiLinks';
import { Markup } from './Markup';

const TARGETS: LinkTarget[] = [
  { name: 'Captain Maren', kind: 'entity', id: 'e1', subtype: 'npc', mapId: null },
  { name: 'Port Vellum', kind: 'pin', id: 'p1', subtype: 'location', mapId: 'm1' },
  { name: 'Session 11', kind: 'page', id: 'g1', subtype: 'session', mapId: null },
];

function show(text: string, showBroken = false) {
  const { container } = render(
    <MemoryRouter>
      <Markup text={text} campaignId="c1" targets={targetIndex(TARGETS)} showBroken={showBroken} />
    </MemoryRouter>,
  );
  return container;
}

describe('the safe renderer: nothing typed becomes HTML (acceptance 3)', () => {
  it('a script tag is shown as text and never runs', () => {
    const container = show('Hello <script>window.__pwned = true</script>');
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('Hello <script>window.__pwned = true</script>')).toBeInTheDocument();
    expect((window as unknown as { __pwned?: boolean }).__pwned).toBeUndefined();
  });

  it('event attributes are text, not attributes', () => {
    const container = show('<img src=x onerror="alert(1)"> and <a href="#" onclick="alert(1)">x</a>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('[onerror], [onclick]')).toBeNull();
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.textContent).toContain('onerror="alert(1)"');
  });

  it('javascript: and data: links are not links', () => {
    const container = show('[one](javascript:alert(1)) [two](data:text/html,x) [three](JaVaScRiPt:alert(1))');
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.textContent).toContain('[one](javascript:alert(1))');
  });

  it('a wiki link cannot carry markup either', () => {
    const container = show('[[<b onmouseover=alert(1)>Mira</b>]] and [[Captain Maren|<i>her</i>]]');
    expect(container.querySelector('b, i')).toBeNull();
    expect(screen.getByRole('link', { name: '<i>her</i>' })).toHaveAttribute(
      'href',
      '/campaigns/c1/entities?entity=e1',
    );
  });

  it('nested brackets render the inner link only', () => {
    show('[[a [[Captain Maren]] b]]');
    expect(screen.getByRole('link', { name: 'Captain Maren' })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('outside links open safely in a new tab', () => {
    show('[the wiki](https://example.com/page)');
    const link = screen.getByRole('link', { name: 'the wiki' });
    expect(link).toHaveAttribute('href', 'https://example.com/page');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('no images, from anywhere', () => {
    const container = show('![a map](https://example.com/map.png)');
    expect(container.querySelector('img')).toBeNull();
  });
});

describe('markup', () => {
  it('headings, emphasis, lists, quotes and rules', () => {
    const container = show('# Act two\n**Bold** and *soft*\n\n- one\n- two\n\n> Maren: hold!\n\n---');
    expect(screen.getByRole('heading', { name: 'Act two' })).toBeInTheDocument();
    expect(container.querySelector('strong')?.textContent).toBe('Bold');
    expect(container.querySelector('em')?.textContent).toBe('soft');
    expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual(['one', 'two']);
    expect(container.querySelector('blockquote')?.textContent).toBe('Maren: hold!');
    expect(container.querySelector('hr')).not.toBeNull();
  });

  it('links go to the page, the entity, and the map with the pin focused', () => {
    show('[[Session 11]], [[captain maren]] at [[Port Vellum]]');
    expect(screen.getByRole('link', { name: 'Session 11' })).toHaveAttribute('href', '/campaigns/c1/notes?page=g1');
    expect(screen.getByRole('link', { name: 'captain maren' })).toHaveAttribute(
      'href',
      '/campaigns/c1/entities?entity=e1',
    );
    expect(screen.getByRole('link', { name: 'Port Vellum' })).toHaveAttribute('href', '/campaigns/c1/maps/m1?pin=p1');
  });

  it('a link that finds nothing is broken for the DM and plain text for a player', () => {
    const dm = show('Off to [[The Drowned Vault]].', true);
    expect(dm.querySelector('[title]')?.textContent).toBe('The Drowned Vault');
    document.body.innerHTML = '';
    const player = show('Off to [[The Drowned Vault]].');
    expect(player.textContent).toBe('Off to The Drowned Vault.');
    expect(player.querySelector('[title], a')).toBeNull();
  });
});
