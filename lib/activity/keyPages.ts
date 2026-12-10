/** The most keys the server takes in one write: a Dismiss's, or a snooze's save. */
export const DISMISS_KEYS_MAX = 20

/** Inbox keys in the writes they go in, in order (a fold's head first). Pure, off the shared core. */
export function keyPages(keys: readonly string[]): string[][] {
  const pages: string[][] = []
  for (let i = 0; i < keys.length; i += DISMISS_KEYS_MAX) pages.push(keys.slice(i, i + DISMISS_KEYS_MAX))
  return pages
}
