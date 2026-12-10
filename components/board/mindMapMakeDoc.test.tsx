import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios"
import { useEffect, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useToast, useToastState } from "@/hooks/use-toast"
import axiosInstance from "@/lib/axiosInstance"
import { tellWriteFailure } from "@/lib/http/writeFailure"
import { createDoc, deleteDoc } from "@/services/docGraphService"
import type { BoardKit } from "@/components/board/boardKit"
import { MindMapActions } from "@/components/board/mindMapBar"

/*
 * A mind map's Make a doc says its refusal once, and one place says it (V-1455): the bar's own refusal, in the
 * server's words. Its steps (the new doc, its outline, the trash of a doc left without one) only report to it:
 * none of them asks the app's shared write toast to say it too, so no second toast can race the first, whatever
 * order the refusals come in. Through the real request interceptor, the real doc writes and the real toasts.
 */

vi.mock("@/lib/http/writeFailure", async (real) => {
  const mod = await real<typeof import("@/lib/http/writeFailure")>()
  return { ...mod, tellWriteFailure: vi.fn(mod.tellWriteFailure) }
})
vi.mock("@/lib/connectivity", async (real) => ({ ...(await real<typeof import("@/lib/connectivity")>()), isAppOffline: () => false }))

const DOWN = "The doc store is down."
const DOC = "d0c00000-0000-4000-8000-0000000000d1"

/** The server, in memory: each doc write answers ok, refuses with the store down (500), or never answers (0). */
let answers: Record<"create" | "outline" | "trash", { status: number; slow?: boolean }>
const sent: string[] = []
const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const url = String(config.url)
  const step = url.endsWith("/doc/createDoc") ? "create" : url.endsWith("/doc/updateDoc") ? "outline" : url.endsWith("/doc/delete") ? "trash" : null
  if (!step) return { status: 200, statusText: "", data: { msg: "ok", data: {} }, headers: {}, config }
  sent.push(step)
  const a = answers[step]
  if (a.slow) await new Promise((r) => setTimeout(r, 5))
  if (a.status === 0) throw new AxiosError("Network Error", AxiosError.ERR_NETWORK, config, {})
  const data = a.status < 400 ? { msg: "ok", data: step === "create" ? { doc_uuid: DOC } : {} } : { msg: DOWN }
  const response = { status: a.status, statusText: "", data, headers: {}, config }
  if (a.status < 400) return response
  throw new AxiosError(`Request failed with status code ${a.status}`, "ERR_BAD_RESPONSE", config, null, response)
}

/** One turn of the event loop: every await and catch has run, and any shared toast's task. */
const turn = () => act(() => new Promise<void>((r) => setTimeout(r, 0)))

/** The toasts on screen, as "title: description"; it closes any left from a test before. */
function Toasts() {
  const { toasts } = useToastState()
  const { dismiss } = useToast()
  useEffect(() => dismiss(), [dismiss])
  return (
    <ul aria-label="toasts">
      {toasts.filter((t) => t.open).map((t) => (
        <li key={t.id}>{[t.title, typeof t.description === "string" ? t.description : null].filter(Boolean).join(": ")}</li>
      ))}
    </ul>
  )
}
const shown = () => screen.queryAllByRole("listitem").map((li) => li.textContent)

/** A two-node mind map: "Site" with "Copy" under it. */
const node = (id: string, parent: string | null, words: string) => [
  { id, type: "rectangle", x: 0, y: 0, width: 120, height: 40, isDeleted: false, customData: { mindMap: { map: "m", parent } } },
  { id: `${id}-t`, type: "text", containerId: id, text: words, isDeleted: false },
]
const SCENE = [...node("a", null, "Site"), ...node("a1", "a", "Copy")]
const api = { getSceneElements: () => SCENE, getAppState: () => ({}), onChange: () => () => {}, updateScene: () => {} }

const Button = ({ label, onClick, children }: { label: string; onClick?: () => void; children?: ReactNode }) => (
  <button type="button" aria-label={label} onClick={onClick}>
    {children}
  </button>
)
const kit = {
  FloatingBarButton: Button,
  FloatingBarDivider: () => null,
  BarPicker: ({ trigger, footer }: { trigger: ReactNode; footer: ReactNode }) => (
    <>
      {trigger}
      {footer}
    </>
  ),
  createDoc,
  deleteDoc,
  icons: { ChevronDown: () => null, Ellipsis: () => null, Plus: () => null },
} as unknown as BoardKit

async function makeADoc() {
  render(<MindMapActions api={api as never} node="a" boardId="b1" onTasks={() => {}} kit={kit} />)
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make a doc" })))
  await waitFor(() => expect(screen.getByRole("button", { name: "Make a doc" })).toBeEnabled())
  // Long enough for every step's answer, the trash's included, and any shared toast's task after it.
  for (let i = 0; i < 4; i++) await turn()
  await act(() => new Promise<void>((r) => setTimeout(r, 20)))
  await turn()
}

beforeEach(() => {
  axiosInstance.defaults.adapter = adapter
  sent.length = 0
  vi.mocked(tellWriteFailure).mockClear()
  render(<Toasts />)
})
afterEach(cleanup)

describe("a mind map's Make a doc says its refusal once, from one place (V-1455)", () => {
  const cases: [string, typeof answers, string[]][] = [
    ["the new doc is refused", { create: { status: 500 }, outline: { status: 200 }, trash: { status: 200 } }, ["create"]],
    ["the outline and then its trash are refused", { create: { status: 200 }, outline: { status: 500 }, trash: { status: 500 } }, ["create", "outline", "trash"]],
    ["the outline is refused and its trash is refused after the refusal is said", { create: { status: 200 }, outline: { status: 500 }, trash: { status: 500, slow: true } }, ["create", "outline", "trash"]],
    ["the outline gets no answer and its trash is refused", { create: { status: 200 }, outline: { status: 0 }, trash: { status: 500 } }, ["create", "outline", "trash"]],
    ["the outline is refused and its trash gets no answer", { create: { status: 200 }, outline: { status: 500 }, trash: { status: 0, slow: true } }, ["create", "outline", "trash"]],
  ]
  it.each(cases)("when %s", async (_name, these, steps) => {
    answers = these
    await makeADoc()
    expect(sent).toEqual(steps)
    const said = shown()
    expect(said).toHaveLength(1)
    expect(said[0]).toMatch(/^Make a doc: /)
    if (these.outline.status !== 0) expect(said[0]).toBe(`Make a doc: ${DOWN}`)
    // One owner: no step asks the shared write toast to say it, so nothing races Make a doc's own refusal.
    expect(vi.mocked(tellWriteFailure)).not.toHaveBeenCalled()
  })

  it("a doc made with its outline says so, and nothing is trashed", async () => {
    answers = { create: { status: 200 }, outline: { status: 200 }, trash: { status: 200 } }
    await makeADoc()
    expect(sent).toEqual(["create", "outline"])
    expect(shown()).toEqual(["Made a doc"])
  })
})
