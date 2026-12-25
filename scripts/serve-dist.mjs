// P7-1: serves a built app the way Cloudflare Pages does, so the security headers can be tested before a deploy.
//
//   node scripts/serve-dist.mjs <dist folder> [--port 5175]
//
// What it copies from Pages: every rule in <dist>/_headers whose path matches is applied (later rules add to earlier
// ones; a path's "*" matches anything, including slashes), a path with no file of its own gets index.html with
// status 200 (Pages does this when the build has no top-level 404.html), and _headers itself is never served.
// It is for local tests only: no caching, no compression, one process.
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The rules in a _headers file: [{ path, headers: [[name, value]] }]. Comments and blank lines are skipped. */
export function parseHeaders(text) {
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      rules.push({ path: raw.trim(), headers: [] });
      continue;
    }
    const rule = rules.at(-1);
    const i = raw.indexOf(':');
    if (!rule || i < 0) throw new Error(`_headers: a header with no path above it, or no colon: ${raw.trim()}`);
    rule.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
  }
  return rules;
}

const matches = (pattern, path) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map(p => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  ).test(path);

/** The headers for one path: every matching rule, in file order. */
export function headersFor(rules, path) {
  return rules.filter(r => matches(r.path, path)).flatMap(r => r.headers);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** The file a request path is served from, never outside the folder; index.html when there is none. */
export function fileFor(root, urlPath) {
  const path = decodeURIComponent(urlPath.split('?')[0]);
  const full = normalize(join(root, path));
  if (full.startsWith(root + sep) && path !== '/_headers') {
    try {
      if (statSync(full).isFile()) return full;
    } catch {
      // not there: the app's own router takes it
    }
  }
  return join(root, 'index.html');
}

export function serve(dist, port) {
  const root = resolve(dist);
  const rules = parseHeaders(readFileSync(join(root, '_headers'), 'utf8'));
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    const file = fileFor(root, path);
    for (const [name, value] of headersFor(rules, path)) res.appendHeader(name, value);
    res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  });
  return new Promise(ok => server.listen(port, () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dist = args.find(a => !a.startsWith('--'));
  const portAt = args.indexOf('--port');
  const port = portAt >= 0 ? Number(args[portAt + 1]) : 5175;
  if (!dist) {
    console.error('usage: node scripts/serve-dist.mjs <dist folder> [--port 5175]');
    process.exit(2);
  }
  await serve(dist, port);
  console.log(`serving ${dist} with its _headers at http://localhost:${port}`);
}
