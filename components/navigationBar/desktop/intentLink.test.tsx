import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { readFileSync } from "fs"

const prefetched: string[] = []
vi.mock("@/lib/docPrefetch", () => ({ prefetchDoc: (id: string) => prefetched.push(id) }))
const inboxReads = vi.hoisted(() => ({ n: 0 }))
vi.mock("@/lib/activity/inboxPrefetch", () => ({ prefetchInboxPage: () => void inboxReads.n++ }))
vi.mock("next/link", () => ({
  default: ({ prefetch, children, ...rest }: Record<string, unknown> & { children?: React.ReactNode }) => (
    <a data-next-prefetch={String(prefetch)} {...(rest as object)}>{children}</a>
  ),
}))

import { DOC_INTENT_MS, IntentLink, docIdOfHref, loadWarmCode, warmPlaceNow } from "@/components/navigationBar/desktop/IntentLink"

const DOC = "0b7f1c2e-1111-4a2b-9c3d-123456789abc"
const flush = () => act(async () => { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)) })

beforeEach(() => {
  prefetched.length = 0
  inboxReads.n = 0
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("a link to a doc prefetches the doc on intent", () => {
  it("knows a doc's link from any other place's", () => {
    expect(docIdOfHref(`/app/doc/${DOC}`)).toBe(DOC)
    expect(docIdOfHref(`/app/doc/${DOC}?new=1`)).toBe(DOC)
    expect(docIdOfHref(`https://onecamp.example/app/doc/${DOC}/comment`)).toBe(DOC)
    expect(docIdOfHref({ pathname: `/app/doc/${DOC}` })).toBe(DOC)
    expect(docIdOfHref("/app/doc")).toBeNull()
    expect(docIdOfHref("/app/docs/x")).toBeNull()
    expect(docIdOfHref("/app/channel/abc")).toBeNull()
  })

  it("after the pointer rests on it, not when it only passes", async () => {
    const { getByText } = render(<IntentLink href={`/app/doc/${DOC}`}>Q4 launch plan</IntentLink>)
    const a = getByText("Q4 launch plan")
    fireEvent.pointerEnter(a)
    fireEvent.pointerLeave(a)
    await act(async () => { vi.advanceTimersByTime(DOC_INTENT_MS * 2) })
    await flush()
    expect(prefetched).toEqual([])
    fireEvent.pointerEnter(a)
    await act(async () => { vi.advanceTimersByTime(DOC_INTENT_MS) })
    await flush()
    expect(prefetched).toEqual([DOC])
    // The route's code is wanted too, as for any sidebar link.
    expect(a.getAttribute("data-prefetch")).toBe("intent")
  })

  it("at once on a focus, a touch or the press itself", async () => {
    for (const fire of [fireEvent.focus, fireEvent.touchStart, fireEvent.pointerDown]) {
      prefetched.length = 0
      const { getByText, unmount } = render(<IntentLink href={`/app/doc/${DOC}`}>Doc</IntentLink>)
      fire(getByText("Doc"))
      await flush()
      expect(prefetched).toEqual([DOC])
      unmount()
    }
  })

  it("never for a link to anywhere else", async () => {
    const { getByText } = render(<IntentLink href="/app/channel/abc">Design</IntentLink>)
    const a = getByText("Design")
    fireEvent.pointerEnter(a)
    fireEvent.focus(a)
    fireEvent.pointerDown(a)
    await act(async () => { vi.advanceTimersByTime(DOC_INTENT_MS * 2) })
    await flush()
    expect(prefetched).toEqual([])
    expect(inboxReads.n).toBe(0)
  })

  it("loads the prefetch code only on intent: the sidebar never carries Yjs", () => {
    const src = readFileSync("components/navigationBar/desktop/IntentLink.tsx", "utf8")
    expect(src).toMatch(/import\("@\/lib\/docPrefetch"\)/)
    expect(src).not.toMatch(/^\s*import[^;]*from\s+["']@\/lib\/(docPrefetch|collabSession|collabSocket)["']/m)
    // The Inbox's read and the feed's keys too (fluid-02: +950 B gzip on every route while imported).
    expect(src).toMatch(/import\("@\/lib\/activity\/inboxPrefetch"\)/)
    expect(src).not.toMatch(/^\s*import[^;]*from\s+["']@\/lib\/activity\//m)
  })
})

// fluid-02: the Inbox asked for its first page only once its code had run, so
// on a computer the open waited a round trip after the click (271 ms, 160 of
// them the read). Its page now goes with its code, on intent.
describe("the link to the Inbox reads its first page with its code", () => {
  it("as the pointer comes over the link, with no rest: the route's code is fetched then too", async () => {
    const { getByText } = render(<IntentLink href="/app/inbox">Inbox</IntentLink>)
    const a = getByText("Inbox")
    fireEvent.pointerEnter(a)
    await flush()
    expect(inboxReads.n).toBe(1)
    expect(a.getAttribute("data-prefetch")).toBe("intent")
    expect(prefetched).toEqual([])
  })

  it("on a focus, a touch or the press too (the read keeps one out at a time)", async () => {
    for (const fire of [fireEvent.focus, fireEvent.touchStart, fireEvent.pointerDown]) {
      inboxReads.n = 0
      const { getByText, unmount } = render(<IntentLink href="/app/inbox?tab=mentions">Inbox</IntentLink>)
      fire(getByText("Inbox"))
      await flush()
      expect(inboxReads.n).toBe(1)
      unmount()
    }
  })

  it("a phone's tab warms the place it opens at once; a place with nothing to warm does nothing", async () => {
    warmPlaceNow("/app/inbox")
    await flush()
    expect(inboxReads.n).toBe(1)
    warmPlaceNow("/app/channel")
    warmPlaceNow("/app/inboxes")
    await flush()
    expect(inboxReads.n).toBe(1)
    warmPlaceNow(`/app/doc/${DOC}`)
    await flush()
    expect(prefetched).toEqual([DOC])
  })

  // fluid-02: the phone's tab bar loads the Inbox's code while idle, so the
  // touch's read leaves at once; the read itself still waits for the touch.
  it("loads a place's warm code with no read, and nothing for a doc or a place with nothing to warm", async () => {
    loadWarmCode("/app/inbox")
    loadWarmCode(`/app/doc/${DOC}`)
    loadWarmCode("/app/channel")
    await flush()
    expect(inboxReads.n).toBe(0)
    expect(prefetched).toEqual([])
    const src = readFileSync("components/navigationBar/desktop/IntentLink.tsx", "utf8")
    expect(src).toMatch(/export function loadWarmCode[^]*?import\("@\/lib\/activity\/inboxPrefetch"\)\.catch/)
  })
})
