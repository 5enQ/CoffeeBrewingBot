// Writes worker/src/cardicons.ts from the app's icons (see scripts/card-icons.tsx).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(`${root}node_modules/.cache`, { recursive: true });
const out = `${root}node_modules/.cache/card-icons.mjs`;
execFileSync('npx', ['esbuild', 'scripts/card-icons.tsx', '--bundle', '--format=esm', '--platform=node', '--jsx=automatic',
  '--packages=external', '--log-level=error', `--outfile=${out}`], { cwd: root, stdio: 'inherit' });
const { cardIconsSource } = await import(out);
writeFileSync(`${root}worker/src/cardicons.ts`, cardIconsSource());
rmSync(out);
console.log('worker/src/cardicons.ts written');
