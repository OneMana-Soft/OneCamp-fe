import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ProjectCalls } from "@/hooks/useProjectPolicy"

/**
 * The mail door on screen (linear-21, MAIN 17 Nov: "an admin connects a mailbox, the server reads it
 * over IMAP"): a Mail section in the triage sheet, for the project's admins (business/TriageMail
 * manages(): NeedManage, never through a token). The read never carries a password; a change with
 * the password left blank keeps the saved one (setup.go keepsPassword). Every refusal is the
 * server's words (controllers/Triage mailbox.go writeMailErr). R1 (MAIN 19 Nov): the password never
 * reaches a kept read, a URL, storage, the console or the page after a submit.
 */
const { TriageSettings } = await import("@/components/work/triage/TriageSettings")

let n = 0
const policy = (key: string, value: boolean) => ({ key, kind: "bool", label: key, help: "", value, default: false, is_set: false })
const NO_ROTA = { people: [], weeks: 1, start: "", on_duty: "", next_change: "" }
type View = { connected: boolean; connected_as?: string; host?: string; port?: number; tls?: string; folder?: string; paused_reason?: string; last_polled_at?: string }
const refusal = (status: number, msg: string) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data: { msg } } })
const BOX: View = { connected: true, connected_as: "support@example.com", host: "imap.example.com", port: 993, tls: "tls", folder: "INBOX", last_polled_at: new Date(Date.now() - 5 * 60_000).toISOString() }
const MARKER = `pw-marker-L21MW-${Math.random().toString(36).slice(2, 10)}`

function setup({ box = { connected: false } as View, readFails, saveFails, testAnswers = [] as unknown[], demo = false }: {
  box?: View
  readFails?: unknown
  saveFails?: unknown
  /** What each Test press answers in turn: an error is thrown, anything else is the 200's msg. */
  testAnswers?: unknown[]
  demo?: boolean
} = {}) {
  const P = `p${++n}`
  const path = `/project/${P}/triage/mailbox`
  let kept = box
  let refusedSave = saveFails
  const get = vi.fn(async (url: string) => {
    if (url === path) {
      if (readFails) throw readFails
      return { data: { msg: "ok", data: kept } }
    }
    if (url.endsWith("/triage/rota")) return { data: { msg: "ok", data: { rota: NO_ROTA, can_manage: true } } }
    return { data: { msg: "ok", data: [policy("projects.triage", true), policy("projects.triage.priority", false)] } }
  })
  const put = vi.fn(async (url: string, body?: unknown) => {
    if (url !== path) throw new Error(`not in this test: PUT ${url}`)
    if (refusedSave) {
      const e = refusedSave
      refusedSave = undefined
      throw e
    }
    const b = body as { host: string; port: number; tls: string; username: string; folder: string; paused: boolean }
    kept = { connected: true, connected_as: b.username, host: demo ? "demo.invalid" : b.host, port: b.port, tls: b.tls, folder: b.folder || "INBOX", ...(b.paused ? { paused_reason: "admin" } : {}) }
    return { data: { msg: "Saved.", data: kept } }
  })
  const post = vi.fn(async (url: string) => {
    if (url !== `${path}/test`) throw new Error(`not in this test: POST ${url}`)
    const a = testAnswers.shift()
    if (a instanceof Error) throw a
    return { data: { msg: (a as string) ?? "Connected." } }
  })
  const del = vi.fn(async (url: string) => {
    if (url !== path) throw new Error(`not in this test: DELETE ${url}`)
    kept = { connected: false }
    return { data: { msg: "Disconnected." } }
  })
  const confirm = vi.fn((ask: { onConfirm: () => unknown }) => void ask.onConfirm())
  const mutate = vi.fn(async () => undefined)
  const calls = { http: { get, put, post, patch: vi.fn(), delete: del }, quiet: { suppressErrorToast: true }, mutate, policies: `/project/${P}/policies`, confirm } as unknown as ProjectCalls
  render(<TriageSettings projectId={P} calls={calls} open onOpenChange={() => {}} demo={demo} />)
  /** From now on every read of the mailbox throws e (a re-read after the box is on screen). */
  const failReads = (e: unknown) => void (readFails = e)
  return { get, put, post, del, confirm, mutate, P, path, failReads }
}

