/**
 * The site's name and the prefix of everything it keeps in localStorage. Change the name here only.
 * `legacyStoragePrefix` is the prefix used while the site taught one course as Postgres Guru; theme and
 * progress read it once and move what they find to the current prefix.
 */
export const SITE = {
  name: 'System Guru',
  /** The header wordmark: the second part is drawn in the accent colour. */
  wordmark: ['system', 'guru'] as const,
  storagePrefix: 'system-guru',
  legacyStoragePrefix: 'postgres-guru',
} as const;
