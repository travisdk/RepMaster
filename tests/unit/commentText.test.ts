import { describe, expect, it } from 'vitest';
import { linkLabel, normalizeText, safeHref, sameText, splitLinks } from '../../src/core/commentText';

describe('when a Why text and a comment are the same text', () => {
  it('counts identical texts as the same', () => {
    expect(sameText('Black wants to challenge the centre.', 'Black wants to challenge the centre.')).toBe(true);
  });
  it('ignores spaces at the ends and the kind of line break', () => {
    expect(sameText('  First line.\r\nSecond line.  ', 'First line.\nSecond line.')).toBe(true);
    expect(sameText('First line.\rSecond line.', 'First line.\nSecond line.')).toBe(true);
    expect(sameText('\n\nA note.\n', 'A note.')).toBe(true);
  });
  it('counts different texts as different', () => {
    expect(sameText('Black wants to challenge the centre.', 'Black wants to challenge the flank.')).toBe(false);
    expect(sameText('A note.', 'A note. More.')).toBe(false);
    expect(sameText('Two\nlines', 'Two lines')).toBe(false); // a line break is kept, only its kind is ignored
  });
  it('normalises line breaks and the ends of lines', () => {
    expect(normalizeText(' a \r\n b \r c ')).toBe('a\nb\nc');
  });
});

describe('links in comments', () => {
  it('leaves a text without links as it is', () => {
    expect(splitLinks('Just a comment.')).toEqual([{ kind: 'text', text: 'Just a comment.' }]);
    expect(splitLinks('')).toEqual([]);
  });

  it('turns a link into a part with a short label', () => {
    expect(splitLinks('See https://www.example.org/a/long/path/ for more.')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'link', href: 'https://www.example.org/a/long/path/', label: 'www.example.org/a/long/path' },
      { kind: 'text', text: ' for more.' },
    ]);
  });

  it('finds several links in one text, in order', () => {
    const parts = splitLinks('Compare http://a.example/x and https://b.example/y, then go on.');
    expect(parts).toEqual([
      { kind: 'text', text: 'Compare ' },
      { kind: 'link', href: 'http://a.example/x', label: 'a.example/x' },
      { kind: 'text', text: ' and ' },
      { kind: 'link', href: 'https://b.example/y', label: 'b.example/y' },
      { kind: 'text', text: ', then go on.' },
    ]);
  });

  it('leaves out the full stop after a link at the end of a sentence', () => {
    expect(splitLinks('Read https://example.org/game.')).toEqual([
      { kind: 'text', text: 'Read ' },
      { kind: 'link', href: 'https://example.org/game', label: 'example.org/game' },
      { kind: 'text', text: '.' },
    ]);
  });

  it('leaves out a closing bracket that does not belong to the address', () => {
    expect(splitLinks('(see https://example.org/x)')).toEqual([
      { kind: 'text', text: '(see ' },
      { kind: 'link', href: 'https://example.org/x', label: 'example.org/x' },
      { kind: 'text', text: ')' },
    ]);
  });

  it('keeps a bracket that belongs to the address', () => {
    expect(splitLinks('https://en.wikipedia.org/wiki/Foo_(bar)')).toEqual([
      { kind: 'link', href: 'https://en.wikipedia.org/wiki/Foo_(bar)', label: 'en.wikipedia.org/wiki/Foo_(bar)' },
    ]);
  });

  it('does not make links of javascript:, data: or other schemes', () => {
    for (const text of ['javascript:alert(1)', 'data:text/html,hello', 'ftp://example.org/file', 'mailto:someone@example.org']) {
      expect(splitLinks(text)).toEqual([{ kind: 'text', text }]);
    }
    expect(splitLinks('Click javascript:alert(1) now')).toEqual([{ kind: 'text', text: 'Click javascript:alert(1) now' }]);
  });

  it('does not treat a bare scheme as a link', () => {
    expect(splitLinks('https:// is a prefix')).toEqual([{ kind: 'text', text: 'https:// is a prefix' }]);
  });

  it('accepts only http and https addresses', () => {
    expect(safeHref('https://example.org')).toBe('https://example.org');
    expect(safeHref('http://example.org')).toBe('http://example.org');
    expect(safeHref('javascript:alert(1)')).toBeUndefined();
    expect(safeHref('not a url')).toBeUndefined();
  });

  it('shows the address without the scheme and the closing slash', () => {
    expect(linkLabel('https://example.org/')).toBe('example.org');
    expect(linkLabel('http://example.org/a/b')).toBe('example.org/a/b');
  });
});
