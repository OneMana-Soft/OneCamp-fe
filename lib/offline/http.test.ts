import { afterEach, describe, expect, it, vi } from "vitest"
import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from "axios"

const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ toast }))
// Each test's toasts its own: the same words twice within 4 s are one toast on a page (lib/utils/errorToast).
vi.mock("@/lib/utils/errorToast", async (orig) => ({ ...(await orig<object>()), shownRecently: () => false }))

import { interceptRequests, keepsOffline, offlineWrite, OFFLINE_WRITES } from "@/lib/offline/http"
import { saysWriteFailure } from "@/lib/http/writeSaid"

/** A task later: a failed write's toast waits one (lib/http/writeFailure), for a field that says it in place. */
const aTask = () => new Promise<void>((r) => setTimeout(r, 5))
import { TASK_WRITES } from "@/lib/offline/tasks"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"

// The app's client with an adapter the test answers: no answer at all
// (the network), a refusal, or an answer.
type Answer = "network" | number | { data: unknown }
function client(answer: (config: InternalAxiosRequestConfig) => Answer) {
  const adapter: AxiosAdapter = async (config) => {
    const a = answer(config)
    if (a === "network") throw new AxiosError("Network Error", "ERR_NETWORK", config)
    if (typeof a === "number") {
      throw new AxiosError("refused", String(a), config, undefined, { status: a, data: { msg: "Not allowed" }, statusText: "", headers: {}, config })
    }
    return { data: a.data, status: 200, statusText: "OK", headers: {}, config }
  }
  return axios.create({ adapter })
}

const hooks = () => ({
  save: vi.fn(),
  answer: vi.fn(async (): Promise<unknown> => undefined),
  queue: vi.fn(async (): Promise<"kept" | "full" | "no"> => "kept"),
  queueBehind: vi.fn<(endpoint: string, url: string, method: string, payload: unknown) => Promise<"kept" | "full" | "no">>(async () => "no"),
  queueCreate: vi.fn<(endpoint: string, url: string, method: string, payload: unknown) => Promise<{ result: "kept" | "full" | "no"; data?: Record<string, unknown> }>>(
    async () => ({ result: "no" }),
  ),
  made: vi.fn<(ids: string[]) => Promise<Record<string, string>>>(async () => ({})),
})

// Ids the device gives (engine.newKey): "offline-" and a UUID.
const MADE_HERE = "offline-0d1f2e3c-4b5a-4f6e-8d7c-6b5a4f3e2d1c"
const COMMENT_HERE = "offline-1e2f3a4b-5c6d-4e7f-8a9b-0c1d2e3f4a5b"

const LIST = "/project/taskList/p1?pageSize=50&pageIndex=0"
const STATUS = PostEndpointUrl.UpdateTaskStatus
const body = { task_uuid: "t1", task_status: "done", task_project_uuid: "p1" }

let off: (() => void) | undefined
afterEach(async () => {
  off?.()
  off = undefined
  // A failed write's toast goes a task later: let a test's own land in it, not in the next test.
  await aTask()
  toast.mockReset()
})