const section = () => screen.findByTestId("triage-mail")
const press = async (el: HTMLElement) => act(async () => void fireEvent.click(el))
const type = (label: string, value: string) => fireEvent.change(within(screen.getByTestId("triage-mail")).getByLabelText(label), { target: { value } })
async function pick(label: string, option: string) {
  const box = within(screen.getByTestId("triage-mail")).getByRole("combobox", { name: label })
  await act(async () => {
    box.focus()
    fireEvent.keyDown(box, { key: "Enter" })
  })
  await act(async () => fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" }))
}
const footerButton = (name: string | RegExp) => within(screen.getByTestId("triage-actions-footer")).getByRole("button", { name })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("a project's mailbox (the mail door)", () => {
  it("an admin connects a mailbox: PUT host, TLS and its port, username, password, folder INBOX, then Connected as <user> with host, folder and when it was last checked", async () => {
    const { put, path } = setup()
    const mail = await section()
    expect(mail.textContent).toMatch(/waits here as a request/)
    await press(await within(mail).findByRole("button", { name: "Connect a mailbox" }))
    type("Mail server", " imap.example.com ")
    type("Username", "support@example.com")
    type("Password", "s3cret")
    const pw = within(mail).getByLabelText("Password") as HTMLInputElement
    expect(pw.type).toBe("password")
    expect(pw.getAttribute("autocomplete")).toBe("new-password")
    await press(footerButton("Connect mailbox"))
    await waitFor(() => expect(put).toHaveBeenCalledWith(path, { host: "imap.example.com", port: 993, tls: "tls", username: "support@example.com", password: "s3cret", folder: "INBOX", paused: false }, { suppressErrorToast: true }))
    await waitFor(() => expect(mail.textContent).toContain("Connected as support@example.com"))
    expect(mail.textContent).toContain("imap.example.com")
    expect(mail.textContent).toContain("INBOX")
    expect(mail.textContent).toContain("Not checked yet")
    expect(screen.queryByLabelText("Password")).toBeNull()
  })

  it("STARTTLS sends port 143: the port follows the security the server takes (993 or 143), and a box can start paused", async () => {
    const { put, path } = setup()
    await press(await within(await section()).findByRole("button", { name: "Connect a mailbox" }))
    type("Mail server", "mail.example.org")
    await pick("Security", "STARTTLS, port 143")
    type("Username", "help")
    type("Password", "pw")
    type("Folder", "Support")
    fireEvent.click(within(screen.getByTestId("triage-mail")).getByRole("switch", { name: "Start paused" }))
    await press(footerButton("Connect mailbox"))
    await waitFor(() => expect(put).toHaveBeenCalledWith(path, { host: "mail.example.org", port: 143, tls: "starttls", username: "help", password: "pw", folder: "Support", paused: true }, { suppressErrorToast: true }))
    await waitFor(() => expect(screen.getByTestId("triage-mail-paused").textContent).toMatch(/Paused by an admin/))
  })

  it("a change with the password blank sends password '' (never the old one, which the page never has) and shows the server's 400 words", async () => {
    const { put, path } = setup({ box: BOX, saveFails: refusal(400, "Enter the mailbox's password.") })
    const mail = await section()
    await waitFor(() => expect(mail.textContent).toContain("Connected as support@example.com"))
    expect(mail.textContent).toMatch(/Last checked 5 m ago/)
    await press(within(mail).getByRole("button", { name: "Change" }))
    expect((within(mail).getByLabelText("Mail server") as HTMLInputElement).value).toBe("imap.example.com")
    expect((within(mail).getByLabelText("Password") as HTMLInputElement).value).toBe("")
    expect(mail.textContent).toMatch(/Leave it blank to keep the saved password/)
    type("Folder", "Support")
    await press(footerButton("Save mailbox"))
    await waitFor(() => expect(put).toHaveBeenCalledWith(path, { host: "imap.example.com", port: 993, tls: "tls", username: "support@example.com", password: "", folder: "Support", paused: false }, { suppressErrorToast: true }))
    expect(await within(mail).findByRole("alert")).toHaveTextContent("Enter the mailbox's password.")
  })

  it("Test tries the saved box (its password left to the server) and says the server's words: 200, 422 refused login, 422 TLS failed, 429", async () => {
    const words = ["The mail server refused that username and password.", "The mail server's secure connection failed.", "Too many mailbox tests. Try again in a few minutes."]
    const { post, path } = setup({ box: BOX, testAnswers: ["Connected.", refusal(422, words[0]), refusal(422, words[1]), refusal(429, words[2])] })
    const mail = await section()
    const test = await within(mail).findByRole("button", { name: "Test the mailbox" })
    await press(test)
    await waitFor(() => expect(within(mail).getByRole("status")).toHaveTextContent("Connected."))
    expect(post).toHaveBeenCalledWith(`${path}/test`, { host: "imap.example.com", port: 993, tls: "tls", username: "support@example.com", password: "", folder: "INBOX", paused: false }, { suppressErrorToast: true })
    for (const w of words) {
      await press(test)
      await waitFor(() => expect(within(mail).getByRole("alert")).toHaveTextContent(w))
    }
  })

  it("every paused reason says what to do next; Pause sends paused true and Resume saves it again with paused false", async () => {
    const said: Record<string, RegExp> = {
      admin: /Paused by an admin/,
      auth_failed: /refused the username and password.*Change/,
      tls: /secure connection failed.*Change/,
      refused: /refused the connection.*Change/,
      unreachable: /couldn't be reached.*Change/,
      triage_off: /Triage is off for this project.*Turn triage on/,
      owner_left: /admin who connected it left.*Resume/,
      project_deleted: /project was deleted.*password/,
      something_new: /Paused\..*Resume/,
    }
    for (const [reason, words] of Object.entries(said)) {
      setup({ box: { ...BOX, paused_reason: reason } })
      await waitFor(() => expect(screen.getByTestId("triage-mail-paused").textContent).toMatch(words))
      cleanup()
    }
    const { put, path } = setup({ box: BOX })
    const mail = await section()
    await press(await within(mail).findByRole("button", { name: "Pause" }))
    await waitFor(() => expect(put).toHaveBeenLastCalledWith(path, expect.objectContaining({ paused: true, password: "", username: "support@example.com" }), { suppressErrorToast: true }))
    await press(await within(mail).findByRole("button", { name: "Resume" }))
    await waitFor(() => expect(put).toHaveBeenLastCalledWith(path, expect.objectContaining({ paused: false, password: "" }), { suppressErrorToast: true }))
    await waitFor(() => expect(screen.queryByTestId("triage-mail-paused")).toBeNull())
  })

  it("Disconnect asks first, then DELETEs and reads as not connected", async () => {
    const { del, confirm, path } = setup({ box: BOX })
    const mail = await section()
    await press(await within(mail).findByRole("button", { name: "Disconnect" }))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Disconnect the mailbox?", destructive: true }))
    await waitFor(() => expect(del).toHaveBeenCalledWith(path, { suppressErrorToast: true }))
    expect(await within(mail).findByRole("button", { name: "Connect a mailbox" })).toBeTruthy()
  })

  it("a member who may not manage reads the server's 403 words and no form", async () => {
    setup({ readFails: refusal(403, "Only the project's admins connect its mailbox.") })
    const mail = await section()
    await waitFor(() => expect(mail.textContent).toContain("Only the project's admins connect its mailbox."))
    expect(within(mail).queryAllByRole("button")).toEqual([])
    expect(within(mail).queryByRole("textbox")).toBeNull()
  })

  it("a box on screen whose re-read answers 403 (its reader is no longer an admin) shows the server's words and no box", async () => {
    const { failReads } = setup({ box: BOX })
    const mail = await section()
    await waitFor(() => expect(mail.textContent).toContain("Connected as support@example.com"))
    failReads(refusal(403, "Only the project's admins connect its mailbox."))
    await act(async () => void window.dispatchEvent(new Event("focus")))
    await waitFor(() => expect(mail.textContent).toContain("Only the project's admins connect its mailbox."))
    expect(mail.textContent).not.toContain("Connected as")
    expect(mail.textContent).not.toContain("imap.example.com")
    expect(within(mail).queryAllByRole("button")).toEqual([])
  })

  it("a password typed and then Cancelled is gone when the form opens again", async () => {
    setup()
    const mail = await section()
    await press(await within(mail).findByRole("button", { name: "Connect a mailbox" }))
    type("Password", "pw-marker-L21MWM-cancel")
    await press(footerButton("Cancel the mailbox"))
    await press(await within(mail).findByRole("button", { name: "Connect a mailbox" }))
    expect((within(mail).getByLabelText("Password") as HTMLInputElement).value).toBe("")
  })

  it("a connected_as the demo blanked (helpers/demoPrivacy.go blanks addresses for its visitor) reads Connected to <host>", async () => {
    setup({ box: { ...BOX, connected_as: "", host: "demo.invalid" } })
    const mail = await section()
    await waitFor(() => expect(mail.textContent).toContain("Connected to demo.invalid"))
    expect(mail.textContent).not.toMatch(/Connected as\s*$|Connected as \S*demo/)
  })

  it("the demo build shows no password field and no server fields, says no real mail is read, and connects the practice mailbox", async () => {
    const { put, path, post } = setup({ demo: true })
    const mail = await section()
    expect(mail.textContent).toMatch(/practice mailbox/)
    expect(mail.textContent).toMatch(/No real mail is read/)
    expect(document.querySelector('input[type="password"]')).toBeNull()
    await press(within(mail).getByRole("button", { name: "Connect the practice mailbox" }))
    expect(document.querySelector('input[type="password"]')).toBeNull()
    await waitFor(() => expect(put).toHaveBeenCalledWith(path, { host: "", port: 993, tls: "tls", username: "help@demo.invalid", password: "", folder: "INBOX", paused: false }, { suppressErrorToast: true }))
    await waitFor(() => expect(mail.textContent).toContain("Connected as help@demo.invalid"))
    expect(within(mail).queryByRole("button", { name: "Change" })).toBeNull()
    await press(within(mail).getByRole("button", { name: "Test the mailbox" }))
    await waitFor(() => expect(post).toHaveBeenCalledWith(`${path}/test`, expect.objectContaining({ username: "help@demo.invalid", password: "" }), { suppressErrorToast: true }))
  })

  it("a read that fails says so with the server's words and Try again", async () => {
    const { get, path } = setup({ readFails: refusal(503, "The server is busy. Try again.") })
    const mail = await section()
    await waitFor(() => expect(mail.textContent).toContain("The server is busy. Try again."))
    const reads = get.mock.calls.filter(([u]) => u === path).length
    await press(within(mail).getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(get.mock.calls.filter(([u]) => u === path).length).toBe(reads + 1))
  })
})

describe("offline", () => {
  let online: PropertyDescriptor | undefined
  beforeEach(() => {
    online = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine")
    Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => false })
  })
  afterEach(() => {
    if (online) Object.defineProperty(Navigator.prototype, "onLine", online)
  })
  it("sends nothing: Test, Pause, Change and Disconnect wait for the network", async () => {
    const { put, post, del } = setup({ box: BOX })
    const mail = await section()
    window.dispatchEvent(new Event("offline"))
    await waitFor(() => expect(mail.textContent).toMatch(/You're offline/))
    for (const name of ["Test the mailbox", "Pause", "Change", "Disconnect"]) expect(within(mail).getByRole("button", { name })).toBeDisabled()
    expect([put, post, del].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])
  })
})

