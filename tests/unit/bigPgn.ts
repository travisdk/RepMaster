/** A file with n games; every game is the same short opening, so their positions overlap. */
export const bigFile = (n: number) =>
  Array.from({ length: n }, (_, i) => `[Event "E${i}"]\n[White "Player ${i}"]\n[Black "Other"]\n[Date "${2000 + (i % 20)}.01.01"]\n[Result "1-0"]\n[Opening "Test ${i % 3}"]\n\n1. e4 e5 2. Nf3 Nc6 1-0\n`).join('\n');
