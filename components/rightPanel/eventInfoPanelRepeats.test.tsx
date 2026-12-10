import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { TooltipProvider } from "@/components/ui/tooltip"

// Calendar A7: an instance of a repeating event, in its panel, says how its
// series repeats, and a change or a delete asks which of the series it is
// for (D-CAL-6), then goes through the calendar's own API at the version read.

const SAM = { user_uuid: "289b6b5d-c30c-427a-bcec-634cb294f285", user_name: "Sam Rivera", user_full_name: "Sam Rivera", user_profile_object_key: "" }
const MAYA = { user_uuid: "5e1f0000-0000-4000-8000-000000000002", user_name: "Maya", user_full_name: "Maya Chen", user_profile_object_key: "" }
const SERIES = "6f1c2a9e-3b7d-4c5e-9a1f-2b3c4d5e6f70"
const INSTANCE = `${SERIES}_20261027T091500Z`

const legacy = {
  event_uuid: INSTANCE,
  event_title: "Stand-up",
  event_start_time: "2026-10-27T09:15:00Z",
  event_end_time: "2026-10-27T09:30:00Z",
  event_created_by: SAM,
  event_participants: [MAYA],
  event_guests: [{ user_uuid: MAYA.user_uuid, response: "needs_action", role: "required" }],
}
const api = {
  id: INSTANCE,
  series_id: SERIES,
  recurrence: { rule: "FREQ=WEEKLY;BYDAY=TU", text: "Weekly on Tuesday" },
  kind: "event",
  title: "Stand-up",
  notes: "",
  location: "",
  start: { at: "2026-10-27T09:15:00Z", zone: "Europe/London" },
  end: { at: "2026-10-27T09:30:00Z" },
  all_day: false,
  sequence: 3,
  attendees: [{ user_uuid: MAYA.user_uuid }],
  organiser: { user_uuid: SAM.user_uuid },
}

// Who reads the panel: Sam, its organiser, unless a test reads it as a guest.
const reader = vi.hoisted(() => ({ uuid: "" }))
// Guests' working hours (calendar A3): none kept here.
vi.mock("@/lib/calendar/peopleHours", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/calendar/peopleHours")>()), usePeopleHours: () => ({ hours: {}, where: {} }) }))
// Whether the calendar's API hasn't answered yet (an edit begun before it does).
const late = vi.hoisted(() => ({ api: false }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    if (url === `/event/getEvent/${encodeURIComponent(INSTANCE)}`) return { data: { data: legacy }, isLoading: false, mutate: vi.fn() }
    if (url === `/calendar/events/${encodeURIComponent(INSTANCE)}`) return late.api ? { data: undefined, isLoading: true, mutate: vi.fn() } : { data: { data: api }, isLoading: false, mutate: vi.fn() }
    return { data: undefined, isLoading: false, mutate: vi.fn() }
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: reader.uuid || SAM.user_uuid } } }),
}))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useFeature: (name: string) => name === "calendar_repeats",
}))
const makeRequest = vi.fn()
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest }) }))
// The toasts it shows, and where its Open Trash goes.
const toasted = vi.fn()
vi.mock("@/hooks/use-toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/hooks/use-toast")>()), toast: (...args: unknown[]) => toasted(...args) }))
const pushed = vi.fn()
vi.mock("next/navigation", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => ({ push: pushed }) }))
const dispatch = vi.fn()
vi.mock("react-redux", () => ({ useSelector: () => undefined, useDispatch: () => dispatch }))
vi.mock("swr", async (importOriginal) => ({ ...(await importOriginal<typeof import("swr")>()), useSWRConfig: () => ({ mutate: vi.fn(), cache: new Map() }) }))
vi.mock("@/components/ai/RescheduleDialog", () => ({ default: () => null }))
vi.mock("@/components/ai/MeetingPrepDialog", () => ({ default: () => null }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: true, isMobile: false }) }))

import EventInfoPanel from "./eventInfoPanel"
import { pinTestClock } from "@/lib/testing/testClock"

// Today is TEST_TODAY wherever the code under test reads the time.
pinTestClock()

// The Event Form is a chunk of its own: its first load, on a busy machine, can
// take longer than a test's usual 5 s.
vi.setConfig({ testTimeout: 20_000 })

afterEach(() => {
  cleanup()
  makeRequest.mockReset()
  dispatch.mockReset()
  toasted.mockReset()
  pushed.mockReset()
})

function panel() {
  return render(
    <TooltipProvider>
      <EventInfoPanel eventUUID={INSTANCE} />
    </TooltipProvider>,
  )
}