/** Whether v holds needle anywhere a few levels down (a kept answer, a console line's arguments). */
function holds(v: unknown, needle: string, seen = new WeakSet<object>(), depth = 0): boolean {
  if (typeof v === "string") return v.includes(needle)
  if (!v || typeof v !== "object" || depth > 6 || seen.has(v)) return false
  seen.add(v)
  try {
    return Object.values(v).some((x) => holds(x, needle, seen, depth + 1))
  } catch {
    return false
  }
}

describe("the password (R1)", () => {
  it("never reaches a kept read, a URL, storage, the console, the page's cache or the page after a submit, and the field is cleared on success and on failure", async () => {
    const keptSets: unknown[][] = []
    const realSet = Map.prototype.set
    vi.spyOn(Map.prototype, "set").mockImplementation(function (this: Map<unknown, unknown>, k: unknown, v: unknown) {
      // lib/lazy/useKeptRead keeps each read's answer by its path: a string key.
      if (typeof k === "string") keptSets.push([k, v])
      return realSet.call(this, k, v)
    })
    const stored = vi.spyOn(Storage.prototype, "setItem")
    const logged = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m))
    const pushed = vi.spyOn(history, "pushState")
    const replaced = vi.spyOn(history, "replaceState")
    const { put, get, post, del, mutate, path } = setup({ saveFails: refusal(422, "The mail server refused that username and password.") })
    const mail = await section()

    // A refused save: the field is cleared, the words shown.
    await press(await within(mail).findByRole("button", { name: "Connect a mailbox" }))
    type("Mail server", "imap.example.com")
    type("Username", "support@example.com")
    type("Password", MARKER)
    await press(footerButton("Connect mailbox"))
    await waitFor(() => expect(within(mail).getByRole("alert")).toHaveTextContent("The mail server refused that username and password."))
    expect((within(mail).getByLabelText("Password") as HTMLInputElement).value).toBe("")
    // Then a save that takes: the field is gone with the form.
    type("Password", MARKER)
    await press(footerButton("Connect mailbox"))
    await waitFor(() => expect(mail.textContent).toContain("Connected as support@example.com"))
    expect(put).toHaveBeenCalledTimes(2)
    expect(put.mock.calls.every(([, body]) => (body as { password: string }).password === MARKER)).toBe(true)

    const leaks = [
      ...keptSets.filter((c) => holds(c, MARKER)).map(([k]) => `kept read ${String(k)}`),
      ...[get, put, post, del].flatMap((f) => f.mock.calls).filter((c) => holds(c[0], MARKER) || holds(c.at(-1), MARKER)).map((c) => `request url or config ${String(c[0])}`),
      ...mutate.mock.calls.filter((c) => holds(c, MARKER)).map(() => "the page's cache"),
      ...stored.mock.calls.filter((c) => holds(c, MARKER)).map(([k]) => `storage ${k}`),
      ...logged.flatMap((s) => s.mock.calls).filter((c) => holds(c, MARKER)).map(() => "console"),
      ...[...pushed.mock.calls, ...replaced.mock.calls].filter((c) => holds(c, MARKER)).map(() => "history"),
      ...(holds(location.href, MARKER) ? ["url"] : []),
      ...(document.body.innerHTML.includes(MARKER) ? ["page markup"] : []),
      ...[...document.querySelectorAll("input")].filter((i) => i.value.includes(MARKER)).map((i) => `input ${i.name || i.id}`),
    ]
    expect(leaks).toEqual([])
    expect(path).toMatch(/\/triage\/mailbox$/)
  })
})
