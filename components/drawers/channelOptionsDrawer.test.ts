import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// The phone's channel options: one row anatomy, and words that match the state.
//  - Notifications had no icon (its words started where the others' icons
//    do) and nested its bell button inside the row's own button.
//  - "Join call" was offered with no call running.
const src = readFileSync(join(__dirname, "channelOptionsDrawer.tsx"), "utf8")

describe("the channel options drawer", () => {
  it("lists the notification levels as rows with icons like their neighbours, and no button inside a button", () => {
    // components/drawers/notificationChoiceRows: a row per level, each with its icon (UX review 7 Dec, A29).
    expect(src).toContain("<NotificationChoiceRows")
    expect(src).not.toContain("<NotificationBell")
  })
  it("offers to start a call, or to join one in progress", () => {
    expect(src).not.toContain('label="Join call"')
    expect(src).toContain('callActive ? "Join the call in progress" : "Start a call"')
  })
})
