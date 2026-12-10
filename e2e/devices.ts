import { test, type TestInfo } from "@playwright/test"

/**
 * COMPUTER-ONLY FLOWS (BH1-P390). A release gate runs every spec a second time in a phone project:
 * 390 px wide, touch, no hover. A browser context opened there inherits the project's touch, even one
 * that sets a computer's width. A computer's own flows can't run on it: a pointer's hover, a right-click's
 * context menu, a window wide enough for a split. They failed there on every run, on LIVE too.
 *
 * computerOnly() is the one way a flow says it needs a computer. Call it first in a test's body. For a
 * whole describe, call it from `test.beforeEach(() => computerOnly())`. Where the project is a phone, the
 * test is skipped. In a loop over devices, computerOnly(device) skips only the run whose device names a computer.
 * lib/testing/computerOnlyGuard.test.ts holds that each test or describe whose title says "computer" either
 * calls it or says how it gets a computer.
 */
export function computerOnly(device?: string): void {
  if (device !== undefined && !/computer/i.test(device)) return
  test.skip(isPhoneProject(test.info()), "computer-only flow")
}

/** The project runs as a phone: touch or a mobile screen, whatever the project is named. */
export function isPhoneProject(testInfo: TestInfo): boolean {
  const use = testInfo.project.use
  return use.hasTouch === true || use.isMobile === true
}
