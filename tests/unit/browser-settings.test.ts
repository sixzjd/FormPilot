import {expect, it} from 'vitest';
import {mkdtemp, mkdir, writeFile, readFile, rm, symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {browserChoices, preference, clearBrowserData} from '../../apps/desktop/src/browserSettings';
import {DedicatedBrowser, findDedicatedBrowser} from '@gah/browser-driver';

it('restricts settings to installed browsers and clears only selected data',async () => {
  const root = await mkdtemp(join(tmpdir(),'formpilot-clear-'));
  try {
    expect(await preference(root)).toBe('auto');
    await expect(preference(root, '../bad')).rejects.toThrow();
    const name = [...browserChoices().keys()][0] ?? 'auto';
    await preference(root,name);
    expect(await preference(root)).toBe(name);
    const data = join(root,'browser-profile-msedge.exe','Default');
    const cookie = join(data,'Network','Cookies');
    const cache = join(data,'Cache','file');
    const journal = join(root,'journal','attempt');
    for (const path of [cookie,cache,journal]) {
      await mkdir(join(path,'..'), {recursive:true});
      await writeFile(path,'keep');
    }
    await clearBrowserData(root,'cache');
    await expect(readFile(cache)).rejects.toMatchObject({code:'ENOENT'});
    expect(await readFile(cookie,'utf8')).toBe('keep');
    await mkdir(join(data,'Cache'));
    await writeFile(cache,'keep');
    await clearBrowserData(root,'cookies');
    expect(await readFile(cache,'utf8')).toBe('keep');
    await expect(readFile(cookie)).rejects.toMatchObject({code:'ENOENT'});
    await clearBrowserData(root,'both');
    await symlink(join(root,'journal'),join(data,'Cache'),'junction');
    await expect(clearBrowserData(root,'cache')).rejects.toThrow();
    expect(await readFile(journal,'utf8')).toBe('keep');
  } finally { await rm(root,{recursive:true,force:true}); }
});

it.skipIf(!findDedicatedBrowser())('preserves a test cookie on cache cleanup, removes it on cookie cleanup', async () => {
  const root = await mkdtemp(join(tmpdir(),'formpilot-profile-'));
  async function probe(add = false) {
    const b = await DedicatedBrowser.launch({profileDir:join(root,'browser-profile'),headless:true});
    try {
      if (add) await b.context.addCookies([{url:'https://example.invalid/',name:'test',value:'test',expires:Math.floor(Date.now()/1000)+600}]);
      return (await b.context.cookies('https://example.invalid/')).length;
    } finally { await b.close(); }
  }
  try {
    expect(await probe(true)).toBe(1);
    await clearBrowserData(root,'cache');
    expect(await probe()).toBe(1);
    await clearBrowserData(root,'cookies');
    expect(await probe()).toBe(0);
  } finally {await rm(root,{recursive:true,force:true});}
});
