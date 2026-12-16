// nexxo-fp: 92b4fd4d
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CANDIDATE = '6286432086013239';
// SVG can hold comments, so it is checked.
const SKIP_EXT = new Set([
  '.json', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.avif', '.bmp',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.pdf', '.zip', '.gz', '.map',
]);
const SKIP_NAMES = new Set([
  'LICENSE', 'pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lockb', 'bun.lock',
]);

export const expectedHash = (path) =>
  createHash('sha256').update(`${CANDIDATE}:${path}`).digest('hex').slice(0, 8);

const isSkipped = (path) => SKIP_NAMES.has(basename(path)) || SKIP_EXT.has(extname(path).toLowerCase());

export function findOffenders(files, read = (f) => readFileSync(f, 'utf8')) {
  const offenders = [];
  for (const file of files) {
    if (isSkipped(file)) continue;
    const lines = read(file).split('\n');
    const line = lines[0].startsWith('#!') ? (lines[1] ?? '') : lines[0];
    const expected = expectedHash(file);
    if (!line.includes(`nexxo-fp: ${expected}`)) offenders.push({ file, expected });
  }
  return offenders;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const offenders = findOffenders(files);
  for (const { file, expected } of offenders) console.log(`${file}: expected "nexxo-fp: ${expected}"`);
  process.exit(offenders.length ? 1 : 0);
}
