import { expect, type Locator, type Page, type TestInfo } from "@playwright/test"
import { isPhoneProject } from "../devices"
import { finger } from "../finger"

// The block handle and its menu (B1), as a hand reaches them: shared by the
// doc specs that open a block's menu.

export const handle = (page: Page) => page.locator(".block-handle-floating")
export const grip = (page: Page) => page.getByRole("button", { name: "Drag to move or click for options" })
export const menu = (page: Page) => page.locator("[data-block-menu]")
/** What a long-press opens on a touch screen: the block menu's actions as a sheet's rows (BlockSheet.tsx). */
export const sheet = (page: Page) => page.locator("[data-block-sheet]")

/**
 * A block's menu, opened as the project's person reaches it (BH1-P390). On a computer the pointer hovers the
 * block and clicks the grip: the menu, where an action is typed and run with Enter, and Esc closes it. Where
 * the project is a phone (e2e/devices.ts) nothing hovers: a finger holds the block 500 ms and the sheet opens,
 * the same actions as rows. An action is a tap on its row there, and Cancel closes it.
 */
export async function openBlockMenu(page: Page, block: Locator, testInfo: TestInfo) {
  if (!isPhoneProject(testInfo)) {
    await hover(page, block)
    await grip(page).click()
    await expect(menu(page)).toBeVisible()
    return {
      opened: menu(page),
      run: async (action: string) => {
        await page.keyboard.type(action)
        await page.keyboard.press("Enter")
      },
      close: () => page.keyboard.press("Escape"),
    }
  }
  await longPress(page, block)
  return {
    opened: sheet(page),
    run: (action: string) => sheet(page).getByRole("button", { name: action }).tap(),
    close: () => sheet(page).getByRole("button", { name: "Cancel", exact: true }).tap(),
  }
}

/** A finger (e2e/finger.ts) held on a block's middle until its sheet opens, then lifted. Gives the sheet. */
export async function longPress(page: Page, block: Locator) {
  await block.scrollIntoViewIfNeeded()
  const box = (await block.boundingBox())!
  const touch = await finger(page)
  await touch.down(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
  await expect(sheet(page)).toBeVisible({ timeout: 15_000 })
  await touch.up()
  return sheet(page)
}

/** The pointer over a block's first line, moving as a hand does. */
export async function hover(page: Page, block: Locator) {
  const box = (await block.boundingBox())!
  await page.mouse.move(box.x + 30, box.y + 2)
  await page.mouse.move(box.x + 40, box.y + 6, { steps: 3 })
  await expect(handle(page)).toHaveAttribute("data-visible", "true")
  await settled(page)
}

/** The handle has stopped gliding: its grip is where it was a moment ago. */
export async function settled(page: Page) {
  let last = ""
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await grip(page).boundingBox())
        const same = now === last
        last = now
        return same
      },
      { intervals: [60, 60, 120] },
    )
    .toBe(true)
}
