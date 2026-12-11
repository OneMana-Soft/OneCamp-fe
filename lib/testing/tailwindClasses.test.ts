// @vitest-environment node
import { describe, expect, it } from "vitest"
import { winsAt } from "./tailwindClasses"

// winsAt's own rules. The booking tests assert through it (bookingFlow.test,
// bookingPage.test), and they reached only its order, its band and its root:
// with the !important rule gone, or a container class no longer refused,
// every test stayed green (CODE-REVIEWER-916).

const CARD = "sm:max-w-[46.25rem] min-[65.5rem]:max-w-[62.5rem]"

describe("winsAt", () => {
  it("gives the class Tailwind writes last, whatever order the text has", async () => {
    // The release's bug: Tailwind writes a px width before every rem one, so sm's 740 px wins at 1,280, as it did in the browser.
    expect(await winsAt("sm:max-w-[740px] min-[1048px]:max-w-[1000px]", "max-width", 1280)).toBe("740px")
    expect(await winsAt("min-[65.5rem]:max-w-[62.5rem] sm:max-w-[46.25rem]", "max-width", 1280)).toBe("62.5rem")
  })

  it("holds each band to its edges", async () => {
    expect(await winsAt(CARD, "max-width", 639)).toBe(null)
    expect(await winsAt(CARD, "max-width", 640)).toBe("46.25rem")
    expect(await winsAt(CARD, "max-width", 1047)).toBe("46.25rem")
    expect(await winsAt(CARD, "max-width", 1048)).toBe("62.5rem")
    // A max- band stops short of its width.
    expect(await winsAt("max-[65.5rem]:grid-cols-3", "grid-template-columns", 1047)).toBe("repeat(3, minmax(0, 1fr))")
    expect(await winsAt("max-[65.5rem]:grid-cols-3", "grid-template-columns", 1048)).toBe(null)
  })

  it("moves a rem width with the default font, and leaves a px one where it is", async () => {
    expect(await winsAt(CARD, "max-width", 785, 12)).toBe("46.25rem")
    expect(await winsAt(CARD, "max-width", 786, 12)).toBe("62.5rem")
    expect(await winsAt("min-[1048px]:block", "display", 1048, 12)).toBe("block")
    expect(await winsAt("min-[1048px]:block", "display", 1047, 12)).toBe(null)
  })

  it("lets an !important class beat one Tailwind writes later", async () => {
    expect(await winsAt("sm:max-w-[40rem]! min-[65.5rem]:max-w-[62.5rem]", "max-width", 1280)).toBe("40rem")
    // Two !important ones go by the order again.
    expect(await winsAt("sm:max-w-[40rem]! min-[65.5rem]:max-w-[62.5rem]!", "max-width", 1280)).toBe("62.5rem")
  })

  it("reads a width paired with another feature, on a device where that holds", async () => {
    // Tailwind writes an arbitrary query after min-[65.5rem]: written this way, the release's bug gives 740 px on every mouse computer.
    expect(await winsAt(`${CARD} [@media(min-width:40rem)_and_(hover:hover)]:max-w-[46.25rem]`, "max-width", 1280)).toBe("46.25rem")
    expect(await winsAt("sm:max-w-[46.25rem] [@media(min-width:1048px)_and_(hover:hover)]:max-w-[62.5rem]", "max-width", 1280)).toBe("62.5rem")
  })

  it("refuses a container class, and a width it can't read", async () => {
    await expect(winsAt("@3xl:flex", "display", 1280)).rejects.toThrow("window widths only: @3xl:flex")
    await expect(winsAt("min-[calc(65rem+8px)]:max-w-[62.5rem]", "max-width", 1280)).rejects.toThrow("can't read the width")
  })
})
