/** How the app looks: light or dark, the accent colour and the colours of the board (see the variables in styles.css). */
export const THEMES = ['light', 'dark', 'system'] as const;
export const ACCENTS = ['green', 'blue', 'brown', 'purple'] as const;
export const BOARD_COLORS = ['standard', 'green', 'brown', 'blue'] as const;

export type Theme = (typeof THEMES)[number];
export type Accent = (typeof ACCENTS)[number];
export type BoardColors = (typeof BOARD_COLORS)[number];

export interface Appearance {
  theme: Theme;
  accent: Accent;
  boardColors: BoardColors;
}

/** Where the choice is kept a second time, so that public/theme-init.js can apply it before anything is drawn. */
export const APPEARANCE_KEY = 'repmaster.appearance';

/** Only the choice "system" follows the system. */
export const resolveTheme = (theme: Theme, systemDark: boolean): 'light' | 'dark' => (theme === 'system' ? (systemDark ? 'dark' : 'light') : theme);