describe("the store's interceptors", () => {
  it("keep a task answer read, and nothing else", async () => {
    const h = hooks()
    const c = client(() => ({ data: { ok: 1 } }))
    off = interceptRequests(c, h)
    await c.get(LIST)
    await c.get(GetEndpointUrl.SelfProfile)
    expect(h.save.mock.calls).toEqual([[LIST, { ok: 1 }]])
  })

  it("answer a task read the network didn't from the device", async () => {
    const h = hooks()
    h.answer.mockResolvedValue({ kept: true })
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await expect(c.get(LIST)).resolves.toMatchObject({ data: { kept: true }, status: 200 })
  })

  it("never answer a refusal from the device", async () => {
    const h = hooks()
    h.answer.mockResolvedValue({ kept: true })
    const c = client(() => 403)
    off = interceptRequests(c, h)
    await expect(c.get(LIST)).rejects.toBeInstanceOf(AxiosError)
    expect(h.answer).not.toHaveBeenCalled()
  })

  it("keep a task field change the network didn't take, and answer it as accepted", async () => {
    const h = hooks()
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await expect(c.post(STATUS, body)).resolves.toMatchObject({ data: { queued: true }, status: 202 })
    expect(h.queue).toHaveBeenCalledWith(STATUS, STATUS, "POST", body)
    await aTask()
    expect(toast).not.toHaveBeenCalled()
  })

  // CODE-REVIEWER-889 (7): a description typed offline was lost when the panel closed.
  it("keep a description change the network didn't take, as a name's", async () => {
    const h = hooks()
    const c = client(() => "network")
    off = interceptRequests(c, h)
    const desc = { task_uuid: "t1", task_description: "<p>Typed offline</p>", task_project_uuid: "p1" }
    await expect(c.post(PostEndpointUrl.UpdateTaskDesc, desc)).resolves.toMatchObject({ data: { queued: true }, status: 202 })
    expect(h.queue).toHaveBeenCalledWith(PostEndpointUrl.UpdateTaskDesc, PostEndpointUrl.UpdateTaskDesc, "POST", desc)
  })

  it("quiet the network's own toast for such a change, and only for it", async () => {
    const seen: (boolean | undefined)[] = []
    const c = client((config) => {
      seen.push(config.suppressErrorToast)
      return { data: {} }
    })
    off = interceptRequests(c, hooks())
    await c.post(STATUS, body)
    // A create is kept too (P7-1c); a write the store doesn't keep isn't quieted.
    await c.post(PostEndpointUrl.CreateTask, { task_name: "x" })
    await c.post(PostEndpointUrl.CreateProject, { project_name: "x" })
    expect(seen).toEqual([true, true, undefined])
  })

  it("say so when the outbox is full: never a silent drop", async () => {
    const h = hooks()
    h.queue.mockResolvedValue("full")
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await expect(c.post(STATUS, body)).rejects.toBeInstanceOf(AxiosError)
    await aTask()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringContaining("Too many changes are waiting") }))
  })

  it("still say a refusal of such a change, as the client would", async () => {
    const h = hooks()
    const c = client(() => 403)
    off = interceptRequests(c, h)
    await expect(c.post(STATUS, body)).rejects.toBeInstanceOf(AxiosError)
    expect(h.queue).not.toHaveBeenCalled()
    await aTask()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }))
  })

  // HOUSE-1 (DESIGN-FIX-1, 9 Dec): said here at once, a refusal beat the claim of the field that sent it, and a
  // production page said a refused description twice: "Not saved · Retry" under it, and a toast.
  it("say a refusal of such a change a task later, and never when its caller says it in place", async () => {
    const c = client(() => 500)
    off = interceptRequests(c, hooks())
    await c.post(STATUS, body).catch((e: unknown) => saysWriteFailure(e))
    await aTask()
    expect(toast).not.toHaveBeenCalled()
    // Nobody says it: the toast, once the caller has had its turn.
    await expect(c.post(STATUS, body)).rejects.toBeInstanceOf(AxiosError)
    expect(toast).not.toHaveBeenCalled()
    await aTask()
    expect(toast).toHaveBeenCalledTimes(1)
  })

  // DESIGN-REVIEWER-10 (HOUSE-2, 9 Dec): that toast leads with what its caller says didn't happen (usePost's
  // failureTitle, on the request): a rename refused after its panel closed read "Something went wrong", naming
  // nothing. The reason under it stays the server's, or its status's words.
  it("lead a refusal of such a change with its caller's words for what didn't happen", async () => {
    const c = client(() => 500)
    off = interceptRequests(c, hooks())
    const rename = { task_uuid: "t1", task_name: "Plan v2", task_project_uuid: "p1" }
    await expect(c.post(PostEndpointUrl.UpdateTaskName, rename, { failureTitle: "Couldn't rename “Plan”" })).rejects.toBeInstanceOf(AxiosError)
    await aTask()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "destructive", title: "Couldn't rename “Plan”", description: "The server hit a problem. Try again in a moment." }),
    )
  })

  it("say a change it couldn't keep a task later, and never when its caller says it in place", async () => {
    const h = hooks()
    h.queue.mockResolvedValue("full")
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await c.post(STATUS, body).catch((e: unknown) => saysWriteFailure(e))
    await aTask()
    expect(toast).not.toHaveBeenCalled()
    await expect(c.post(STATUS, body)).rejects.toBeInstanceOf(AxiosError)
    expect(toast).not.toHaveBeenCalled()
    await aTask()
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it("never keep a change it doesn't know (creating a task offline is P7-1c)", async () => {
    const h = hooks()
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await expect(c.post(PostEndpointUrl.CreateTask, { task_name: "x" })).rejects.toBeInstanceOf(AxiosError)
    expect(h.queue).not.toHaveBeenCalled()
  })

  it("leave the store's own requests alone", async () => {
    const h = hooks()
    h.answer.mockResolvedValue({ kept: true })
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await expect(c.get(`${GetEndpointUrl.GetTaskInfo}/t1`, { offlineReplay: true })).rejects.toBeInstanceOf(AxiosError)
    await expect(c.post(STATUS, body, { offlineReplay: true })).rejects.toBeInstanceOf(AxiosError)
    expect(h.answer).not.toHaveBeenCalled()
    expect(h.queue).not.toHaveBeenCalled()
    expect(h.queueBehind).not.toHaveBeenCalled()
  })

  it("keep a change made online behind the task's kept ones, never sending it ahead of them", async () => {
    const h = hooks()
    h.queueBehind.mockImplementation(async (_e: string, _u: string, _m: string, payload: unknown) => ((payload as { task_uuid: string }).task_uuid === "t1" ? "kept" : "no"))
    const sent: string[] = []
    const c = client((config) => {
      sent.push(JSON.parse(String(config.data)).task_uuid)
      return { data: {} }
    })
    off = interceptRequests(c, h)
    await expect(c.post(STATUS, body)).resolves.toMatchObject({ status: 202, data: { queued: true } })
    await expect(c.post(STATUS, { ...body, task_uuid: "t2" })).resolves.toMatchObject({ status: 200 })
    expect(sent).toEqual(["t2"])
    expect(h.queueBehind).toHaveBeenCalledWith(STATUS, STATUS, "POST", body)
  })

  it("come off when the store closes", async () => {
    const h = hooks()
    const c = client(() => ({ data: {} }))
    interceptRequests(c, h)()
    await c.get(LIST)
    expect(h.save).not.toHaveBeenCalled()
  })

  it("keep task reads only: never the profile, a token or a session", () => {
    expect(keepsOffline(LIST)).toBe(true)
    expect(keepsOffline(`${GetEndpointUrl.GetTaskInfo}/t1`)).toBe(true)
    for (const url of [GetEndpointUrl.SelfProfile, GetEndpointUrl.SelfProfileSideNav, "/auth/refresh", "/mqtt/token", "/project/taskListX", "/tasks/info/1"]) {
      expect(keepsOffline(url)).toBe(false)
    }
  })

  it("know the same changes the task kind knows how to check", () => {
    expect([...OFFLINE_WRITES].sort()).toEqual(Object.keys(TASK_WRITES).sort())
    expect(offlineWrite(`${STATUS}?x=1`)).toBe(STATUS)
    expect(offlineWrite(PostEndpointUrl.CreateTask)).toBeUndefined()
  })
})

