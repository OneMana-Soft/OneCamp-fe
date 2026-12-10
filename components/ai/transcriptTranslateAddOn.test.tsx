// zoom-05 C2b: a recording's transcript panel's Translate, beside Export. A
// member with AI picks a language and the panel's own read asks for it
// (?lang=); while lines wait it says how many and reads again (3 s apart,
// one at a time); once none wait it names the server's model. Guests and
// AI-off members see no Translate. The 390 drawer and the panel's lines are
// the e2e's (e2e/transcriptTranslated.spec.ts).
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { TranscriptRead } from "@/lib/addOns/core"

let aiOn = true
vi.mock("@/hooks/useClientConfig", async (real) => ({ ...(await real<object>()), useAIAvailable: () => aiOn }))
// The setup draws surfaces with no edition's add-ons; this test is the AI edition's.
vi.mock("@/lib/addOns/transcript", () => vi.importActual("@/lib/addOns/transcript"))

import { useTranscriptAddOn } from "@/lib/addOns/transcript"

afterEach(() => {
    cleanup()
    vi.useRealTimers()
    aiOn = true
})

const reread = vi.fn(async () => undefined as TranscriptRead["translation"])
const quiet: TranscriptRead = { translation: undefined, error: undefined, reread }
const answer = (status: number, msg: string) => ({ isAxiosError: true, message: msg, response: { status, data: { msg } } })

function Panel({ read, open = true }: { read: TranscriptRead; open?: boolean }) {
    const translate = useTranscriptAddOn(open)
    return (
        <div>
            <output data-testid="lang">{translate.lang ?? "as said"}</output>
            {translate.control(read)}
        </div>
    )
}

async function pick(language: string) {
    fireEvent.keyDown(screen.getByRole("button", { name: "Translate" }), { key: "Enter" })
    // The languages come with the menu's first opening (a lazy piece).
    fireEvent.click(await screen.findByRole("menuitemradio", { name: language }))
    await waitFor(() => expect(screen.getByTestId("lang").textContent).toBe(language === "Original" ? "as said" : language))
}

describe("Translate on a recording's transcript", () => {
    it("is not there for a member without AI (or a guest): the reads ask for no language", () => {
        aiOn = false
        render(<Panel read={quiet} />)
        expect(screen.queryByRole("button", { name: "Translate" })).toBeNull()
        expect(screen.getByTestId("lang").textContent).toBe("as said")
    })

    it("offers Original and the languages; a pick is the language the panel's reads ask for, and Original asks none", async () => {
        render(<Panel read={quiet} />)
        await pick("Spanish")
        expect(screen.queryByRole("menu")).toBeNull()
        fireEvent.keyDown(screen.getByRole("button", { name: "Translate" }), { key: "Enter" })
        expect((await screen.findByRole("menuitemradio", { name: "Spanish" })).getAttribute("aria-checked")).toBe("true")
        fireEvent.click(screen.getByRole("menuitemradio", { name: "Original" }))
        await waitFor(() => expect(screen.getByTestId("lang").textContent).toBe("as said"))
    })

    it("says how many lines are still to go, then names the server's model", async () => {
        const { rerender } = render(<Panel read={quiet} />)
        await pick("Spanish")
        rerender(<Panel read={{ ...quiet, translation: { language: "Spanish", model: "qwen3:4b-instruct", pending: 2 } }} />)
        expect(await screen.findByText("Translating… 2 to go")).toBeTruthy()
        rerender(<Panel read={{ ...quiet, translation: { language: "Spanish", model: "qwen3:4b-instruct", pending: 0 } }} />)
        expect(await screen.findByText("Translated by qwen3:4b-instruct")).toBeTruthy()
        expect(screen.queryByText(/Translating…/)).toBeNull()
    })

    it("reads again 3 s after an answer with lines waiting, and no more once the panel closes", async () => {
        const { rerender, unmount } = render(<Panel read={quiet} />)
        await pick("Spanish")
        vi.useFakeTimers()
        reread.mockClear()
        rerender(<Panel read={{ ...quiet, translation: { language: "Spanish", model: "m", pending: 2 } }} />)
        await act(() => vi.advanceTimersByTimeAsync(2999))
        expect(reread).not.toHaveBeenCalled()
        await act(() => vi.advanceTimersByTimeAsync(1))
        expect(reread).toHaveBeenCalledTimes(1)
        unmount()
        await vi.advanceTimersByTimeAsync(30_000)
        expect(reread).toHaveBeenCalledTimes(1)
    })

    it("a refusal (AI off on the server, an edition without it) says the server's words and goes back to the words as said", async () => {
        const { rerender } = render(<Panel read={quiet} />)
        await pick("Spanish")
        rerender(<Panel read={{ ...quiet, error: answer(400, "AI is not enabled") }} />)
        await waitFor(() => expect(screen.getByTestId("lang").textContent).toBe("as said"))
        rerender(<Panel read={quiet} />)
        expect(screen.getByRole("alert").textContent).toContain("AI is not enabled")
        expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    })

    it("a read that failed (the server busy, offline) keeps the language, says so once, and Try again reads again", async () => {
        const { rerender } = render(<Panel read={quiet} />)
        await pick("Spanish")
        reread.mockClear()
        rerender(<Panel read={{ ...quiet, error: answer(503, "Service unavailable") }} />)
        expect((await screen.findByRole("alert")).textContent).toContain("Couldn't translate the transcript.")
        expect(screen.getByTestId("lang").textContent).toBe("Spanish")
        fireEvent.click(screen.getByRole("button", { name: "Try again" }))
        await waitFor(() => expect(reread).toHaveBeenCalledTimes(1))
    })

    it("the panel closing forgets the language: the next opening reads the words as said", async () => {
        const { rerender } = render(<Panel read={quiet} />)
        await pick("Spanish")
        rerender(<Panel read={quiet} open={false} />)
        await waitFor(() => expect(screen.getByTestId("lang").textContent).toBe("as said"))
    })
})
