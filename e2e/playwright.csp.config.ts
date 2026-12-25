// P7-1: the Content Security Policy test. Unlike the other specs it runs against the production build, served the way
// Cloudflare Pages serves it (scripts/serve-dist.mjs applies dist/_headers), with the policy enforced, so anything the
// policy would block in production is blocked here too. The build points at the local stack, never a hosted project.
//   cd e2e && pnpm exec playwright test -c playwright.csp.config.ts
import { defineConfig } from '@playwright/test';
import { localStack } from './stack';

const stack = localStack();
const PORT = 5175;

export default defineConfig({
  testDir: './csp',
  globalSetup: './global-setup.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 8 * 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
  },
  webServer: {
    command: `pnpm -C ../apps/web exec vite build --outDir ../../e2e/csp-dist --emptyOutDir && node ../scripts/serve-dist.mjs csp-dist --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: {
      VITE_APP_ENV: 'local',
      CSP_MODE: 'enforce',
      VITE_RELEASE: 'csp-test',
      VITE_SUPABASE_URL: stack.url,
      VITE_SUPABASE_PUBLISHABLE_KEY: stack.anonKey,
    },
  },
});
