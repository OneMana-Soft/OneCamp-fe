import { describe, expect, it, vi } from "vitest"
import { waitFor } from "@testing-library/react"
import { fakePictures } from "@/lib/testing/fakePictures"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()
fakePictures()

// A message read as HTML (textInput's StaticRichText, every body with no
// code, images or tables) draws a `:name:` of the workspace's own emoji with
// its picture (chat B25b): lib/emoji/customEmojiLoader's lookIn asks for the
// catalogue only once a body has a `:name:`, and one read serves the page.

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: api.get } }))

const { lookIn } = await import("./customEmojiLoader")
const parrot = { id: "e1", name: "partyparrot", aliases: [], created_by: "u1", created_at: "2026-12-07T00:00:00Z", mine: false }
const body = (html: string) => {
  const el = document.createElement("div")
  el.innerHTML = html
  document.body.append(el)
  return el
}

describe("a custom emoji in a message read as HTML", () => {
  it("is asked for only when the body has a :name:, and drawn with its picture", async () => {
    api.get.mockResolvedValue({ data: { data: [parrot] } })
    lookIn(body("<p>no names here, 10:30 is a time</p>"))
    await new Promise((r) => setTimeout(r, 20))
    expect(api.get).not.toHaveBeenCalled()

    const named = body("<p>shipped :partyparrot:</p>")
    lookIn(named)
    await waitFor(() => expect(named.querySelector('[data-custom-emoji="partyparrot"]')).not.toBeNull())
    expect(api.get).toHaveBeenCalledWith("/emoji", { suppressErrorToast: true })

    // Another body on the page: drawn from the one read.
    const other = body("<p>:partyparrot: again</p>")
    lookIn(other)
    await waitFor(() => expect(other.querySelector("[data-custom-emoji]")).not.toBeNull())
    expect(api.get).toHaveBeenCalledTimes(1)
  })
})
