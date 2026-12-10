import { beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

// An edition gives each shared surface one add-on (lib/addOns/core). A second
// for the same surface is a mistake two packages made, so it throws rather
// than replacing the first. Each case loads its own copy of the module, since
// what an edition gave is held for the app's life.
beforeEach(() => {
  vi.resetModules()
})

describe("an edition's add-ons", () => {
  it("take one per surface: a second for the same surface throws, the first stays, and another surface takes its own", async () => {
    const { provideAddOns, useMessageAddOn, useAttachmentAddOn } = await import("@/lib/addOns/core")
    provideAddOns({ useMessage: (text) => ({ actions: [], below: `first: ${text}` }) })

    expect(() => provideAddOns({ useMessage: () => ({ actions: [], below: "second" }) })).toThrow("useMessage is given twice")
    expect(renderHook(() => useMessageAddOn("hi")).result.current.below).toBe("first: hi")

    provideAddOns({ useAttachment: () => ({ actions: [], note: { title: "Found", text: "A floor plan." } }) })
    expect(renderHook(() => useAttachmentAddOn(undefined, true, undefined)).result.current.note?.title).toBe("Found")
  })

  it("captions (meet-06): with no edition's add-on (the AI-free line) a call offers no control and translates nothing; a given one takes the call's lines", async () => {
    const { provideAddOns, useCaptionsAddOn, NO_CAPTIONS_ADD_ON } = await import("@/lib/addOns/core")
    const lines = [{ id: "a", text: "hola" }]
    expect(renderHook(() => useCaptionsAddOn(lines, false)).result.current).toBe(NO_CAPTIONS_ADD_ON)
    const given = vi.fn(() => ({ control: "Captions in", translated: { a: "hello" } }))
    provideAddOns({ useCaptions: given })
    expect(renderHook(() => useCaptionsAddOn(lines, true)).result.current.translated).toEqual({ a: "hello" })
    expect(given).toHaveBeenCalledWith(lines, true)
  })

  it("a transcript (zoom-05 C2b): with no edition's add-on (the AI-free line) the panel's reads ask for no language and nothing shows beside Export", async () => {
    const { provideAddOns, useTranscriptAddOn, NO_TRANSCRIPT_ADD_ON } = await import("@/lib/addOns/core")
    const none = renderHook(() => useTranscriptAddOn(true)).result.current
    expect(none).toBe(NO_TRANSCRIPT_ADD_ON)
    expect(none.lang).toBeNull()
    expect(none.control({ translation: undefined, error: undefined, reread: async () => undefined })).toBeNull()
    const given = vi.fn(() => ({ lang: "Spanish", control: () => "Translate" }))
    provideAddOns({ useTranscript: given })
    expect(renderHook(() => useTranscriptAddOn(false)).result.current.lang).toBe("Spanish")
    expect(given).toHaveBeenCalledWith(false)
  })
})
