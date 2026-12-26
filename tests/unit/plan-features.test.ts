import { expect, it, vi } from 'vitest';
import { keepAwake, notificationText, validated, defaults, savePreferences, loadPreferences } from '../../apps/desktop/src/preferences';
import { clockText, pastedLinks } from '../../apps/desktop/src/renderer/planDisplay';
import { releaseNotes, updateChecker } from '../../apps/desktop/src/updates';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

it('extracts only distinct supported links, retaining routes and query strings', () => {
  const url='https://docs.qq.com/form/page/Test?source=1&token=test#/fill';
  expect(pastedLinks('请填写《测试》：'+url+'。')).toEqual([url]);
  expect(pastedLinks('https://foo.test/ '+url+' '+url)).toEqual([url]);
  expect(pastedLinks('https://www.wjx.cn/vm/Test.aspx，'+url)).toHaveLength(2);
  expect(pastedLinks('http://www.wjx.cn/m/abc.aspx https://www.wjx.cn.evil.test/m/abc.aspx')).toEqual([]);
});
it('rounds countdown up to the next second and never wraps or goes negative',()=>{
  expect(clockText(1)).toBe('00:00:01');
  expect(clockText(27*3600000+59999)).toBe('27:01:00');
  expect(clockText(-100)).toBe('00:00:00');
});
it('holds one power token, releases once and handles unavailable blockers',()=>{
  const power={start:vi.fn(()=>0),stop:vi.fn(),isStarted:vi.fn(()=>true)};
  expect(keepAwake(power,false).active).toBe(false);
  expect(power.start).not.toHaveBeenCalled();
  const token = keepAwake(power,true);
  expect(token.active).toBe(true);
  expect(power.start).toHaveBeenCalledWith('prevent-app-suspension');
  token.release(); token.release();
  expect(power.stop).toHaveBeenCalledExactlyOnceWith(0);
  power.start.mockImplementation(()=>{throw Error('no power api')});
  expect(keepAwake(power,true).active).toBe(false);
});
it('only notifies on final outcomes',()=>{
  expect(notificationText('scheduled')).toBeUndefined();
  expect(notificationText('cancelled')).toBeUndefined();
  for(const status of ['paused','submitted','submit_timeout','submit_failed','unknown_result','awaiting_manual_submit'] as const)
    expect(notificationText(status)).toBeTruthy();
});
it('persists only validated preferences and defaults to the OS theme',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'fp-prefs-'));
  const file=join(dir,'test.json');
  try {
    expect(await loadPreferences(file)).toEqual(defaults);
    expect(()=>validated({...defaults,theme:'other'})).toThrow();
    const next = {...defaults,theme:'dark',notifications:false};
    await savePreferences(file,{...next,answer:'not saved'});
    expect(await loadPreferences(file)).toEqual(next);
  } finally {await rm(dir,{recursive:true,force:true});}
});
it('includes bounded readable notes only when a newer version exists',async()=>{
  const notify=vi.fn(async()=>{});
  await updateChecker('0.1.2',async()=>Response.json({tag_name:'v0.1.3',body:'### 新功能\n- **倒计时**'}),notify)();
  expect(notify).toHaveBeenCalledWith({version:'0.1.3',notes:'新功能\n• 倒计时'});
  expect(releaseNotes('a'.repeat(10000))).toHaveLength(8000);
  expect(releaseNotes('![x](https://example.com/)')).toBe('');
});
