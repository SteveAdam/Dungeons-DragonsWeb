// P5-11: what the browser downloads before the app can start: the entry script in dist/index.html and every chunk it
// preloads, gzipped. check-bundle.mjs compares it with apps/web/bundle-budget.json.
import { gzipSync } from 'node:zlib';

/** The /assets/*.js files index.html loads at once: the entry module and its modulepreload links. */
export function initialScripts(html) {
  const found = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(\/assets\/[^"]+\.js)"[^>]*>/g)].map(
    m => m[1],
  );
  return [...new Set(found)];
}

export const gzipSize = text => gzipSync(text, { level: 9 }).length;

/** Text that only the 3D dice library contains: none of it may be in the initial scripts. */
export const DICE_MARKERS = ['Unable to load theme', 'dice-box-threejs'];

/**
 * The verdict: ok, or why not. The main bundle may grow by budget.allowedGrowthBytes over budget.mainGzipBytes, and no
 * initial script may contain the dice library.
 */
export function judge({ total, budget, diceIn }) {
  const limit = budget.mainGzipBytes + budget.allowedGrowthBytes;
  const problems = [];
  if (total > limit) {
    problems.push(
      `The main bundle is ${total} bytes gzipped, over the budget of ${budget.mainGzipBytes} + ${budget.allowedGrowthBytes} bytes.`,
    );
  }
  for (const file of diceIn)
    problems.push(`${file} contains the 3D dice library; it must be loaded only when turned on.`);
  return { ok: problems.length === 0, limit, problems };
}
