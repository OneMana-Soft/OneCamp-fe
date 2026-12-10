import { expect, type Locator, type Page } from "@playwright/test"

/**
 * Presses an in-app link once React has hydrated it, so the move is the app's own (a push in the same document)
 * and the browser's Back stays in the document too. Pressed before hydration, the link is a full load, and Back
 * from it is the browser's own, which asks only through beforeunload (components/ui/unsavedGuard).
 * Fails if the press loaded a new document all the same.
 */
export async function pressHydrated(page: Page, link: Locator, moved: RegExp) {
  await expect
    .poll(() => link.evaluate((a) => Object.keys(a).some((k) => k.startsWith("__reactProps$"))), { timeout: 60_000 })
    .toBe(true)
  await page.evaluate(() => void ((window as { sameDocument?: boolean }).sameDocument = true))
  await link.click({ timeout: 60_000 })
  await expect(page).toHaveURL(moved, { timeout: 60_000 })
  expect(await page.evaluate(() => (window as { sameDocument?: boolean }).sameDocument), "the press moved in the same document").toBe(true)
}

/**
 * The browser's own Back. With unsaved work the app holds it before it happens (the Navigation API's navigate
 * event, cancelled: components/ui/unsavedGuard), so nothing commits for Playwright to wait for: a short wait,
 * and what the page shows says what happened.
 */
export async function browserBack(page: Page) {
  await page.goBack({ waitUntil: "commit", timeout: 3_000 }).catch(() => null)
}
