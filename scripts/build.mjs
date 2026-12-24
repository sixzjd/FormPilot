import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, 'dist');
const watch = process.argv.includes('--watch');
await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'renderer'), { recursive: true });
await cp(join(root, 'apps/desktop/src/renderer/index.html'), join(out, 'renderer/index.html'));

const shared = {
  bundle: true,
  charset: 'utf8',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info',
  // Native/Chromium-facing and Electron packages stay external.
  external: ['electron', 'playwright-core'],
  define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') },
};
const configs = [
  { ...shared, entryPoints: [join(root, 'apps/desktop/src/main.ts')], outfile: join(out, 'main.cjs'), alias: { '@gah/core': join(root, 'packages/core/src/index.ts') } },
  { ...shared, entryPoints: [join(root, 'apps/desktop/src/preload.ts')], outfile: join(out, 'preload.cjs') },
  { ...shared, platform: 'browser', format: 'esm', entryPoints: [join(root, 'apps/desktop/src/renderer/main.tsx')], outfile: join(out, 'renderer/app.js'), jsx: 'automatic',
    define: { 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') } },
];
if (watch) {
  for (const c of configs) await (await context(c)).watch();
} else {
  for (const c of configs) await build(c);
}
