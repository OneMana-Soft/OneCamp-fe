import { describe, expect, it } from "vitest"
import { SETTINGS_PLACES } from "./adminSections"
import { railJumps } from "./adminRail"

// ADMIN-31: Invitations promised "the link that brings people in", a
// reusable join link that doesn't exist; each invitation has its own link.
describe("the settings map", () => {
  it("Invitations promises only what exists", () => {
    const invitations = SETTINGS_PLACES.find((p) => p.key === "invitations")
    expect(invitations?.description).toBe("Who has been asked in, and each person's link.")
  })

  // slack-11 H2: the join and leave lines section sits right after read
  // receipts in General, so its "On this page" rail names it there too. The
  // words live in lib/adminRail, off the shell's first screens.
  it("General's rail names joins and leaves, right after read receipts", () => {
    const ids = railJumps(SETTINGS_PLACES.find((p) => p.key === "settings")?.cards ?? []).map((j) => j.id)
    // chat P4: and link previews after joins and leaves.
    expect(ids.slice(ids.indexOf("general-read-receipts"), ids.indexOf("general-read-receipts") + 3)).toEqual(["general-read-receipts", "general-join-lines", "general-link-previews"])
    // chat B25b: the workspace's custom emoji after the read receipts card's sections.
    expect(ids[ids.indexOf("general-link-previews") + 1]).toBe("general-custom-emoji")
    expect(new Set(ids).size).toBe(ids.length)
  })

  // slack-02 B2: Quiet channels sits right after where new members start.
  it("General's rail names quiet channels, right after where new members start", () => {
    const ids = railJumps(SETTINGS_PLACES.find((p) => p.key === "settings")?.cards ?? []).map((j) => j.id)
    expect(ids.slice(ids.indexOf("general-channels"), ids.indexOf("general-channels") + 2)).toEqual(["general-channels", "general-quiet-channels"])
  })
})
