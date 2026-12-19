/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: '127.0.0.1' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  // REPMASTER_QUIET=1 starts a dev server on which the app makes no sound (tests and scripts/real-app; see CLAUDE.md)
  define: { __REPMASTER_QUIET__: JSON.stringify(process.env.REPMASTER_QUIET === '1') },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
