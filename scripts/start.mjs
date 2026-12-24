import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import electron from 'electron';

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const mac = process.platform === 'darwin';
const app = fileURLToPath(new URL(`../release/mac-${process.arch}/FormPilot.app`, import.meta.url));
if (mac && !existsSync(app)) {
  console.error('未找到本地 FormPilot.app，请先运行 pnpm package:dir');
  process.exit(1);
}
const result = mac ? spawnSync('/usr/bin/open', [app], { env, stdio: 'inherit' })
  : spawnSync(electron, ['.'], { env, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
