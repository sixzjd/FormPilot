import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
for (const f of ['dist/main.cjs', 'dist/preload.cjs', 'dist/renderer/index.html', 'dist/renderer/app.js']) {
  if (!existsSync(f)) throw new Error('missing build output: ' + f);
}
const main = await readFile('dist/main.cjs', 'utf8');
if (!main.includes('plan:start') || !main.includes('browser:open')) throw new Error('main bundle lacks expected IPC handlers');
for (const removed of ['answers:load', 'answers:save', 'app:info', 'copy:save-edited']) if (main.includes(removed)) throw new Error('removed IPC handler is still bundled: ' + removed);
const renderer = await readFile('dist/renderer/app.js', 'utf8');
if (!renderer.includes('启动计划')) throw new Error('renderer bundle missing expected UI text');
if (renderer.includes('远程调试') || renderer.includes('DevToolsActivePort')) throw new Error('renderer still bundles removed debugging instructions');
console.log('build artifacts OK');
