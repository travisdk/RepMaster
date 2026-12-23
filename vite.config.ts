import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Unit tests that take more than about a second are named *.slow.test.ts. A plain `vitest run` leaves them out;
// `pnpm test:slow` (vitest run --mode slow) runs them and nothing else.
const SLOW = 'tests/unit/**/*.slow.test.ts';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  // REPMASTER_QUIET=1 starts a dev server on which the app makes no sound (tests and scripts/real-app; see CLAUDE.md)
  define: { __REPMASTER_QUIET__: JSON.stringify(process.env.REPMASTER_QUIET === '1') },
  test: {
    include: [mode === 'slow' ? SLOW : 'tests/unit/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...(mode === 'slow' ? [] : [SLOW])],
    environment: 'node',
    // Test files share their worker: about twice as fast. A test that changes something global must put it back.
    isolate: false,
  },
}));
