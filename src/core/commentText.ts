/**
 * Texts of Study comments: when two texts count as the same, and how a text is split into plain text and web links.
 * Pure functions, so the rules are tested without the UI.
 */

/** Line breaks as "\n", and no spaces at the ends of the text or of its lines. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

/** True when two texts are the same once spaces at the ends and the kind of line break are ignored. */
export function sameText(a: string, b: string): boolean {
  return normalizeText(a) === normalizeText(b);
}

export type TextPart = { kind: 'text'; text: string } | { kind: 'link'; href: string; label: string };

/** An http or https address in running text: it ends at a space or a quote, and the punctuation after it is left out. */
const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function count(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

/** Drops sentence punctuation after an address, and a closing bracket that does not belong to it ("(see https://x.org)."). */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url.at(-1);
    if (!last) return url;
    if ('.,;:!?'.includes(last)) {
      url = url.slice(0, -1);
    } else if (last in CLOSERS && count(url, last) > count(url, CLOSERS[last]!)) {
      url = url.slice(0, -1);
    } else {
      return url;
    }
  }
}

/** The address as it is shown: without the scheme and without a closing slash. */
export function linkLabel(href: string): string {
  return href.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

/** The address when it is a valid http or https address; anything else (javascript:, data: and so on) is not a link. */
export function safeHref(raw: string): string | undefined {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? raw : undefined;
  } catch {
    return undefined;
  }
}

/** Splits a text into plain text and links, in the order they stand. Only http and https addresses become links. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    const raw = trimUrl(m[0]);
    const href = safeHref(raw);
    const start = m.index ?? 0;
    if (!href || linkLabel(href) === '' || start < at) continue;
    if (start > at) parts.push({ kind: 'text', text: text.slice(at, start) });
    parts.push({ kind: 'link', href, label: linkLabel(href) });
    at = start + raw.length;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}
