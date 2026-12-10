import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const makeRequest = vi.fn()
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/lib/preferences/usePreference", () => ({ usePreferences: () => undefined }))

import { BookingEditor } from "./bookingEditor"
import type { BookingPage } from "./bookingSettings"
import { CalendarPost } from "@/services/endpoints/calendar"
import { PostEndpointUrl } from "@/services/endPoints"
import { MAX_HOSTS } from "@/lib/booking/team"
import { pinTestClock } from "@/lib/testing/testClock"

// gcal-7 H4w A: a booking page's owner asks members to host it with them,
// together (everyone free) or taking turns. The server keeps the hosts a save
// leaves out, so the editor sends their ids only when the owner changed them,
// and never the host rows it was given.

// The editor takes a page's dates gone by off it: today is the tests' own.
pinTestClock()

afterEach(() => {
  cleanup()
  makeRequest.mockReset()
})

const ana = { user_id: "u1", name: "Ana", state: "accepted" as const, invited_at: "2026-11-01T10:00:00Z" }
const ben = { user_id: "u2", name: "Ben", state: "invited" as const, invited_at: "2026-11-02T10:00:00Z" }
const dev = { user_id: "u4", name: "Dev", state: "left" as const, invited_at: "2026-11-03T10:00:00Z" }
const solo: BookingPage = {
  id: "b1",
  slug: "sam-rivera",
  title: "Intro call",
  description: "",
  duration_minutes: 30,
  buffer_minutes: 10,
  min_notice_minutes: 240,
  max_days_ahead: 30,
  active: true,
  hours: { days: [1, 2, 3], start: "09:00", end: "17:00", tz: "UTC" },
  team_mode: "solo",
  hosts: [],
}
const team: BookingPage = { ...solo, team_mode: "collective", hosts: [ana, ben] }

/** Search answers Cleo; a save answers the page, or is refused with `refusal`. */
function server(refusal?: unknown) {
  makeRequest.mockImplementation(({ apiEndpoint, payload }: { apiEndpoint: string; payload: unknown }) => {
    if (apiEndpoint === PostEndpointUrl.SearchUserAndChannel) return Promise.resolve([{ user_uuid: "u3", user_name: "Cleo" }])
    if (refusal) return Promise.reject(refusal)
    return Promise.resolve(payload)
  })
}

const edit = (page: BookingPage) => render(<BookingEditor page={page} onCancel={vi.fn()} onSaved={vi.fn()} />)

async function saved(): Promise<Record<string, unknown>> {
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(makeRequest.mock.calls.some(([r]) => r.apiEndpoint === CalendarPost.SaveBookingPage)).toBe(true))
  return makeRequest.mock.calls.find(([r]) => r.apiEndpoint === CalendarPost.SaveBookingPage)![0].payload
}

async function addCleo() {
  fireEvent.change(screen.getByLabelText("Add a host"), { target: { value: "Cle" } })
  fireEvent.click(await screen.findByRole("button", { name: /Cleo/ }))
}

const chip = (name: string) => document.querySelector(`[data-host="${name}"]`) as HTMLElement