// The Event Form (calendar FORM): a guest the organiser lets change the event
// edits it, and has no say in what guests may do.
describe("a guest let to change the event", () => {
  afterEach(() => {
    reader.uuid = ""
    delete (api as { guests_can_modify?: boolean }).guests_can_modify
  })

  it("edits it in the one form, without what guests may do", async () => {
    reader.uuid = MAYA.user_uuid
    ;(api as { guests_can_modify?: boolean }).guests_can_modify = true
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }))
    expect(await screen.findByDisplayValue("Stand-up", {}, { timeout: 8000 })).toBeTruthy()
    expect(screen.queryByRole("group", { name: "Guests can" })).toBeNull()
  })

  it("isn't offered Edit when the organiser doesn't let guests change it", () => {
    reader.uuid = MAYA.user_uuid
    panel()
    expect(screen.queryByRole("button", { name: "Edit event" })).toBeNull()
  })
})

// An edit begun before the calendar's API answered starts from the event as
// listed, which has no colour; once the API answers, the untouched form takes
// its values (batch B's e2e: the event page's form showed the calendar's
// colour, not the event's own Moss, after a quick Edit).
describe("an edit begun before the calendar's API answers", () => {
  afterEach(() => {
    late.api = false
    delete (api as { hue?: string }).hue
  })

  it("takes the API's values once they come, while nothing has been changed", async () => {
    ;(api as { hue?: string }).hue = "moss"
    late.api = true
    const { rerender } = panel()
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }))
    expect(await screen.findByDisplayValue("Stand-up", {}, { timeout: 8000 })).toBeTruthy()
    late.api = false
    rerender(
      <TooltipProvider>
        <EventInfoPanel eventUUID={INSTANCE} />
      </TooltipProvider>,
    )
    await waitFor(() => expect(screen.getByRole("radio", { name: "Moss" }).getAttribute("aria-checked")).toBe("true"), { timeout: 8000 })
  })
})

