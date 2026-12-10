import { expect, type Page } from "@playwright/test"

/**
 * The page a client navigation went to has arrived, so the next key reaches it: its route's skeleton (every
 * app/app/x/loading.tsx is SheetSkeleton, [data-sheet-skeleton]) has given way to the page, and a frame and a task
 * have passed, so the page's mount effects have run. The URL changes while that skeleton still shows, so a URL alone
 * is no sign: a key pressed then is lost when the page mounts. The channel list's mount effect writes its tab
 * (router.replace to ?tab=active), and Next's router keeps only its newest navigation, so that replace discarded the
 * key's push (chatKeys' Ctrl+Shift+E stayed on /app/channel, B341's gate); a page that puts the focus in its field
 * takes the key as typing.
 */
export async function pageArrived(page: Page, what = "the page") {
  await expect(page.locator("[data-sheet-skeleton]"), `${what}: drawn, not its skeleton`).toHaveCount(0, { timeout: 30_000 })
  // React runs a commit's effects in a task it posts at the commit: one frame and one task later, they have run.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0))))
}
