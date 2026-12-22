// P5-11: fails when the app's main bundle grows past its budget (apps/web/bundle-budget.json), or when the 3D dice
// library ends up in it. Run after `pnpm build`. `--update` records the current size as the new budget: do that only
// when a change is meant to make the main bundle bigger, and say why in the commit.
import { readFileSync, writeFileSync } from 'node:fs';
import { DICE_MARKERS, gzipSize, initialScripts, judge } from './bundle-size.mjs';

const dist = new URL('../apps/web/dist/', import.meta.url);
const budgetFile = new URL('../apps/web/bundle-budget.json', import.meta.url);

const files = initialScripts(readFileSync(new URL('index.html', dist), 'utf8'));
if (files.length === 0) {
  console.error('check:bundle: no scripts found in apps/web/dist/index.html. Run `pnpm build` first.');
  process.exit(1);
}
let total = 0;
const diceIn = [];
for (const file of files) {
  const text = readFileSync(new URL(`.${file}`, dist), 'utf8');
  total += gzipSize(text);
  if (DICE_MARKERS.some(m => text.includes(m))) diceIn.push(file);
}

if (process.argv.includes('--update')) {
  const budget = { mainGzipBytes: total, allowedGrowthBytes: 4096 };
  writeFileSync(budgetFile, `${JSON.stringify(budget, null, 2)}\n`);
  console.log(`check:bundle: budget set to ${total} bytes gzipped (+${budget.allowedGrowthBytes} allowed).`);
  process.exit(0);
}

const verdict = judge({ total, budget: JSON.parse(readFileSync(budgetFile, 'utf8')), diceIn });
if (!verdict.ok) {
  for (const p of verdict.problems) console.error(`check:bundle: ${p}`);
  process.exit(1);
}
console.log(`check:bundle: the main bundle is ${total} bytes gzipped (limit ${verdict.limit}), ${files.length} files.`);