describe("an instance of a repeating event in its panel", () => {
  it("says how its series repeats", () => {
    panel()
    const facts = screen.getAllByRole("term")[0].closest("dl")!
    expect(within(facts).getByText("Repeats").nextElementSibling?.textContent).toBe("Weekly on Tuesday")
  })

  // CAL-40: the one way the grid deletes (lib/calendar/deleteEvent): its scope, then "Tell your guests it's
  // cancelled?" (Maya is on it), then the Trash, at the version read.
  it("asks which events a delete is for, then whether to tell its guests, and sends that scope to the Trash", async () => {
    makeRequest.mockResolvedValue({})
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Delete event" }))
    fireEvent.click(await screen.findByRole("radio", { name: "This and following events" }, { timeout: 8000 }))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Delete" }))
    })
    const ask = await screen.findByRole("dialog", { name: "Tell your guests it's cancelled?" }, { timeout: 8000 })
    expect(makeRequest).not.toHaveBeenCalled()
    await act(async () => void fireEvent.click(within(ask).getByRole("button", { name: "Send" })))
    await waitFor(() => expect(makeRequest).toHaveBeenCalled())
    expect(makeRequest.mock.calls[0][0]).toMatchObject({
      method: "DELETE",
      apiEndpoint: "/calendar/events",
      appendToUrl: `/${INSTANCE}?scope=following&sequence=3`,
    })
    // Moved to the Trash, with the way to it: an instance has no Undo.
    await waitFor(() => expect(toasted).toHaveBeenCalledWith(expect.objectContaining({ title: "Moved “Stand-up” to the Trash", description: "This and the following events." })))
    const said = toasted.mock.calls.map(([t]) => t).find((t) => t.title === "Moved “Stand-up” to the Trash")
    expect(said.action.props.children).toBe("Open Trash")
  })

  it("deletes nothing when the question is closed", async () => {
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Delete event" }))
    // The question comes with the delete's chunk.
    const cancel = await screen.findByRole("button", { name: "Cancel" }, { timeout: 8000 })
    await act(async () => void fireEvent.click(cancel))
    await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull())
    expect(makeRequest).not.toHaveBeenCalled()
  })

  it("asks which events a change is for, and sends it at the version read", async () => {
    makeRequest.mockResolvedValue({ id: INSTANCE })
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }))
    // The one Event Form comes as a chunk of its own.
    fireEvent.change(await screen.findByDisplayValue("Stand-up", {}, { timeout: 8000 }), { target: { value: "Stand-up, demo day" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    })
    // "This event" is picked: the prompt's own Save keeps the change to it.
    const prompt = (await screen.findByRole("heading", { name: "Change a repeating event" })).closest("[role=dialog]") as HTMLElement
    await act(async () => {
      fireEvent.click(within(prompt).getByRole("button", { name: "Save" }))
    })
    // Maya would hear of it (calendar A2, D-CAL-5): Send is the answer that sends it.
    const tell = (await screen.findByRole("heading", { name: "Send an update to your guests?" }, { timeout: 5000 })).closest("[role=dialog]") as HTMLElement
    await act(async () => {
      fireEvent.click(within(tell).getByRole("button", { name: "Send" }))
    })
    await waitFor(() => expect(makeRequest).toHaveBeenCalled())
    const sent = makeRequest.mock.calls[0][0]
    expect(sent).toMatchObject({ method: "PATCH", apiEndpoint: "/calendar/events", appendToUrl: `/${INSTANCE}` })
    expect(sent.payload).toMatchObject({ sequence: 3, scope: "this", title: "Stand-up, demo day" })
    // Only what changed is sent: the guests and the repeat stay as they are.
    expect(sent.payload.attendees).toBeUndefined()
    expect(sent.payload.recurrence).toBeUndefined()
    expect(sent.payload.notify).toBeUndefined()
  })

  // REPEATSEL-1 (9 Dec 2026): Done drew the rule as a row of its own, and the Repeat select's hidden native
  // select in the edit form answered it with "" (components/ui/select): the row read "Doesn't repeat", and
  // Save stopped the series repeating.
  it("saves the rule Custom… sets, which its Repeat row reads after Done", async () => {
    makeRequest.mockResolvedValue({ id: INSTANCE })
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }))
    const repeat = await screen.findByRole("combobox", { name: "Repeat" }, { timeout: 8000 })
    act(() => {
      fireEvent.keyDown(repeat, { key: "ArrowDown" })
    })
    act(() => {
      fireEvent.keyDown(screen.getByRole("option", { name: "Custom…" }), { key: "Enter" })
    })
    fireEvent.change(await screen.findByLabelText("Every"), { target: { value: "2" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Done" }))
    })
    await waitFor(() => expect(screen.queryByRole("button", { name: "Done" })).toBeNull())
    expect(screen.getByRole("combobox", { name: "Repeat" }).textContent).toBe("Every 2 weeks on Tuesday")
    expect(makeRequest).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    })
    const prompt = (await screen.findByRole("heading", { name: "Change a repeating event" })).closest("[role=dialog]") as HTMLElement
    fireEvent.click(within(prompt).getByRole("radio", { name: "All events" }))
    await act(async () => {
      fireEvent.click(within(prompt).getByRole("button", { name: "Save" }))
    })
    const tell = (await screen.findByRole("heading", { name: "Send an update to your guests?" }, { timeout: 5000 })).closest("[role=dialog]") as HTMLElement
    await act(async () => {
      fireEvent.click(within(tell).getByRole("button", { name: "Send" }))
    })
    await waitFor(() => expect(makeRequest).toHaveBeenCalled())
    expect(makeRequest.mock.calls[0][0]).toMatchObject({ method: "PATCH", apiEndpoint: "/calendar/events", appendToUrl: `/${INSTANCE}` })
    expect(makeRequest.mock.calls[0][0].payload).toMatchObject({ scope: "all", recurrence: { rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU" } })
  })

  it("tells its guests in OneCamp alone on Don't send", async () => {
    makeRequest.mockResolvedValue({ id: INSTANCE })
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }))
    // The one Event Form comes as a chunk of its own.
    fireEvent.change(await screen.findByDisplayValue("Stand-up", {}, { timeout: 8000 }), { target: { value: "Stand-up, demo day" } })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    })
    const prompt = (await screen.findByRole("heading", { name: "Change a repeating event" })).closest("[role=dialog]") as HTMLElement
    await act(async () => {
      fireEvent.click(within(prompt).getByRole("button", { name: "Save" }))
    })
    fireEvent.click(await screen.findByRole("button", { name: "Don't send" }, { timeout: 5000 }))
    await waitFor(() => expect(makeRequest).toHaveBeenCalled())
    expect(makeRequest.mock.calls[0][0].payload).toMatchObject({ scope: "this", notify: "none" })
  })
})

// CR-113 S1: the panel's edit hands the form what the event's read says the server refuses.
describe("an edit of a meeting the server won't make own time", () => {
  afterEach(() => {
    delete (api as { own_time_refused?: unknown }).own_time_refused
  })

  it("offers only the own time the server takes, and says why on the rest", async () => {
    const words = "Focus time is yours alone: it has no guests."
    ;(api as { own_time_refused?: Record<string, string> }).own_time_refused = { focus: words }
    panel()
    fireEvent.click(screen.getByRole("button", { name: "Edit event" }))
    expect(await screen.findByDisplayValue("Stand-up", {}, { timeout: 8000 })).toBeTruthy()
    const focus = screen.getByRole("switch", { name: /^Focus time/ })
    expect(focus.hasAttribute("disabled")).toBe(true)
    expect(document.getElementById(focus.getAttribute("aria-describedby") ?? "")?.textContent).toBe(words)
    expect(screen.getByRole("switch", { name: /^Away/ }).hasAttribute("disabled")).toBe(false)
  })
})
