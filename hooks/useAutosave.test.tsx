import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { useAutosave, type Autosave } from "@/hooks/useAutosave"
import { wasSaid } from "@/lib/http/writeSaid"

// A field saved as it is typed says Saved only once the server has it, keeps
// a failed save waiting to be sent again, and sends one save at a time.

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** A request the test answers: ok() or fail(). */
function deferred() {
  let ok = () => {}
  let fail: (error: unknown) => void = () => {}
  const promise = new Promise<void>((res, rej) => {
    ok = () => res()
    fail = rej
  })
  return { promise, ok, fail }
}

function Field({ save, saved, id, out }: { save: (v: string) => Promise<unknown>; saved: string; id: string; out: { now?: Autosave<string> } }) {
  out.now = useAutosave({ save, saved, delay: 500, key: id })
  return null
}

function field(save: (v: string) => Promise<unknown>, saved = "", id = "a") {
  const out: { now?: Autosave<string> } = {}
  const view = render(<Field save={save} saved={saved} id={id} out={out} />)
  return {
    view,
    get: () => out.now!,
    rerender: (s = save, sv = saved, next = id) => view.rerender(<Field save={s} saved={sv} id={next} out={out} />),
  }
}

const settle = () => act(async () => {})

describe("useAutosave", () => {
  it("sends the last edit once, after the typing stops, and nothing per keystroke", () => {
    const save = vi.fn(() => Promise.resolve())
    const f = field(save)
    act(() => {
      for (const v of ["F", "Fi", "Fix"]) {
        f.get().edit(v)
        vi.advanceTimersByTime(300)
      }
    })
    expect(save).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(200))
    expect(save.mock.calls).toEqual([["Fix"]])
  })

  it("says Saving while the request goes and Saved only once the server has it", async () => {
    const req = deferred()
    const f = field(() => req.promise)
    act(() => {
      f.get().edit("Fix the bug")
      f.get().flush()
    })
    expect(f.get().status.state).toBe("saving")
    await settle()
    expect(f.get().status.state).toBe("saving")
    req.ok()
    await settle()
    expect(f.get().status.state).toBe("saved")
    act(() => void vi.advanceTimersByTime(2000))
    expect(f.get().status.state).toBe("idle")
  })

  it("keeps a failed save waiting, says why, and sends it again on the next flush", async () => {
    const save = vi.fn().mockRejectedValueOnce({ response: { status: 500, data: { msg: "The database is busy" } } }).mockResolvedValue({})
    const f = field(save)
    act(() => {
      f.get().edit("Plan")
      f.get().flush()
    })
    await settle()
    expect(f.get().status).toMatchObject({ state: "error", failures: 1 })
    expect(f.get().status.error).toBeTruthy()
    act(() => f.get().flush())
    await settle()
    expect(save.mock.calls).toEqual([["Plan"], ["Plan"]])
    expect(f.get().status.state).toBe("saved")
    // Saved now: the same text again is nothing to send.
    act(() => {
      f.get().edit("Plan")
      f.get().flush()
    })
    expect(save).toHaveBeenCalledTimes(2)
  })

  it("sends one save at a time: a flush while one goes queues the latest, sent after it", async () => {
    const first = deferred()
    let inFlight = 0
    let most = 0
    const save = vi.fn(() => {
      inFlight++
      most = Math.max(most, inFlight)
      const p = save.mock.calls.length === 1 ? first.promise : Promise.resolve()
      return p.finally(() => inFlight--)
    })
    const f = field(save)
    act(() => {
      f.get().edit("A")
      f.get().flush()
      f.get().edit("AB")
      f.get().flush()
      f.get().edit("ABC")
      f.get().flush()
    })
    expect(save.mock.calls).toEqual([["A"]])
    first.ok()
    await settle()
    await settle()
    expect(save.mock.calls).toEqual([["A"], ["ABC"]])
    expect(most).toBe(1)
    expect(f.get().status.state).toBe("saved")
  })

  it("sends nothing for the text the server already has, and an edit back to it clears a failure", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({})
    const f = field(save, "Launch plan")
    act(() => {
      f.get().edit("Launch plan")
      f.get().flush()
    })
    expect(save).not.toHaveBeenCalled()
    act(() => {
      f.get().edit("Launch plans")
      f.get().flush()
    })
    await settle()
    expect(f.get().status.state).toBe("error")
    act(() => {
      f.get().edit("Launch plan")
      f.get().flush()
    })
    expect(f.get().status.state).toBe("idle")
    expect(save).toHaveBeenCalledTimes(1)
  })

  it("sends what waits for a task when the field moves to another, with that task's save", () => {
    const saveA = vi.fn(() => Promise.resolve())
    const saveB = vi.fn(() => Promise.resolve())
    const f = field(saveA, "", "a")
    act(() => f.get().edit("Half a thought"))
    f.rerender(saveB, "", "b")
    expect(saveA.mock.calls).toEqual([["Half a thought"]])
    expect(saveB).not.toHaveBeenCalled()
    expect(f.get().status.state).toBe("idle")
  })

  // CODE-REVIEWER-889 (4): what a failed save may keep. Never over a newer
  // edit not yet sent (mutant W1: the last edit lost), and never once a newer
  // one waits to be sent (mutant W2: the stale text sent again after it,
  // landing last).
  it("keeps the newer edit, not the older save that failed under it", async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const f = field(save)
    act(() => {
      f.get().edit("A")
      f.get().flush()
      f.get().edit("AB")
    })
    expect(save.mock.calls).toEqual([["A"]])
    first.fail(new Error("offline"))
    await settle()
    expect(f.get().status.state).toBe("error")
    act(() => f.get().flush())
    await settle()
    expect(save.mock.calls).toEqual([["A"], ["AB"]])
    expect(f.get().status.state).toBe("saved")
  })

  it("drops an older save that failed while a newer one waited: the newer lands last", async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const f = field(save)
    act(() => {
      f.get().edit("A")
      f.get().flush()
      f.get().edit("AB")
      f.get().flush()
    })
    expect(save.mock.calls).toEqual([["A"]])
    first.fail(new Error("offline"))
    await settle()
    await settle()
    expect(save.mock.calls).toEqual([["A"], ["AB"]])
    expect(f.get().status.state).toBe("saved")
    act(() => f.get().flush())
    await settle()
    expect(save.mock.calls, "nothing is sent after the newer text").toEqual([["A"], ["AB"]])
    expect(f.get().status.state).toBe("saved")
  })

  // An old task's late answer is that task's: it never moves the baseline of
  // the task the field shows now (mutant W3), so the same words typed there
  // are still sent.
  it("never takes an old task's late answer for the new task's text", async () => {
    const first = deferred()
    const saveA = vi.fn(() => first.promise)
    const saveB = vi.fn(() => Promise.resolve())
    const f = field(saveA, "", "a")
    act(() => f.get().edit("Same words"))
    f.rerender(saveB, "", "b")
    expect(saveA.mock.calls).toEqual([["Same words"]])
    first.ok()
    await settle()
    act(() => {
      f.get().edit("Same words")
      f.get().flush()
    })
    await settle()
    expect(saveB.mock.calls).toEqual([["Same words"]])
  })

  // HOUSE-1 (9 Dec): the field's tick says a refusal while the field is there, so it claims it (V-397: the shared
  // toast stays out); one refused once the field has gone or moved to another task is left to the toast, its
  // only word. A task's title went quiet instead, and its rename refused after the panel closed was said nowhere.
  it("claims a refusal while its field is there to say it, and leaves one to the toast once it has gone", async () => {
    const reqs: ReturnType<typeof deferred>[] = []
    const save = vi.fn(() => {
      reqs.push(deferred())
      return reqs.at(-1)!.promise
    })
    const refused = () => ({ response: { status: 500, data: { msg: "Couldn't rename the task" } } })
    const said = [refused(), refused(), refused()]
    // On screen: claimed, and said under the field.
    const f = field(save)
    act(() => {
      f.get().edit("Here")
      f.get().flush()
    })
    reqs[0].fail(said[0])
    await settle()
    expect(f.get().status.state).toBe("error")
    expect(wasSaid(said[0])).toBe(true)
    // Moved to another task while it went: not this field's to say.
    act(() => {
      f.get().edit("Moved")
      f.get().flush()
    })
    f.rerender(save, "", "b")
    reqs[1].fail(said[1])
    await settle()
    expect(wasSaid(said[1])).toBe(false)
    // Closed while it went.
    const g = field(save, "", "c")
    act(() => {
      g.get().edit("Closing")
      g.get().flush()
    })
    g.view.unmount()
    reqs[2].fail(said[2])
    await settle()
    expect(wasSaid(said[2])).toBe(false)
  })

  it("sends what waits when the field goes", () => {
    const save = vi.fn(() => Promise.resolve())
    const f = field(save)
    act(() => f.get().edit("Closing now"))
    f.view.unmount()
    expect(save.mock.calls).toEqual([["Closing now"]])
  })
  // UXA2-2, MAIN's ruling (8 Dec): Escape on a task's title puts back the name as last saved. The field asks
  // restore(): what waits is dropped unsent, and the text the server last took comes back to be shown.
  it("restore drops the edit waiting, sends nothing, and gives back the text as last saved", async () => {
    const save = vi.fn(() => Promise.resolve())
    const f = field(save, "Launch plan")
    act(() => {
      f.get().edit("Launch plan v2")
      f.get().flush()
    })
    await settle()
    expect(f.get().status.state).toBe("saved")
    let back = ""
    act(() => {
      f.get().edit("Launch plan v2, but")
      back = f.get().restore()
    })
    expect(back, "the last save, not the name the field was given").toBe("Launch plan v2")
    act(() => void vi.advanceTimersByTime(2000))
    act(() => f.get().flush())
    await settle()
    expect(save.mock.calls).toEqual([["Launch plan v2"]])
  })

  it("restore after a refused save leaves nothing unsaved: its Not saved goes, and no flush sends it", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({})
    const f = field(save, "Launch plan")
    act(() => {
      f.get().edit("Launch plans")
      f.get().flush()
    })
    await settle()
    expect(f.get().status.state).toBe("error")
    let back = ""
    act(() => void (back = f.get().restore()))
    expect(back).toBe("Launch plan")
    expect(f.get().status.state).toBe("idle")
    act(() => f.get().flush())
    await settle()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it("restore while a save goes sends the saved text after it, so the server ends where the field does", async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const f = field(save, "Launch plan")
    act(() => {
      f.get().edit("Launch plan v2")
      f.get().flush()
    })
    let back = ""
    act(() => void (back = f.get().restore()))
    expect(back).toBe("Launch plan")
    first.ok()
    await settle()
    await settle()
    expect(save.mock.calls).toEqual([["Launch plan v2"], ["Launch plan"]])
    expect(f.get().status.state).toBe("saved")
  })

  it("restore while a save goes that is refused sends nothing more: the server kept the saved text", async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const f = field(save, "Launch plan")
    act(() => {
      f.get().edit("Launch plan v2")
      f.get().flush()
    })
    act(() => void f.get().restore())
    first.fail(new Error("offline"))
    await settle()
    await settle()
    expect(save.mock.calls).toEqual([["Launch plan v2"]])
    expect(f.get().status.state).toBe("idle")
    act(() => f.get().flush())
    await settle()
    expect(save).toHaveBeenCalledTimes(1)
  })

  // CODE-REVIEWER-900 (R1 on uxa8, mutant R1): an edit already queued behind the save going (a Retry, or the
  // debounce firing while a slow save goes) is dropped by restore too. Kept, the undone text reached the server and
  // teammates' lists before the saved name followed it.
  it("restore drops an edit queued behind the save going: the undone text is never sent", async () => {
    const first = deferred()
    const save = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const f = field(save, "Launch plan")
    act(() => {
      f.get().edit("Launch plan v2")
      f.get().flush()
    })
    act(() => {
      f.get().edit("Launch plan v3")
      f.get().flush()
    })
    let back = ""
    act(() => void (back = f.get().restore()))
    expect(back).toBe("Launch plan")
    first.ok()
    await settle()
    await settle()
    await settle()
    expect(save.mock.calls).toEqual([["Launch plan v2"], ["Launch plan"]])
  })

  // CODE-REVIEWER-900 (mutant R3): restore undoes this field's edit only. The panel moved from task A to task B
  // while A's save went, so A's next edit waits behind it; Escape on B's title keeps that rename, on A.
  it("restore keeps another task's rename waiting behind the save going: it still lands on its own task", async () => {
    const first = deferred()
    const sentA = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const sentB = vi.fn(() => Promise.resolve())
    const f = field(sentA, "Task A", "a")
    act(() => {
      f.get().edit("Task A v2")
      f.get().flush()
    })
    act(() => f.get().edit("Task A v3"))
    // The panel moves to task B: A's edit waiting goes behind A's save going.
    f.rerender(sentB, "Task B", "b")
    act(() => f.get().edit("Task B v2"))
    act(() => void f.get().restore())
    first.ok()
    await settle()
    await settle()
    await settle()
    expect(sentA.mock.calls).toEqual([["Task A v2"], ["Task A v3"]])
    expect(sentB).not.toHaveBeenCalled()
  })

  // CODE-REVIEWER-900's O2 (pre-existing): a queued edit back to what the server just took is skipped, and the
  // skip returned without sending what was queued behind it. The panel went A -> B -> A within one request: B's
  // rename waited, unsent, until some later flush.
  it("skips a queued edit the server already holds and still sends the next one queued", async () => {
    const first = deferred()
    const sentA = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue({})
    const sentB = vi.fn(() => Promise.resolve())
    const f = field(sentA, "Task A", "a")
    act(() => {
      f.get().edit("Task A v2")
      f.get().flush()
    })
    // Typed on, then back to what is going: queued behind it as the panel moves to B.
    act(() => f.get().edit("Task A v2"))
    f.rerender(sentB, "Task B", "b")
    act(() => f.get().edit("Task B v2"))
    f.rerender(sentA, "Task A", "a")
    first.ok()
    await settle()
    await settle()
    await settle()
    expect(sentA.mock.calls, "A's queued edit is what the server just took: skipped").toEqual([["Task A v2"]])
    expect(sentB.mock.calls, "B's rename, queued behind it, is sent").toEqual([["Task B v2"]])
  })
})
