import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { resolveMedia } from './src/styles/breakpoints.ts';

// P4-11: `@media (--phone)` in a CSS file becomes the real query from src/styles/breakpoints.ts
const namedBreakpoints = {
  postcssPlugin: 'named-breakpoints',
  AtRule: {
    media(rule: { params: string }) {
      if (rule.params.includes('(--')) rule.params = resolveMedia(rule.params);
    },
  },
};

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [namedBreakpoints] } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    // the page tests type into many fields; on a busy machine (Docker running) some need well over the default 5 s
    testTimeout: 30_000,
    // each file still gets its own context, but jsdom is far cheaper to set up than with the default forks/threads:
    // the whole suite went from 464 s to 190 s on the 8 GB dev machine (2 workers)
    pool: 'vmThreads',
  },
});
