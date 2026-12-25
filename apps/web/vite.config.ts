import react from '@vitejs/plugin-react';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { headersFile, readBuildConfig } from './build/deployConfig.ts';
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

/**
 * P7-1: a build checks its settings before bundling (it fails with the names of anything missing) and writes the
 * security headers for Cloudflare Pages to dist/_headers. `vite dev` and the tests are not checked.
 */
function deployConfig(): Plugin {
  let headers = '';
  return {
    name: 'dnd-deploy-config',
    apply: 'build',
    configResolved(config) {
      const env = { ...loadEnv(config.mode, config.envDir || process.cwd(), ''), ...process.env };
      headers = headersFile(readBuildConfig(env));
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: headers });
    },
  };
}

export default defineConfig({
  plugins: [react(), deployConfig()],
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
