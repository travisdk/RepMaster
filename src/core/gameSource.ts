/** The collections fetched from a chess site carry the site and the user in their name: "Lichess: <name>". */
export const GAME_SOURCES = ['Lichess', 'Chess.com'] as const;
export type GameSource = (typeof GAME_SOURCES)[number];

export const collectionName = (source: GameSource, username: string) => `${source}: ${username}`;

/** Which site a collection was fetched from; nothing for a PGN file the user imported. */
export const gameSource = (collection: string): GameSource | undefined => GAME_SOURCES.find((s) => collection.startsWith(`${s}: `));

/** The side the user played in a game of a fetched collection. */
export function userColorIn(collection: string, white: string, black: string): 'white' | 'black' | undefined {
  const source = gameSource(collection);
  if (!source) return undefined;
  const user = collection.slice(source.length + 2).toLowerCase();
  return white.toLowerCase() === user ? 'white' : black.toLowerCase() === user ? 'black' : undefined;
}
