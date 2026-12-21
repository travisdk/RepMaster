import { describe, expect, it } from 'vitest';
import { findKin, kinshipOf, uniqueOpeningName, treePositionKeys } from '../../src/core/sameOpening';
import type { OpeningFacts } from '../../src/core/sameOpening';
import { positionKey } from '../../src/core/repertoireChoice';
import { factsOf } from '../../src/data/existingOpenings';
import { realCatalog } from './helpers';
import { fenAfter } from './mockExplorer';

const cat = realCatalog();
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Position keys of every position on the way through the moves (the start included). */
function linePositions(moves: string): Set<string> {
  const list = moves.split(' ').filter(Boolean);
  const keys = new Set([positionKey(START)]);
  for (let i = 1; i <= list.length; i++) keys.add(positionKey(fenAfter(list.slice(0, i).join(' '))));
  return keys;
}

/** An opening the user has: a catalog opening (or none), and a tree with the given moves (only the start if omitted). */
function owned(color: 'white' | 'black', catalogId: string | null, treeMoves: string | null = null): OpeningFacts {
  return factsOf(cat, color, catalogId, START, treeMoves ? linePositions(treeMoves) : new Set([positionKey(START)]));
}

/** A new opening: a catalog opening (or none), and the tree the import or the build brings. */
function incoming(color: 'white' | 'black', catalogId: string | null, treeMoves: string): OpeningFacts {
  return factsOf(cat, color, catalogId, START, linePositions(treeMoves));
}

const LONDON = 'D00-xg3rfv'; // Queen's Pawn Game: Accelerated London System
const COLLE = 'D04-1g7tzrn'; // Queen's Pawn Game: Colle System
const ITALIAN = 'C50-qxgkxt'; // Italian Game
const CLASSICAL = 'C53-uafukv'; // Italian Game: Classical Variation, defined after 4.c3

const ITALIAN_BC5 = 'e4 e5 Nf3 Nc6 Bc4 Bc5';
const ITALIAN_C3 = 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3';
const LONDON_TREE = 'd4 d5 Bf4 Nf6 e3 g6 Nf3 Bg7';
const COLLE_TREE = 'd4 d5 Nf3 Nf6 e3 g6 Bd3 Bg7';

describe('the same opening (level "samme")', () => {
  it('a built Italian Game with 4.c3 in its tree, and an import of Classical Variation: the same', () => {
    expect(kinshipOf(incoming('white', CLASSICAL, ITALIAN_C3), owned('white', ITALIAN, ITALIAN_C3))).toBe('same');
  });

  it('the other way round: an import of Italian Game with 4.c3 in its tree, and a Classical Variation the user has: the same', () => {
    expect(kinshipOf(incoming('white', ITALIAN, ITALIAN_C3), owned('white', CLASSICAL, null))).toBe('same');
  });

  it('a built Italian Game and a Classical Variation the user has, when the Classical position is in neither tree: related', () => {
    expect(kinshipOf(incoming('white', ITALIAN, ITALIAN_BC5), owned('white', CLASSICAL, null))).toBe('related');
  });

  it('London System and London System: the same (same catalog opening)', () => {
    expect(kinshipOf(incoming('white', LONDON, LONDON_TREE), owned('white', LONDON, LONDON_TREE))).toBe('same');
  });

  it('two lines of the same variant path are the same, also with another catalog id', () => {
    const other = { ...incoming('white', LONDON, LONDON_TREE), catalogOpeningId: 'D00-other' };
    expect(kinshipOf(other, owned('white', LONDON, LONDON_TREE))).toBe('same');
  });

  it('a new tree that starts in a position the existing tree has is the same', () => {
    const existing = owned('white', LONDON, LONDON_TREE);
    const next = { ...factsOf(cat, 'white', null, fenAfter('d4 d5 Bf4'), new Set()), startFen: fenAfter('d4 d5 Bf4') };
    expect(kinshipOf(next, existing)).toBe('same');
  });

  it('the standard start does not count: every tree has it', () => {
    expect(kinshipOf(incoming('white', null, 'e4 c5'), owned('white', null, 'e4 e5'))).toBeUndefined();
  });

  it('another colour is never the same, nor related', () => {
    expect(kinshipOf(incoming('black', LONDON, LONDON_TREE), owned('white', LONDON, LONDON_TREE))).toBeUndefined();
  });
});

describe('related openings (level "beslægtet"): only the same family', () => {
  it('London System and a Colle System line: related, not the same', () => {
    expect(kinshipOf(incoming('white', COLLE, COLLE_TREE), owned('white', LONDON, LONDON_TREE))).toBe('related');
  });

  it('a built Italian Game with 3...Bc5 but without 4.c3, and Classical Variation the user has: related', () => {
    expect(kinshipOf(incoming('white', CLASSICAL, ITALIAN_C3), owned('white', ITALIAN, ITALIAN_BC5))).toBe('related');
  });

  it('a Sicilian is in another family: not related', () => {
    expect(kinshipOf(incoming('white', 'B20-1', 'e4 c5'), owned('white', LONDON, LONDON_TREE))).toBeUndefined();
  });
});

describe('the best match among the openings the user has', () => {
  it('a same opening is preferred to a related one, whatever the order', () => {
    const london = owned('white', LONDON, LONDON_TREE);
    const colle = owned('white', COLLE, COLLE_TREE);
    const next = incoming('white', LONDON, LONDON_TREE);
    expect(findKin(next, [colle, london])).toMatchObject({ opening: london, kinship: 'same' });
    expect(findKin(next, [london, colle])).toMatchObject({ opening: london, kinship: 'same' });
  });

  it('only a related one: related', () => {
    const colle = owned('white', COLLE, COLLE_TREE);
    expect(findKin(incoming('white', LONDON, LONDON_TREE), [colle])).toMatchObject({ opening: colle, kinship: 'related' });
  });
});

describe('the positions of a tree', () => {
  it('keeps the position before and after every move, without the move counters', () => {
    const keys = treePositionKeys([{ fen: fenAfter('e4'), fenBefore: START }]);
    expect(keys).toEqual(new Set([positionKey(START), positionKey(fenAfter('e4'))]));
  });
});

describe('the name of a new opening', () => {
  it('is the name itself when no opening of that colour has it', () => {
    expect(uniqueOpeningName('London System', [])).toBe('London System');
    expect(uniqueOpeningName('London System', ['Caro-Kann Defense'])).toBe('London System');
  });

  it('gets a number when the name is taken, and never repeats one', () => {
    expect(uniqueOpeningName('London System', ['London System'])).toBe('London System (2)');
    expect(uniqueOpeningName('London System', ['London System', 'London System (2)'])).toBe('London System (3)');
    expect(uniqueOpeningName('London System', ['London System (2)'])).toBe('London System');
  });
});
