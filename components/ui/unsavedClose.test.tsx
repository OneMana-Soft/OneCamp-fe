import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react"
import * as React from "react"
import { unsavedWhat } from "@/lib/unsavedChanges"

// UX review A19: work nothing keeps was lost on a close. useUnsavedClose is
// the one way a dialog or sheet asks first: while something is unsaved it is
// marked so (a link out asks too), and its close asks in the house's words.
// The clip recorder is its first user here: a clip being recorded, or
// recorded and not attached, was dropped by an outside click, Escape or a swipe.

type Opts = { title: string; description: string; confirmText?: string; cancelText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked } = vi.hoisted(() => ({ asked: [] as Opts[] }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/hooks/useClientConfig", () => ({ useClientConfig: () => ({ upload_limit_bytes: 100 * 1024 * 1024, upload_limit_mb: 100 }) }))

const { useUnsavedClose } = await import("./unsavedClose")
const { ClipRecorder } = await import("@/components/clips/ClipRecorder")

afterEach(() => {
  cleanup()
  asked.length = 0
})

describe("useUnsavedClose", () => {
  it("marks the work unsaved while it is, and asks before a close drops it", () => {
    const { result, rerender, unmount } = renderHook(({ what }: { what: string | null }) => useUnsavedClose(what), { initialProps: { what: null as string | null } })
    const close = vi.fn()
    result.current(close)
    expect(close).toHaveBeenCalledTimes(1)
    expect(asked).toEqual([])
    expect(unsavedWhat()).toBeNull()

    rerender({ what: "changes to this form" })
    expect(unsavedWhat()).toBe("changes to this form")
    result.current(close)
    expect(close).toHaveBeenCalledTimes(1)
    // Words that hold for a Back as for a close (DESIGN-REVIEWER-4): the house's discard ask.
    expect(asked[0]).toMatchObject({
      title: "Discard your unsaved changes to this form?",
      description: "There's no other copy.",
      confirmText: "Discard",
      cancelText: "Keep editing",
      destructive: true,
    })
    asked[0].onConfirm()
    expect(close).toHaveBeenCalledTimes(2)
    unmount()
    expect(unsavedWhat()).toBeNull()
  })

  // CR-893: a reload or the tab's close dropped the work with no ask. While it is
  // unsaved the browser asks, as SaveBar's does; once it isn't, it doesn't.
  it("has the browser ask before a reload or the tab's close drops it", () => {
    const unload = () => {
      const e = new Event("beforeunload", { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }
    const { rerender, unmount } = renderHook(({ what }: { what: string | null }) => useUnsavedClose(what), { initialProps: { what: "clip" as string | null } })
    expect(unload()).toBe(true)
    rerender({ what: null })
    expect(unload()).toBe(false)
    rerender({ what: "clip" })
    unmount()
    expect(unload()).toBe(false)
  })
})

class FakeRecorder {
  static isTypeSupported = () => true
  state: "inactive" | "recording" | "paused" = "inactive"
  mimeType = "audio/webm"
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() {
    this.state = "recording"
  }
  pause() {
    this.state = "paused"
  }
  resume() {
    this.state = "recording"
  }
  stop() {
    this.state = "inactive"
    this.onstop?.()
  }
}

describe("the clip recorder's close", () => {
  it("asks while a clip is being recorded, and closes only on yes", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder)
    const stream = { getTracks: () => [], getVideoTracks: () => [] }
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn(async () => stream) }, configurable: true })
    const onOpenChange = vi.fn()
    render(<ClipRecorder open onOpenChange={onOpenChange} onAttach={vi.fn()} />)
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(asked).toEqual([])
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    onOpenChange.mockClear()

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start recording" })))
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Discard your unsaved clip?", description: "There's no other copy." })
    expect(unsavedWhat()).toBe("clip")
    asked[0].onConfirm()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    vi.unstubAllGlobals()
  })

  // CR-893: a clip recorded and not attached is the main case: it asks too, and
  // Attach clip, which keeps it, closes with no ask and leaves nothing unsaved.
  it("asks over a finished clip not attached, and Attach clip closes with no ask", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder)
    const urls = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
    Object.assign(URL, { createObjectURL: () => "blob:clip", revokeObjectURL: () => {} })
    const stream = { getTracks: () => [], getVideoTracks: () => [] }
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn(async () => stream) }, configurable: true })
    const onAttach = vi.fn()
    const closed = vi.fn()
    // Its caller's open, as the composer holds it: a close unmounts nothing, it closes.
    function Host() {
      const [open, setOpen] = React.useState(true)
      return (
        <ClipRecorder
          open={open}
          onOpenChange={(o) => {
            if (!o) closed()
            setOpen(o)
          }}
          onAttach={onAttach}
        />
      )
    }
    render(<Host />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start recording" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop" })))
    expect(screen.getByRole("button", { name: "Attach clip" })).toBeTruthy()
    expect(unsavedWhat()).toBe("clip")
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(closed).not.toHaveBeenCalled()
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ title: "Discard your unsaved clip?", cancelText: "Keep editing" })

    // Unanswered (Keep editing), the recorder stays; Attach clip keeps the clip and closes, asking nothing more.
    fireEvent.click(screen.getByRole("button", { name: "Attach clip" }))
    expect(onAttach).toHaveBeenCalledTimes(1)
    expect(closed).toHaveBeenCalledTimes(1)
    expect(asked).toHaveLength(1)
    expect(unsavedWhat()).toBeNull()
    Object.assign(URL, urls)
    vi.unstubAllGlobals()
  })

  it("Discard over a finished clip closes it, attaching nothing", async () => {
    vi.stubGlobal("MediaRecorder", FakeRecorder)
    const urls = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL }
    Object.assign(URL, { createObjectURL: () => "blob:clip", revokeObjectURL: () => {} })
    const stream = { getTracks: () => [], getVideoTracks: () => [] }
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn(async () => stream) }, configurable: true })
    const onAttach = vi.fn()
    const onOpenChange = vi.fn()
    render(<ClipRecorder open onOpenChange={onOpenChange} onAttach={onAttach} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start recording" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop" })))
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
    expect(onOpenChange).not.toHaveBeenCalled()
    asked[0].onConfirm()
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onAttach).not.toHaveBeenCalled()
    Object.assign(URL, urls)
    vi.unstubAllGlobals()
  })
})