describe("creates (P7-1c)", () => {
  const CREATE = PostEndpointUrl.CreateTask
  const COMMENT = PostEndpointUrl.CreateTaskComment

  it("keep a create the network didn't take, and answer it with what it makes", async () => {
    const h = hooks()
    h.queueCreate.mockResolvedValue({ result: "kept", data: { task_uuid: "offline-1", task_name: "Draft" } })
    const c = client(() => "network")
    off = interceptRequests(c, h)
    const create = { task_name: "Draft", task_project_uuid: "p1" }
    await expect(c.post(CREATE, create)).resolves.toMatchObject({ status: 202, data: { queued: true, data: { task_uuid: "offline-1" } } })
    expect(h.queueCreate).toHaveBeenCalledWith(CREATE, CREATE, "POST", create)
    await aTask()
    expect(toast).not.toHaveBeenCalled()
  })

  it("never send a create that hangs off one still on the device: it waits behind it", async () => {
    const h = hooks()
    h.queueCreate.mockResolvedValue({ result: "kept", data: { comment_id: COMMENT_HERE, comment_created_at: new Date().toISOString() } })
    const sent: string[] = []
    const c = client((config) => {
      sent.push(String(config.url))
      return { data: {} }
    })
    off = interceptRequests(c, h)
    const comment = { task_uuid: MADE_HERE, task_comment_body: "hello" }
    await expect(c.post(COMMENT, comment)).resolves.toMatchObject({ status: 202, data: { data: { comment_id: COMMENT_HERE } } })
    expect(sent).toEqual([])
    // One that hangs off a task the server has goes as it is.
    await c.post(COMMENT, { task_uuid: "t1", task_comment_body: "hi" })
    expect(sent).toEqual([COMMENT])
  })

  it("say so when a create can't be kept, as for a change", async () => {
    const h = hooks()
    h.queueCreate.mockResolvedValue({ result: "full" })
    const c = client(() => "network")
    off = interceptRequests(c, h)
    await expect(c.post(CREATE, { task_name: "Draft" })).rejects.toThrow()
    await aTask()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't save that" }))
  })
})

