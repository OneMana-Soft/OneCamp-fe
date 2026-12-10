import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import * as React from "react"

// UX review A27: a list whose read failed drew its empty copy ("No projects
// yet", "Nobody by that name.", two zeros, "isn't taking bookings now"), as if
// there were nothing. Each surface here had no test beside it; each says the
// failure, with Try again, and its empty copy only for a real empty answer.

let fetched: { data?: unknown; isLoading: boolean; isError?: unknown } = { isLoading: false }
const mutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ ...fetched, mutate }), useFetchOnlyOnce: () => ({ ...fetched, mutate }) }))
vi.mock("react-redux", async (orig) => ({ ...(await orig<object>()), useDispatch: () => vi.fn() }))
vi.mock("@/hooks/useArchiveProject", () => ({ useArchiveProject: () => ({ archive: vi.fn(), unarchive: vi.fn() }) }))
vi.mock("@/components/admin/ai/useAIConfig", () => ({
  useAIConfig: () => ({ config: { enabled: true, chat_model: "", embedding_model: "" }, isLoading: false, error: null, refresh: vi.fn() }),
}))
vi.mock("@/components/admin/ai/aiSwitch", () => ({ useConfigSwitch: () => ({ checked: true, status: { state: "idle" }, set: vi.fn() }) }))
vi.mock("@/components/admin/ai/AISelfTestSection", () => ({ useSelfTest: () => ({ running: false, run: vi.fn() }), SelfTestRows: () => null }))
vi.mock("@/components/admin/AgentActiveWorkPanel", () => ({ default: () => null }))
vi.mock("@/services/aiModelService", async (orig) => ({
  ...(await orig<object>()),
  getAIUsage: () => Promise.resolve(null),
  setAIEnabled: vi.fn(),
}))
vi.mock("@/services/agentService", async (orig) => ({ ...(await orig<object>()), getAgentInventory: () => Promise.resolve({ agents: [] }) }))
const getBookingPage = vi.fn()
vi.mock("@/services/bookingService", async (orig) => ({ ...(await orig<object>()), getBookingPage: (...a: unknown[]) => getBookingPage(...a) }))

import { TeamProjectList } from "@/components/team/TeamProjectList"
import { PeopleCombobox } from "@/components/table/cellPickers"
import OverviewTab from "@/components/admin/ai/tabs/OverviewTab"
import { MovePicker } from "@/components/booking/MoveBooking"

afterEach(() => {
  cleanup()
  fetched = { isLoading: false }
  mutate.mockReset()
  getBookingPage.mockReset()
})

const FAILED = { isLoading: false, isError: new Error("500") }

// Each surface, the words its failure says, the empty copy it drew on base, and an empty answer in its own shape.
const surfaces: { name: string; draw: () => React.ReactElement; failed: string; emptyCopy: RegExp; empty: unknown }[] = [
  {
    name: "a team's projects",
    draw: () => <TeamProjectList teamId="t1" />,
    failed: "Couldn't load the team's projects",
    emptyCopy: /No projects yet/,
    empty: { data: { team_projects: [] } },
  },
  {
    name: "a people cell's picker",
    draw: () => <PeopleCombobox trigger={<button type="button">Owner</button>} open onOpenChange={() => {}} name="Owner" refs={[]} one onChange={() => {}} />,
    failed: "Couldn't load people",
    emptyCopy: /Nobody by that name\./,
    empty: { users: [] },
  },
  {
    name: "the AI overview's runs and refusals",
    draw: () => <OverviewTab />,
    failed: "Couldn't load today's runs and refusals",
    emptyCopy: /agent runs today/,
    empty: { data: [] },
  },
]

describe.each(surfaces)("$name, when its read fails", ({ draw, failed, emptyCopy, empty }) => {
  it("says it couldn't load, with Try again, never its empty copy", async () => {
    fetched = FAILED
    render(draw())
    expect(await screen.findByText(failed)).toBeTruthy()
    expect(screen.queryByText(emptyCopy)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }))
    expect(mutate).toHaveBeenCalledTimes(1)
  })

  it("still draws its empty copy for an answer with nothing in it", async () => {
    fetched = { isLoading: false, data: empty }
    render(draw())
    expect(await screen.findByText(emptyCopy)).toBeTruthy()
    expect(screen.queryByText(failed)).toBeNull()
  })
})

describe("Change time, when the booking page's times are refused", () => {
  const picker = () => <MovePicker token="tk" slug="sam" tz="UTC" onTz={() => {}} onMoved={() => {}} onStopped={() => {}} onClose={() => {}} />

  it("says it couldn't load the times, with Try again that asks again, never 'isn't taking bookings now'", async () => {
    getBookingPage.mockResolvedValue({ ok: false, status: 400, msg: "Bad request" })
    render(picker())
    expect(await screen.findByText("Couldn't load the times.")).toBeTruthy()
    expect(screen.queryByText(/isn't taking bookings now/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }))
    await waitFor(() => expect(getBookingPage).toHaveBeenCalledTimes(2))
  })

  it("still says a page that is gone isn't taking bookings", async () => {
    getBookingPage.mockResolvedValue({ ok: false, status: 404, msg: "Not found" })
    render(picker())
    expect(await screen.findByText(/isn't taking bookings now/)).toBeTruthy()
    expect(screen.queryByText("Couldn't load the times.")).toBeNull()
  })
})
