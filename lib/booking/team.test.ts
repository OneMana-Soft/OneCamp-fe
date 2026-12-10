import { describe, expect, it } from "vitest"

import { teamToSave, type BookingHost } from "./team"

// CR-531 F2: a host who left stays on the page's list (a struck-through
// "Left" chip), but a save never sends them: the server would ask them again
// and send them a fresh invitation.
const ana: BookingHost = { user_id: "u1", name: "Ana", state: "accepted", invited_at: "" }
const ben: BookingHost = { user_id: "u2", name: "Ben", state: "invited", invited_at: "" }
const cleo: BookingHost = { user_id: "u3", name: "Cleo", state: "invited", invited_at: "" }
const dev: BookingHost = { user_id: "u4", name: "Dev", state: "left", invited_at: "" }

describe("teamToSave with a host who left", () => {
  it("sends a new member beside the hosts still on the page, never the one who left", () => {
    expect(teamToSave([ana, dev], "round_robin", [ana, dev, cleo])).toEqual({ team_mode: "round_robin", hosts: ["u1", "u3"] })
  })

  it("leaves a page untouched when its only change is a host who left", () => {
    expect(teamToSave([ana, ben, dev], "collective", [ana, ben])).toEqual({ team_mode: "collective" })
    expect(teamToSave([ana, dev], "collective", [ana, dev])).toEqual({ team_mode: "collective" })
  })

  it("still takes every host row off a page going back to Just me", () => {
    expect(teamToSave([dev], "solo", [dev])).toEqual({ team_mode: "solo", hosts: [] })
    expect(teamToSave([ana, dev], "solo", [ana, dev])).toEqual({ team_mode: "solo", hosts: [] })
  })
})
