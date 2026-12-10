import { beforeEach, describe, expect, it, vi } from "vitest"

// The keys' chunk lands only when the test opens the gate, so the presses that
// come before it are the ones onCommandKeys holds (linear-27).
const gate = vi.hoisted(() => {
  const g = { wait: Promise.resolve(), open: () => {} }
  return {
    g,
    arm() {
      g.wait = new Promise<void>((resolve) => (g.open = resolve))
    },
  }
})

vi.mock("@/lib/work/listCommands", async () => {
  await gate.g.wait
  return { landed: true }
})

type WorkCode = typeof import("@/lib/work/workCode")

let code: WorkCode
const press = (key: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
const land = async () => {
  gate.g.open()
  // onCommandKeys' own thens on the fetch were queued before this one, so they have handed over by the time it resumes.
  await code.loadListCommands()
}

beforeEach(async () => {
  // Every test starts before the chunk has landed: a fresh workCode, and a fresh listCommands behind a shut gate.
  vi.resetModules()
  gate.arm()
  code = await import("@/lib/work/workCode")
})

describe("onCommandKeys holds the presses that come before the keys' chunk", () => {
  it("hands each held press over once, in the order it came, and answers later ones at once", async () => {
    const seen: string[] = []
    const stop = code.onCommandKeys(window, (c, e) => {
      expect(c).toMatchObject({ landed: true })
      seen.push(e.key)
    })
    press("x")
    press("m")
    press("b")
    expect(seen).toEqual([])
    await land()
    expect(seen).toEqual(["x", "m", "b"])
    // Every held press asked for the chunk; its later thens find nothing left to hand over.
    await code.loadListCommands()
    expect(seen).toEqual(["x", "m", "b"])
    press("c")
    expect(seen).toEqual(["x", "m", "b", "c"])
    stop()
  })

  it("drops what's held at an Esc before the chunk lands; a press after the Esc is still held", async () => {
    const seen: string[] = []
    const stop = code.onCommandKeys(window, (_c, e) => seen.push(e.key))
    press("x")
    press("m")
    press("Escape")
    press("b")
    await land()
    expect(seen).toEqual(["b"])
    stop()
  })

  it("holds the first 16 presses of a longer burst and drops the rest", async () => {
    const seen: string[] = []
    const stop = code.onCommandKeys(window, (_c, e) => seen.push(e.key))
    const burst = Array.from({ length: 20 }, (_, i) => `k${i}`)
    for (const key of burst) press(key)
    await land()
    // The 17th to the 20th were never held, so they're never answered: a burst, never a page's worth.
    expect(seen).toEqual(burst.slice(0, 16))
    press("after")
    expect(seen.at(-1)).toBe("after")
    stop()
  })

  it("lets `early` answer a press at once until one is held; after that the rest wait behind it", async () => {
    const seen: string[] = []
    const early: string[] = []
    const stop = code.onCommandKeys(
      window,
      (_c, e) => seen.push(e.key),
      (e) => e.key.startsWith("Arrow") && (early.push(e.key), true),
    )
    press("ArrowDown")
    press("x")
    press("ArrowUp")
    expect(early).toEqual(["ArrowDown"])
    await land()
    expect(seen).toEqual(["x", "ArrowUp"])
    stop()
  })

  it("hands nothing over once unbound before the chunk lands", async () => {
    const seen: string[] = []
    const stop = code.onCommandKeys(window, (_c, e) => seen.push(e.key))
    press("x")
    stop()
    await land()
    press("m")
    expect(seen).toEqual([])
  })
})
