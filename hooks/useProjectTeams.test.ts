import { afterEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { OWN_ERRORS } from "@/lib/http/ownErrors"

// useProjectTeams: the teams someone may start a project in (GET
// /team/forNewProject), and where that read stands, for New project and a
// table template's "also make a project" to say (V-1270). One read of it:
// projectTeamsOneRead.test.ts.

type Answer = { data?: unknown; isLoading?: boolean; isError?: unknown }
let answer: Answer = {}
const asked: string[] = []
const retried: string[] = []
const configs: unknown[] = []
let offline = false
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string, _schema?: unknown, _options?: unknown, config?: unknown) => {
    asked.push(url)
    configs.push(config)
    return { isLoading: false, ...answer, mutate: async (...args: unknown[]) => { retried.push(JSON.stringify(args)) } }
  },
}))
vi.mock("@/lib/connectivity", async (original) => ({
  ...(await original<typeof import("@/lib/connectivity")>()),
  isAppOffline: () => offline,
  subscribeConnectivity: () => () => {},
}))

const { useProjectTeams } = await import("./useProjectTeams")
const teams = (enabled?: boolean) => renderHook(() => useProjectTeams(enabled)).result.current

afterEach(() => {
  answer = {}
  asked.length = retried.length = configs.length = 0
  offline = false
})

describe("useProjectTeams", () => {
  it("is ready with the teams the server lists", () => {
    answer = { data: { data: [{ team_uuid: "t-1", team_name: "Studio" }] } }
    expect(teams()).toMatchObject({ status: "ready", teams: [{ team_uuid: "t-1", team_name: "Studio" }] })
    expect(asked).toEqual(["/team/forNewProject"])
  })

  it("is ready with none when the server lists none, or no list", () => {
    answer = { data: { data: null } }
    expect(teams()).toMatchObject({ status: "ready", teams: [] })
  })

  it("is loading, then offline while the network is away, and failed when the read fails", () => {
    answer = { isLoading: true }
    expect(teams()).toMatchObject({ status: "loading", teams: undefined })
    offline = true
    expect(teams()).toMatchObject({ status: "offline", teams: undefined })
    offline = false
    answer = { isError: new Error("500") }
    expect(teams()).toMatchObject({ status: "failed", teams: undefined })
  })

  it("says a failed read only in place: its read raises no toast", () => {
    teams()
    expect(configs).toEqual([OWN_ERRORS])
  })

  it("tries again by reading again, whatever its caller passes it", () => {
    answer = { isError: new Error("500") }
    ;(teams().retry as (e?: unknown) => void)({ type: "click" })
    expect(retried).toEqual(["[]"])
  })

  it("reads nothing until it is wanted", () => {
    expect(teams(false)).toMatchObject({ teams: undefined })
    expect(asked).toEqual([""])
  })
})
