import { afterEach, describe, expect, it, vi } from "vitest"
import { ASK_MS, EYEBROW, forgetHostingForTest, hostingOf } from "./linkPreview"

// UX-REVIEW 7 Dec A32: a shared link's card said "Self-hosted … on your
// server" for every workspace, a OneCamp Cloud one's too. It says where the
// workspace runs as the server says it, and nothing when no answer comes in
// time: the card is never held up by the server.

const API = "https://api.example.test/"
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  forgetHostingForTest()
})

describe("a shared link's card", () => {
  it("says Cloud, Self-hosted or the demo as the server says, and keeps the answer", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ hosting: "cloud" })))
    vi.stubGlobal("fetch", fetch)
    expect(await hostingOf(API, 0)).toBe("cloud")
    expect(fetch).toHaveBeenCalledWith(`${API}auth/providers`, expect.objectContaining({ credentials: "omit" }))
    expect(EYEBROW.cloud).toBe("OneCamp Cloud")
    expect(EYEBROW.self).toBe("Self-hosted")
    expect(await hostingOf(API, 30 * 60 * 1000)).toBe("cloud")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("keeps the answer for an hour, then asks again", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ hosting: "self" })))
    vi.stubGlobal("fetch", fetch)
    expect(await hostingOf(API, 0)).toBe("self")
    expect(await hostingOf(API, 60 * 60 * 1000 - 1)).toBe("self")
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(await hostingOf(API, 60 * 60 * 1000 + 1)).toBe("self")
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("says nothing of where it runs when the server doesn't answer in time, and asks again next time", async () => {
    vi.useFakeTimers()
    // A server that never answers, and ignores the abort.
    const fetch = vi.fn(() => new Promise<Response>(() => {}))
    vi.stubGlobal("fetch", fetch)
    const asked = hostingOf(API, 0)
    await vi.advanceTimersByTimeAsync(ASK_MS)
    expect(await asked).toBeNull()
    const again = hostingOf(API, 1)
    await vi.advanceTimersByTimeAsync(ASK_MS)
    await again
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("says nothing for an answer it doesn't know, a failure or no server address", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ hosting: "somewhere" }))))
    expect(await hostingOf(API, 0)).toBeNull()
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })))
    expect(await hostingOf(API, 0)).toBeNull()
    expect(await hostingOf(undefined, 0)).toBeNull()
  })
})
