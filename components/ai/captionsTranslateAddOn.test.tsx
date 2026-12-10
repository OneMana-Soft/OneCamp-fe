import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { CaptionLine } from "@/lib/addOns/core"

// The AI edition's captions add-on (meet-06): "Captions in <language>" in the captions details for a
// member with AI on; the choice is the viewer's own and kept; "Original" turns it off; the server's
// model string is all the control says ("Translated by <model>"). Guests and AI-off members: nothing.

let aiOn = true
vi.mock("@/hooks/useClientConfig", async (real) => ({ ...(await real<object>()), useAIAvailable: () => aiOn }))
const translateTexts = vi.fn(async (texts: string[], target: string) => ({ translations: texts.map((t) => `${target.slice(0, 2).toUpperCase()} ${t}`), model: "qwen3:4b-instruct" }))
vi.mock("@/services/aiTranslate", () => ({ translateTexts: (texts: string[], target: string) => translateTexts(texts, target) }))
vi.mock("@/lib/addOns/captions", () => vi.importActual("@/lib/addOns/captions"))

const { useCaptionsAddOn } = await import("@/lib/addOns/captions")

function Stage({ lines, guest = false }: { lines: CaptionLine[]; guest?: boolean }) {
  const { control, translated } = useCaptionsAddOn(lines, guest)
  return (
    <div>
      <div data-testid="control">{control}</div>
      <output data-testid="translated">{JSON.stringify(translated)}</output>
    </div>
  )
}

const said = [
  { id: "a", text: "hola a todos" },
  { id: "b", text: "empezamos" },
]
const KEY = "onecamp.captionsLanguage"

/** Picks from the house menu as Translate's tests do: open by key, choose by a click. */
async function pick(name: string) {
  act(() => void fireEvent.keyDown(screen.getByRole("button", { name: /Captions in/ }), { key: "Enter" }))
  const item = await screen.findByRole("menuitemradio", { name })
  act(() => void fireEvent.click(item))
}

beforeEach(() => {
  aiOn = true
  translateTexts.mockClear()
  try {
    localStorage.clear()
  } catch {}
})
afterEach(cleanup)

describe("who sees Captions in", () => {
  it("a member with AI on sees Captions in, set to Original, and nothing is asked", async () => {
    render(<Stage lines={said} />)
    expect(screen.getByRole("button", { name: /Captions in/ })).toHaveTextContent("Original")
    await act(async () => {})
    expect(translateTexts).not.toHaveBeenCalled()
  })

  it("a guest sees no control and nothing is translated", () => {
    localStorage.setItem(KEY, "Spanish")
    render(<Stage lines={said} guest />)
    expect(screen.queryByRole("button", { name: /Captions in/ })).toBeNull()
    expect(screen.getByTestId("control")).toBeEmptyDOMElement()
    expect(translateTexts).not.toHaveBeenCalled()
  })

  it("a member with AI off sees no control and nothing is translated", () => {
    aiOn = false
    localStorage.setItem(KEY, "Spanish")
    render(<Stage lines={said} />)
    expect(screen.getByTestId("control")).toBeEmptyDOMElement()
    expect(translateTexts).not.toHaveBeenCalled()
  })
})

describe("picking a language", () => {
  it("translates the final lines on screen, says Translated by <model>, and keeps the choice for this viewer", async () => {
    render(<Stage lines={said} />)
    await pick("English")
    await waitFor(() => expect(screen.getByTestId("translated")).toHaveTextContent('"a":"EN hola a todos"'))
    expect(translateTexts).toHaveBeenCalledTimes(1)
    expect(translateTexts.mock.calls[0]).toEqual([["hola a todos", "empezamos"], "English"])
    expect(screen.getByTestId("control")).toHaveTextContent("Translated by qwen3:4b-instruct")
    expect(localStorage.getItem(KEY)).toBe("English")
  })

  it("a kept choice translates from the first line, with no pick", async () => {
    localStorage.setItem(KEY, "English")
    render(<Stage lines={said} />)
    await waitFor(() => expect(screen.getByTestId("translated")).toHaveTextContent('"b":"EN empezamos"'))
  })

  it("Original turns it off: the lines go back as said, the model line goes, and the choice is forgotten", async () => {
    localStorage.setItem(KEY, "English")
    render(<Stage lines={said} />)
    await waitFor(() => expect(screen.getByTestId("control")).toHaveTextContent("Translated by"))
    await pick("Original")
    expect(screen.getByTestId("translated")).toHaveTextContent("{}")
    expect(screen.getByTestId("control")).not.toHaveTextContent("Translated by")
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it("busy: the lines stay as said and the control says so once, quietly", async () => {
    translateTexts.mockRejectedValueOnce({ isAxiosError: true, response: { status: 429 } })
    localStorage.setItem(KEY, "English")
    render(<Stage lines={said} />)
    await waitFor(() => expect(screen.getByTestId("control")).toHaveTextContent(/Translation is busy/))
    expect(screen.getByTestId("translated")).toHaveTextContent("{}")
  })

  it("storage that throws is a choice not kept, never a broken call", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked")
    })
    render(<Stage lines={said} />)
    await pick("English")
    await waitFor(() => expect(screen.getByTestId("translated")).toHaveTextContent('"a":"EN hola a todos"'))
    set.mockRestore()
  })
})
