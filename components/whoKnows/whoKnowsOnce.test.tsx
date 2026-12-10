import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { SWRConfig } from "swr"

// fluid-13: the search page sends what is typed while it's typed, so the words
// it shows change many times on the way to the text a person stops on. Who
// knows (GET /people/who-knows) asks once per settled text: not for each text
// on the way, not for the next text an answer landing sends, and not again
// when its own answer or the search's lands. Through the real slot, strip and
// useFetch, with only axios answered, each request is counted as it leaves.

vi.mock("@/components/whoKnows/WhoKnowsList", () => ({
  WhoKnowsPersonRow: ({ person }: { person: { name: string } }) => <span>{person.name}</span>,
  YouAreHidden: () => null,
}))
vi.mock("@/components/workGraph/GraphRow", () => ({ useRovingRows: () => undefined }))

const asked: string[] = []
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string) => {
      asked.push(url)
      const q = new URL(url, "http://x").searchParams.get("q")
      return Promise.resolve({ data: { data: { query: q, people: [{ id: "u1", name: `Sam on ${q}` }], you_hidden: false } } })
    },
  },
}))

const { WhoKnowsSlot, WHO_KNOWS_SETTLE_MS } = await import("@/components/whoKnows/WhoKnowsSlot")

const wrapper = ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))
const askedFor = () => asked.filter((u) => u.startsWith("/people/who-knows?")).map((u) => new URL(u, "http://x").searchParams.get("q"))
// A person's pace: each key well inside the settle time, and past the search's send floor.
const typeOn = async (rerender: (ui: ReactNode) => void, texts: string[]) => {
  for (const t of texts) {
    rerender(<WhoKnowsSlot words={t} />)
    await wait(120)
  }
}

afterEach(() => {
  cleanup()
  asked.length = 0
})

describe("Who knows asks once per settled text", () => {
  it("typed from an empty box: asks for the words typing stopped on, once, and holds its place meanwhile", async () => {
    const { rerender } = render(<WhoKnowsSlot words="" />, { wrapper })
    await typeOn(rerender, ["la", "lau", "laun", "launc", "launch"])
    expect(askedFor()).toEqual([])
    expect(screen.getByRole("region", { name: "Who knows about “launch”" })).toBeTruthy()
    expect(await screen.findByText("Sam on launch", {}, { timeout: WHO_KNOWS_SETTLE_MS + 1000 })).toBeTruthy()
    // The search's answer landing draws the page, and the slot, with the same words.
    rerender(<WhoKnowsSlot words="launch" />)
    await wait(WHO_KNOWS_SETTLE_MS + 100)
    expect(askedFor()).toEqual(["launch"])
  })

  it("typed on from settled words: asks once more, for the longer words alone", async () => {
    const { rerender } = render(<WhoKnowsSlot words="launch" />, { wrapper })
    expect(await screen.findByText("Sam on launch")).toBeTruthy()
    await typeOn(rerender, ["launch p", "launch pl", "launch pla", "launch plan"])
    await wait(WHO_KNOWS_SETTLE_MS + 100)
    expect(await screen.findByText("Sam on launch plan")).toBeTruthy()
    expect(askedFor()).toEqual(["launch", "launch plan"])
  })

  it("asks at once for the words it opens with (a search opened by its address)", async () => {
    render(<WhoKnowsSlot words="budget" />, { wrapper })
    await wait(100)
    expect(askedFor()).toEqual(["budget"])
  })

  it("asks nothing for words cleared before they settled", async () => {
    const { rerender } = render(<WhoKnowsSlot words="" />, { wrapper })
    await typeOn(rerender, ["bu", "bud", "bu", ""])
    await wait(WHO_KNOWS_SETTLE_MS + 100)
    expect(askedFor()).toEqual([])
    expect(document.querySelector("[data-who-knows-strip]")).toBeNull()
  })
})
