export const BROWSER_DRIVER_VERSION = '0.1.1';

/** The owner may land on the statistics dashboard when the share link has no route. */
export function formEntryUrl(raw: string): string {
  const url = new URL(raw);
  if (url.hostname === 'docs.qq.com' && /^\/form\/page\/[^/]+\/?$/.test(url.pathname) && !url.hash) {
    url.hash = '/fill';
    return url.href;
  }
  return raw;
}

export function isWpsMissingPage(raw: string): boolean {
  const url = new URL(raw);
  return ['https://f.wps.cn', 'https://f.kdocs.cn'].includes(url.origin) && /^\/w\/404\/?$/.test(url.pathname);
}
