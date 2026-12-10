import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig, useSWRConfig } from "swr"
import { useEffect, type ReactNode } from "react"

// V-1180 (2): a project's page and its lazy dialogs read a path once. The
// page's calls (hooks/useProjectCalls) read through the app's cache: what it
// holds is taken with no request, and a read the dialog makes is kept there,
// so the toolbar's hook that mounts on it asks nothing. GET /types was read
// twice when the toolbar and the SLA dialog were both used.

const P = "p"
const TYPES = [
  { id: "t-task", builtin: "task", name: "Task", icon: "check" },
  { id: "t-bug", builtin: "bug", name: "Bug", icon: "bug" },
]
const view = { on: true, rules: [], defaults: false, hours: { days: [1], start: "09:00", end: "17:00", tz: "Asia/Kolkata", week: {} }, hours_set: true, can_manage: true }
const asked: string[] = []
let refuse = ""
const get = vi.fn(async (url: string) => {
  asked.push(url)
  if (refuse && url === refuse) throw new Error("offline")
  if (url.endsWith("/types")) return { data: { msg: "ok", data: TYPES } }
  if (url.endsWith("/sla")) return { data: { data: view } }
  if (url.endsWith("/policies")) return { data: { data: [{ key: "projects.sla", kind: "bool", label: "SLAs", help: "", value: true, default: false, is_set: true }] } }
  if (url.endsWith("/empty")) return { data: undefined }
  return { data: { msg: "ok", data: null } }
})
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (url: string) => get(url) } }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => () => undefined }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn() }), usePathname: () => `/app/project/${P}` }))
vi.mock("react-redux", () => ({ useDispatch: () => () => undefined, useSelector: () => undefined }))
vi.mock("@/hooks/use-toast", () => ({ toast: () => undefined, useToast: () => ({ toast: () => undefined }) }))

const { bindAppMutate } = await import("@/lib/swrMutate")
const { useFetch } = await import("@/hooks/useFetch")
const { useProjectCalls } = await import("@/hooks/useProjectCalls")
const { useProjectTypes } = await import("@/hooks/useProjectTypes")
const { ProjectSlaDialog } = await import("@/components/project/ProjectSlaDialog")
type Calls = ReturnType<typeof useProjectCalls>

function Bridge() {
  const { mutate, cache } = useSWRConfig()
  bindAppMutate(mutate, cache)
  useEffect(() => () => bindAppMutate(null), [])
  return null
}
const wrap = (children: ReactNode) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <Bridge />
    {children}
  </SWRConfig>
)
let held: Calls | undefined
function Calls() {
  held = useProjectCalls(P)
  return null
}
function Shown({ url }: { url: string }) {
  const { data } = useFetch<{ data: unknown }>(url)
  return <p data-testid={url}>{data === undefined ? "…" : JSON.stringify(data)}</p>
}
function Toolbar({ project = P }: { project?: string }) {
  const { types } = useProjectTypes(project)
  return <p data-testid="toolbar">{types.length}</p>
}
function Page({ toolbar, dialog }: { toolbar: boolean; dialog: boolean }) {
  const calls = useProjectCalls(P)
  return (
    <>
      {toolbar && <Toolbar />}
      {dialog && <ProjectSlaDialog projectId={P} calls={calls} open onOpenChange={() => {}} />}
    </>
  )
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
const typesAsked = (project = P) => asked.filter((u) => u === `/project/${project}/types`).length

afterEach(() => {
  cleanup()
  asked.length = 0
  refuse = ""
  held = undefined
})

describe("the page's read of a path, for its lazy dialogs (useProjectCalls read)", () => {
  it("takes what the app's cache holds for the path, asking nothing", async () => {
    render(wrap(<><Shown url="/x/held" /><Calls /></>))
    await waitFor(() => expect(screen.getByTestId("/x/held").textContent).not.toBe("…"))
    asked.length = 0
    await expect(held!.read("/x/held")).resolves.toEqual({ msg: "ok", data: null })
    expect(asked).toEqual([])
  })

  it("reads a path the cache doesn't hold once, and keeps it there: a hook that mounts on it asks nothing", async () => {
    // Another project's types: what this read keeps is fresh for 10 s, and the tests below start with none kept.
    const { rerender } = render(wrap(<Calls />))
    await expect(held!.read("/project/p-other/types")).resolves.toEqual({ msg: "ok", data: TYPES })
    expect(typesAsked("p-other")).toBe(1)
    rerender(wrap(<><Calls /><Toolbar project="p-other" /></>))
    await waitFor(() => expect(screen.getByTestId("toolbar").textContent).toBe("2"))
    await settle()
    expect(typesAsked("p-other")).toBe(1)
  })

  it("keeps nothing of a failed read or an empty answer, so the next asks again", async () => {
    render(wrap(<Calls />))
    refuse = "/x/down"
    await expect(held!.read("/x/down")).rejects.toThrow("offline")
    refuse = ""
    await expect(held!.read("/x/down")).resolves.toEqual({ msg: "ok", data: null })
    expect(asked.filter((u) => u === "/x/down").length).toBe(2)
    await expect(held!.read("/x/empty")).resolves.toBeUndefined()
    await held!.read("/x/empty")
    expect(asked.filter((u) => u === "/x/empty").length).toBe(2)
  })
})

describe("GET /types, with the project toolbar and the SLA dialog both used (V-1180)", () => {
  it("is read once when the toolbar read it first", async () => {
    const { rerender } = render(wrap(<Page toolbar dialog={false} />))
    await waitFor(() => expect(screen.getByTestId("toolbar").textContent).toBe("2"))
    rerender(wrap(<Page toolbar dialog />))
    await waitFor(() => expect(asked.some((u) => u.endsWith("/sla"))).toBe(true))
    await settle()
    expect(typesAsked()).toBe(1)
  })

  it("is read once when the dialog read it first", async () => {
    const { rerender } = render(wrap(<Page toolbar={false} dialog />))
    await waitFor(() => expect(typesAsked()).toBe(1))
    rerender(wrap(<Page toolbar dialog />))
    await waitFor(() => expect(screen.getByTestId("toolbar").textContent).toBe("2"))
    await settle()
    expect(typesAsked()).toBe(1)
  })
})
