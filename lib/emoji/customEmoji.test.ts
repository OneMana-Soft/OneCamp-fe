import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { CustomEmoji, Get } from "@/lib/emoji/customEmoji"
import { fakePictures } from "@/lib/testing/fakePictures"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// The workspace's own emoji (chat B25b): one catalogue a page, by name and
// alias; `:` suggestions from it; and a message's `:name:` of a live one
// drawn with its picture while the words stay the text.

const parrot: CustomEmoji = { id: "e1", name: "partyparrot", aliases: ["birb"], created_by: "u1", created_at: "2026-12-07T00:00:00Z", mine: true }
const shipit: CustomEmoji = { id: "e2", name: "shipit", aliases: [], created_by: "u2", created_at: "2026-12-07T00:00:00Z", mine: false }

async function fresh() {
  vi.resetModules()
  return import("@/lib/emoji/customEmoji")
}

afterEach(() => vi.restoreAllMocks())

describe("the custom emoji catalogue", () => {
  it("knows each emoji by its name and its aliases, a name before another's alias", async () => {
    const m = await fresh()
    const c = m.catalogueOf([parrot, { ...shipit, aliases: ["partyparrot", "ship"] }], true)
    expect(c.byName.get("birb")?.name).toBe("partyparrot")
    expect(c.byName.get("partyparrot")?.name).toBe("partyparrot")
    expect(c.byName.get("ship")?.name).toBe("shipit")
    expect(c.mayAdd).toBe(true)
  })

  it("is read once a page, again only when asked fresh, and a failed read is tried again", async () => {
    const m = await fresh()
    const get = vi.fn<Get>().mockRejectedValueOnce(new Error("down")).mockResolvedValue({ data: { data: [parrot], may_add: false } })
    expect((await m.catalogue(get)).list).toEqual([])
    expect(m.known()).toBeNull()
    const seen: number[] = []
    const stop = m.listen((c) => seen.push(c.list.length))
    expect((await m.catalogue(get)).list).toEqual([parrot])
    await m.catalogue(get)
    expect(get).toHaveBeenCalledTimes(2)
    await m.catalogue(get, true)
    await Promise.resolve()
    expect(get).toHaveBeenCalledTimes(3)
    expect(seen).toEqual([1, 1])
    stop()
    expect(m.known()?.list).toEqual([parrot])
    expect(get).toHaveBeenCalledWith("/emoji", { suppressErrorToast: true })
  })

  it("suggests by name or alias, starts first and shorter first, from two letters, each with its picture", async () => {
    const m = await fresh()
    const c = m.catalogueOf([parrot, shipit, { ...shipit, id: "e3", name: "ship_it_squirrel" }], false)
    expect(m.searchCustom(c, "s")).toEqual([])
    expect(m.searchCustom(c, "sh").map((h) => h.id)).toEqual(["shipit", "ship_it_squirrel"])
    expect(m.searchCustom(c, "bi")).toEqual([{ id: "partyparrot", native: ":partyparrot:", url: m.pictureOf("partyparrot") }])
    expect(m.searchCustom(c, "rot").map((h) => h.id)).toEqual(["partyparrot"])
    expect(m.pictureOf("a+b")).toMatch(/\/emoji\/a%2Bb\/picture$/)
  })

  it("hands the suggestion row each hit's picture, read from the one catalogue", async () => {
    const m = await fresh()
    const get = vi.fn<Get>().mockResolvedValue({ data: { data: [parrot, shipit] } })
    const hits = await m.suggest(get, "pa")
    expect(hits.map((h) => h.native)).toEqual([":partyparrot:"])
    const pic = hits[0].pic as { type: string; props: { src: string; alt: string } }
    expect(pic.type).toBe("img")
    expect(pic.props).toMatchObject({ src: m.pictureOf("partyparrot"), alt: "" })
    await m.suggest(get, "sh")
    expect(get).toHaveBeenCalledTimes(1)
  })
})

describe("a message's :name: of a custom emoji", () => {
  // A body as StaticRichText puts it in the page (no editor).
  const bodyOf = (html: string) => {
    const el = document.createElement("div")
    el.innerHTML = html
    document.body.append(el)
    return el
  }
  beforeEach(() => void fakePictures())
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it("is drawn with its picture, by name or alias, the words staying the text, and never in code", async () => {
    const m = await fresh()
    const get = vi.fn<Get>().mockResolvedValue({ data: { data: [parrot] } })
    const el = bodyOf("<p>ship it :partyparrot: and <b>:birb:</b>:partyparrot: but not :smile: or :gone:</p><pre><code>:partyparrot:</code></pre>")
    const text = el.textContent
    await m.drawStatic(el, get)
    const drawn = [...el.querySelectorAll("[data-custom-emoji]")]
    expect(drawn.map((d) => [d.getAttribute("data-custom-emoji"), d.textContent])).toEqual([
      ["partyparrot", ":partyparrot:"],
      ["birb", ":birb:"],
      ["partyparrot", ":partyparrot:"],
    ])
    expect(drawn[1].getAttribute("style")).toContain(m.pictureOf("birb"))
    expect(drawn[1].getAttribute("title")).toBe(":birb:")
    expect(el.textContent).toBe(text)
    expect(el.querySelector("code [data-custom-emoji]")).toBeNull()

    // Asked again (the body drew again): what is drawn stays as it is.
    await m.drawStatic(el, get)
    expect(el.querySelectorAll("[data-custom-emoji]")).toHaveLength(3)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it("is drawn only once its picture has loaded, and one whose picture doesn't (deleted since the catalogue was read) stays words", async () => {
    const m = await fresh()
    const pictures = fakePictures((url) => url.endsWith("/shipit/picture"))
    pictures.hold()
    const el = bodyOf("<p>:partyparrot: and :shipit:</p>")
    const drawing = m.drawStatic(el, vi.fn<Get>().mockResolvedValue({ data: { data: [parrot, shipit] } }))
    await new Promise((r) => setTimeout(r, 0))
    expect(el.querySelector("[data-custom-emoji]")).toBeNull()

    pictures.release()
    await drawing
    expect([...el.querySelectorAll("[data-custom-emoji]")].map((d) => d.textContent)).toEqual([":partyparrot:"])
    expect(el.textContent).toBe(":partyparrot: and :shipit:")
  })

  it("with no custom emoji in the workspace, leaves the body as it was", async () => {
    const m = await fresh()
    const el = bodyOf("<p>:partyparrot:</p>")
    await m.drawStatic(el, vi.fn<Get>().mockResolvedValue({ data: { data: [] } }))
    expect(el.innerHTML).toBe("<p>:partyparrot:</p>")
  })
})