describe("a booking page's hosts", () => {
  it("opens on the page's own team mode, its hosts each with their state in words", () => {
    edit({ ...team, hosts: [ana, ben, dev] })
    expect(screen.getByRole("radio", { name: "Together" }).getAttribute("aria-checked")).toBe("true")
    expect(within(chip("Ana")).getByText("Hosting")).toBeTruthy()
    expect(within(chip("Ben")).getByText("Invited")).toBeTruthy()
    expect(within(chip("Dev")).getByText("Left")).toBeTruthy()
    cleanup()
    edit({ ...team, team_mode: "round_robin" })
    expect(screen.getByRole("radio", { name: "Take turns" }).getAttribute("aria-checked")).toBe("true")
    cleanup()
    edit(solo)
    expect(screen.getByRole("radio", { name: "Just me" }).getAttribute("aria-checked")).toBe("true")
    expect(screen.queryByLabelText("Add a host")).toBeNull()
  })

  it("saves a team page untouched with its team mode and no hosts key", async () => {
    server()
    edit(team)
    const payload = await saved()
    expect(payload.team_mode).toBe("collective")
    expect("hosts" in payload).toBe(false)
    expect(JSON.stringify(payload)).not.toContain('"hosts"')
  })

  it("sends a solo page's team mode, and no hosts", async () => {
    server()
    edit({ ...solo, team_mode: undefined, hosts: undefined })
    const payload = await saved()
    expect(payload.team_mode).toBe("solo")
    expect("hosts" in payload).toBe(false)
  })

  it("adds a member as a host and sends every host by id", async () => {
    server()
    edit(team)
    await addCleo()
    expect(chip("Cleo")).toBeTruthy()
    const payload = await saved()
    expect(payload.hosts).toEqual(["u1", "u2", "u3"])
    expect(payload.team_mode).toBe("collective")
  })

  // The owner hosts their own page already: the picker never offers them.
  it("never offers the page's owner as a host", async () => {
    makeRequest.mockImplementation(({ apiEndpoint }: { apiEndpoint: string }) =>
      Promise.resolve(apiEndpoint === PostEndpointUrl.SearchUserAndChannel ? [{ user_uuid: "u3", user_name: "Cleo" }, { user_uuid: "me", user_name: "Sam" }] : {}),
    )
    render(<BookingEditor page={team} ownerId="me" onCancel={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.change(screen.getByLabelText("Add a host"), { target: { value: "a" } })
    expect(await screen.findByRole("button", { name: /Cleo/ })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Sam/ })).toBeNull()
  })

  it("takes a host off with a button big enough to tap", async () => {
    server()
    edit(team)
    const remove = within(chip("Ben")).getByRole("button", { name: "Remove Ben" })
    expect(remove.className).toMatch(/size-11/)
    fireEvent.click(remove)
    expect(chip("Ben")).toBeNull()
    const payload = await saved()
    expect(payload.hosts).toEqual(["u1"])
  })

  it("makes a solo page take turns with a new host", async () => {
    server()
    edit(solo)
    fireEvent.click(screen.getByRole("radio", { name: "Take turns" }))
    await addCleo()
    const payload = await saved()
    expect(payload.team_mode).toBe("round_robin")
    expect(payload.hosts).toEqual(["u3"])
  })

  it("going back to Just me asks nothing, says the save takes the hosts off, and sends none", async () => {
    server()
    edit(team)
    fireEvent.click(screen.getByRole("radio", { name: "Just me" }))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.getByText(/Saving takes Ana and Ben off this page/)).toBeTruthy()
    expect(screen.queryByLabelText("Add a host")).toBeNull()
    const payload = await saved()
    expect(payload.team_mode).toBe("solo")
    expect(payload.hosts).toEqual([])
  })

  it(`stops adding at ${MAX_HOSTS} hosts and says so before the server does`, () => {
    const many = Array.from({ length: MAX_HOSTS }, (_, i) => ({ user_id: `m${i}`, name: `Member ${i}`, state: "accepted" as const, invited_at: "" }))
    edit({ ...team, hosts: many })
    expect(MAX_HOSTS).toBe(9)
    expect(screen.queryByLabelText("Add a host")).toBeNull()
    expect(screen.getByText(`A team page has up to ${MAX_HOSTS} hosts besides you.`)).toBeTruthy()
  })

  // CR-531 F2: a host who left keeps their struck-through chip, but takes no place under the cap and is never named or sent.
  it(`counts only the hosts still on the page against the ${MAX_HOSTS}, and sends a new one without the host who left`, async () => {
    server()
    const eight = Array.from({ length: MAX_HOSTS - 1 }, (_, i) => ({ user_id: `m${i}`, name: `Member ${i}`, state: "accepted" as const, invited_at: "" }))
    edit({ ...team, hosts: [...eight, dev] })
    expect(chip("Dev")).toBeTruthy()
    await addCleo()
    expect(screen.queryByLabelText("Add a host")).toBeNull()
    const payload = await saved()
    expect(payload.hosts).toEqual([...eight.map((h) => h.user_id), "u3"])
  })

  it("going back to Just me names only the hosts still on the page, and still sends none", async () => {
    server()
    edit({ ...team, hosts: [ana, dev] })
    fireEvent.click(screen.getByRole("radio", { name: "Just me" }))
    expect(screen.getByText("Saving takes Ana off this page.")).toBeTruthy()
    expect((await saved()).hosts).toEqual([])
    cleanup()
    makeRequest.mockClear()
    edit({ ...team, hosts: [dev] })
    fireEvent.click(screen.getByRole("radio", { name: "Just me" }))
    expect(screen.queryByText(/Saving takes/)).toBeNull()
    expect((await saved()).hosts).toEqual([])
  })

  it("shows the server's refusal in place, the hosts still there", async () => {
    server({ response: { status: 400, data: { msg: "Only active members of this workspace can host a page: not bots, guests or people who have left." } } })
    edit(team)
    await addCleo()
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect((await screen.findByRole("alert")).textContent).toContain("Only active members of this workspace can host a page")
    expect(chip("Cleo")).toBeTruthy()
  })

  it("previews the hosts who accepted, as the public page names them", () => {
    edit(team)
    const preview = screen.getByRole("complementary", { name: "Preview" })
    expect(within(preview).getByText("with Ana")).toBeTruthy()
    expect(within(preview).getByText(/Ben shows here once they accept/)).toBeTruthy()
    fireEvent.click(screen.getByRole("radio", { name: "Just me" }))
    expect(within(preview).queryByText("with Ana")).toBeNull()
  })
})
