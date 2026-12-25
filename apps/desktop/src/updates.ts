const api = 'https://api.github.com/repos/sixzjd/FormPilot/releases/latest';
export const releases = 'https://github.com/sixzjd/FormPilot/releases';

export function newerVersion(current: string, release: unknown): string | null {
  const data = release as { tag_name?: unknown; draft?: boolean; prerelease?: boolean };
  if (data?.draft || data?.prerelease) return null;
  const version = typeof data?.tag_name === 'string' ? data.tag_name.replace(/^v/, '') : '';
  const valid = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
  if (!valid.test(current) || !valid.test(version)) throw new Error('Invalid release');
  const installed = current.split('.').map(Number);
  for (const [i, part] of version.split('.').map(Number).entries()) {
    if (part !== installed[i]) return part > installed[i]! ? version : null;
  }
  return null;
}

export type UpdateResult = { version?: string; failed?: boolean };
export function updateChecker(current: string, request: typeof fetch, notify: (result: UpdateResult) => Promise<void>) {
  let pending: Promise<void> | undefined;
  let interactive = false;
  return (manual = false) => {
    interactive ||= manual;
    if (pending) return pending;
    pending = (async () => {
      let result: UpdateResult;
      try {
        const res = await request(api, { signal: AbortSignal.timeout(10000), cache: 'no-store', credentials: 'omit', redirect: 'error' });
        if (!res.ok) throw new Error(String(res.status));
        const version = newerVersion(current, await res.json());
        result = version ? { version } : {};
      } catch { result = { failed: true }; }
      if (interactive || result.version) await notify(result);
    })().finally(() => { pending = undefined; interactive = false; });
    return pending;
  };
}
