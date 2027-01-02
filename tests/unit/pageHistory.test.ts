import { describe, expect, it } from 'vitest';
import { pageKey, resumeRoute, showPage } from '../../src/core/pageHistory';
import type { KeptPage } from '../../src/core/pageHistory';
import type { Route } from '../../src/ui/routes';

const visit = (...routes: Route[]) => routes.reduce<KeptPage<Route>[]>((pages, r) => showPage(pages, r), []);
const names = (pages: KeptPage<Route>[]) => pages.map((p) => p.route.name);

describe('the pages kept behind the one on screen', () => {
  it('keeps one page per address, in a fixed order', () => {
    const pages = visit({ name: 'home' }, { name: 'analysis' }, { name: 'settings' }, { name: 'home' });
    expect(names(pages)).toEqual(['home', 'analysis', 'settings']);
    expect(pageKey({ name: 'learn', id: 1, focusNode: undefined } as Route)).toBe(pageKey({ name: 'learn', id: 1 } as Route));
    expect(pageKey({ name: 'learn', id: 1 } as Route)).not.toBe(pageKey({ name: 'learn', id: 2 } as Route));
  });

  it('goes back to the last analysis or game from the menu, also one started from a position', () => {
    const from: Route = { name: 'analysis', fen: 'x' };
    const pages = visit({ name: 'home' }, { name: 'analysis' }, from, { name: 'settings' });
    expect(resumeRoute<Route>(pages, { name: 'analysis' })).toEqual(from);
    expect(resumeRoute<Route>(pages, { name: 'analysis', fen: 'y' })).toEqual({ name: 'analysis', fen: 'y' });
    expect(resumeRoute<Route>(pages, { name: 'play' })).toEqual({ name: 'play' });
  });

  it('Games goes back to the game that was open, and from that game to the list', () => {
    const game: Route = { name: 'game', id: 3 };
    const away = visit({ name: 'games' }, game, { name: 'analysis' });
    expect(resumeRoute<Route>(away, { name: 'games' })).toEqual(game);
    const onGame = visit({ name: 'games' }, game);
    expect(resumeRoute<Route>(onGame, { name: 'games' })).toEqual({ name: 'games' });
    // the list was looked at after the game: the list
    const left = visit({ name: 'games' }, game, { name: 'games' }, { name: 'home' });
    expect(resumeRoute<Route>(left, { name: 'games' })).toEqual({ name: 'games' });
    // a model game belongs to the line it was opened from
    const model = visit({ name: 'games' }, { name: 'masterGame', id: 'a', modelLine: true }, { name: 'home' });
    expect(resumeRoute<Route>(model, { name: 'games' })).toEqual({ name: 'games' });
  });

  it('the build guide is one page however it is opened: the one in progress', () => {
    const fromGroup: Route = { name: 'build', path: ['Italian Game'], color: 'white' };
    const pages = visit({ name: 'home' }, fromGroup, { name: 'settings' }, { name: 'build' });
    expect(names(pages)).toEqual(['home', 'build', 'settings']);
    expect(pageKey(fromGroup)).toBe(pageKey({ name: 'build' }));
    // kept without an opening: the guide asks for nothing when it is shown again
    expect(pages.find((p) => p.route.name === 'build')!.route).toEqual({ name: 'build' });
    expect(resumeRoute<Route>(pages, { name: 'build' })).toEqual({ name: 'build' });
  });

  it('drops a finished page once it is left, not while it is on screen', () => {
    let pages = visit({ name: 'home' }, { name: 'drill' });
    pages = pages.map((p) => (p.route.name === 'drill' ? { ...p, done: true } : p));
    expect(names(showPage<Route>(pages, { name: 'drill' }))).toContain('drill');
    expect(names(showPage<Route>(pages, { name: 'home' }))).toEqual(['home']);
  });

  it('drops the page not shown for the longest when there are too many', () => {
    let pages: KeptPage<Route>[] = [];
    for (const id of [1, 2, 3]) pages = showPage<Route>(pages, { name: 'game', id }, 3);
    pages = showPage<Route>(pages, { name: 'game', id: 1 }, 3);
    pages = showPage<Route>(pages, { name: 'game', id: 4 }, 3);
    expect(pages.map((p) => (p.route as { id: number }).id)).toEqual([1, 3, 4]);
  });
});
