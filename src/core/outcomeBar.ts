/** The least width, in pixels, of a segment of an outcome bar that still has room for its percentage. */
export const MIN_SEGMENT_PX = 36;

/** Whether a segment that is `share` percent of a bar `barPx` wide shows its number; otherwise it is only in the tooltip. */
export const showsShare = (share: number, barPx: number): boolean => share > 0 && (barPx * share) / 100 >= MIN_SEGMENT_PX;

/** A number of games in a few characters: 940, 12.4k, 3M. */
export function compactCount(n: number, lang: string): string {
  const short = (value: number, unit: string) => `${value.toLocaleString(lang, { maximumFractionDigits: 1 })}${unit}`;
  if (n < 1000) return String(n);
  // 999 950 would be written as "1000k"
  return n < 999_950 ? short(n / 1000, 'k') : short(n / 1_000_000, 'M');
}
