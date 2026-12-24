import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
const dir = process.argv[2] || 'release';
const files = (await readdir(dir)).filter(f => ['.dmg', '.exe'].includes(extname(f))).sort();
for (const f of files) {
  const buf = await readFile(join(dir, f));
  console.log(`${createHash('sha256').update(buf).digest('hex')}  ${f}`);
}
