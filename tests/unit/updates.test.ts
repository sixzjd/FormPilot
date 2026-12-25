import { expect, it, vi } from 'vitest';
import { newerVersion, updateChecker } from '../../apps/desktop/src/updates';

it('compares stable releases numerically and rejects invalid tags', () => {
  expect(newerVersion('0.2.9', { tag_name: 'v0.10.0' })).toBe('0.10.0');
  for (const tag_name of ['0.2.9','v0.1.99']) expect(newerVersion('0.2.9', {tag_name})).toBeNull();
  expect(newerVersion('0.2.9', { tag_name:'v1.0.0', prerelease:true })).toBeNull();
  expect(() => newerVersion('0.2.9', {tag_name:'v1.0.0/redirect'})).toThrow();
});

it('only notifies about newer releases on launch and uses a fixed public endpoint', async () => {
  const notify = vi.fn(async () => {});
  const get = vi.fn(async () => Response.json({tag_name:'v0.3.0'}));
  await updateChecker('0.1.1', get, notify)();
  expect(get).toHaveBeenCalledWith('https://api.github.com/repos/sixzjd/FormPilot/releases/latest', expect.objectContaining({credentials:'omit'}));
  expect(notify).toHaveBeenCalledWith({version:'0.3.0'});
});

it('coalesces overlapping requests and reports errors only for manual checks', async () => {
  const notify = vi.fn(async () => {});
  const get = vi.fn(async () => Response.json({tag_name:'v0.1.1'}));
  const check = updateChecker('0.1.1', get, notify);
  await check();
  expect(notify).not.toHaveBeenCalled();
  await Promise.all([check(), check(true), check(true)]);
  expect(get).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledExactlyOnceWith({});
  notify.mockClear();
  get.mockRejectedValue(new Error('offline'));
  await check();
  expect(notify).not.toHaveBeenCalled();
  await check(true);
  expect(notify).toHaveBeenCalledExactlyOnceWith({failed:true});
});
