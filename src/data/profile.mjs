import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** @param {string} [value] */
export function avatarPath(value = '') {
  const file = value.trim();
  if (/^[\p{L}\p{N}_. -]+\.(png|jpe?g|webp|avif|svg)$/iu.test(file) && existsSync(resolve('public', file))) {
    return './' + encodeURIComponent(file);
  }
  return './profile-landscape.svg';
}

/** @param {{name?: string, nickname?: string}} profile */
export function identity(profile) {
  const name = profile.name?.trim();
  const nickname = profile.nickname?.trim();
  return {
    displayName: name || nickname || '',
    alias: name && nickname && name !== nickname ? nickname : '',
  };
}

/** @param {{label: string, handle?: string, href?: string}[]} links */
export function publicContacts(links) {
  return links.flatMap((item) => {
    const label = item.label?.trim();
    const handle = item.handle?.trim() || '';
    const url = item.href?.trim() || '';
    let href = '';
    if (URL.canParse(url) && ['https:', 'http:', 'mailto:'].includes(new URL(url).protocol)) {
      href = url;
    }
    if (!label || (!handle && !href)) return [];
    return [{ label, handle, href }];
  });
}