describe("an id the device gave never reaches the server (P7-1c)", () => {
  const LABEL = PostEndpointUrl.UpdateTaskLabel
  const sentTo = () => {
    const sent: { url: string; body: unknown }[] = []
    const c = client((config) => {
      sent.push({ url: String(config.url), body: typeof config.data === "string" ? JSON.parse(config.data) : config.data })
      return { data: { ok: 1 } }
    })
    return { c, sent }
  }

  it("goes under the id the server made since, in the address and the body", async () => {
    const h = hooks()
    h.made.mockResolvedValue({ [MADE_HERE]: "t-real" })
    const { c, sent } = sentTo()
    off = interceptRequests(c, h)
    await c.post(LABEL, { task_uuid: MADE_HERE, task_label: "venue" })
    await c.get(`${GetEndpointUrl.GetTaskInfo}/${MADE_HERE}`)
    expect(sent).toEqual([
      { url: LABEL, body: { task_uuid: "t-real", task_label: "venue" } },
      { url: `${GetEndpointUrl.GetTaskInfo}/t-real`, body: undefined },
    ])
  })

  it("is read from the device while its create waits, even with something on screen and the network up", async () => {
    const h = hooks()
    h.answer.mockResolvedValue({ msg: "Kept on this device", data: { task_uuid: MADE_HERE } })
    const { c, sent } = sentTo()
    off = interceptRequests(c, h)
    const url = `${GetEndpointUrl.GetTaskInfo}/${MADE_HERE}`
    await expect(c.get(url)).resolves.toMatchObject({ status: 200, data: { data: { task_uuid: MADE_HERE } } })
    expect(h.answer).toHaveBeenCalledWith(url, true)
    expect(sent).toEqual([])
    // An answer the device gave is never kept as a read.
    expect(h.save).not.toHaveBeenCalled()
  })

  it("refuses here, unsent and saying why, a change the store can't keep to something still waiting", async () => {
    const h = hooks()
    const { c, sent } = sentTo()
    off = interceptRequests(c, h)
    await expect(c.post(LABEL, { task_uuid: MADE_HERE, task_label: "venue" })).rejects.toMatchObject({ response: { status: 409 } })
    expect(sent).toEqual([])
    await aTask()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("still waiting to be sent") }))
  })

  it("says such a refusal a task later, and never when its caller says it in place (HOUSE-1)", async () => {
    const { c } = sentTo()
    off = interceptRequests(c, hooks())
    await c.post(LABEL, { task_uuid: MADE_HERE, task_label: "venue" }).catch((e: unknown) => saysWriteFailure(e))
    await c.delete(`/task/${MADE_HERE}`).catch((e: unknown) => saysWriteFailure(e))
    await aTask()
    expect(toast).not.toHaveBeenCalled()
  })

  // CODE-REVIEWER-903 F1: the other half of the line above, for a refusal that isn't a field change (a delete of
  // something made offline): told a task later when nobody says it in place, never at once, never nowhere.
  it("says a refusal of anything else that names it (a delete) a task later, when its caller doesn't", async () => {
    const { c, sent } = sentTo()
    off = interceptRequests(c, hooks())
    await expect(c.delete(`/task/${MADE_HERE}`)).rejects.toMatchObject({ response: { status: 409 } })
    expect(sent).toEqual([])
    expect(toast).not.toHaveBeenCalled()
    await aTask()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't do that", description: expect.stringContaining("still waiting to be sent") }))
  })

  it("refuses quietly, unsent, a read about it the device doesn't keep", async () => {
    const h = hooks()
    const { c, sent } = sentTo()
    off = interceptRequests(c, h)
    await expect(c.get(`/task/time/${MADE_HERE}`)).rejects.toMatchObject({ response: { status: 404 } })
    expect(sent).toEqual([])
    await aTask()
    expect(toast).not.toHaveBeenCalled()
  })

  it("keeps a change the store keeps behind the create it hangs off", async () => {
    const h = hooks()
    h.queueBehind.mockResolvedValue("kept")
    const { c, sent } = sentTo()
    off = interceptRequests(c, h)
    await expect(c.post(STATUS, { task_uuid: MADE_HERE, task_status: "done" })).resolves.toMatchObject({ status: 202 })
    expect(sent).toEqual([])
  })
})
