// zoom-05 C2 (MAIN 05:49): Export in a language asks again every 3 s while
// lines are still being translated, with the poller the panel uses
// (./transcriptTranslator), and saves the file when it's ready. The e2e is
// e2e/transcriptTranslated.spec.ts (a 120-line transcript, three batches).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const download = vi.fn()
vi.mock("@/lib/utils/download", () => ({ downloadFrom: (...a: unknown[]) => download(...a) }))

import { TranscriptExport } from "@/components/dialog/transcriptTools"
import { EXPORT_CAP_MS, REREAD_EVERY_MS, exportIn } from "./transcriptTranslator"

const SOURCE = "/channel/getRecordingTranscript/ch1/eg1"
const ASKED = `${SOURCE}?format=srt&lang=Spanish`
const waiting = (pending?: number) => ({
    isAxiosError: true,
    response: { status: 409, headers: {}, data: { msg: "Some lines are still being translated. Try again in a moment.", ...(pending === undefined ? {} : { pending }) } },
})
const busy = (after: string) => ({ isAxiosError: true, response: { status: 429, headers: { "retry-after": after }, data: { msg: "Too many requests." } } })
const broken = { isAxiosError: true, response: { status: 500, headers: {}, data: { msg: "Something went wrong." } } }
const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
    cleanup()
    download.mockReset()
    vi.useRealTimers()
})

async function openMenu() {
    fireEvent.keyDown(screen.getByRole("button", { name: "Export" }), { key: "Enter" })
    await tick()
}

async function exportSrt() {
    render(<TranscriptExport source={SOURCE} fileName="call.mp4" lang="Spanish" exportIn={exportIn} />)
    await openMenu()
    fireEvent.click(screen.getByRole("menuitem", { name: "SubRip (.srt)" }))
    await tick()
}

/** An Export whose first ask is still out; the function returned answers it (CR-443). */
async function exportOut() {
    let answer: (e: unknown) => void = () => undefined
    download.mockReturnValueOnce(new Promise((_, reject) => (answer = reject)))
    await exportSrt()
    expect(download).toHaveBeenCalledTimes(1)
    return (e: unknown) => answer(e)
}

describe("Export in the language picked, while lines are still being translated", () => {
    it("asks again every 3 s, saying how many lines are to go (the server's count), and saves the file once it's ready", async () => {
        download.mockRejectedValueOnce(waiting(120)).mockRejectedValueOnce(waiting(70)).mockResolvedValueOnce(undefined)
        await exportSrt()
        expect(download).toHaveBeenCalledTimes(1)
        expect(download).toHaveBeenCalledWith(ASKED, "call.srt")
        expect(screen.getByRole("status").textContent).toBe("Translating… 120 lines to go")
        await tick(REREAD_EVERY_MS - 1)
        expect(download).toHaveBeenCalledTimes(1)
        await tick(1)
        expect(download).toHaveBeenCalledTimes(2)
        expect(screen.getByRole("status").textContent).toBe("Translating… 70 lines to go")
        await tick(REREAD_EVERY_MS)
        expect(download).toHaveBeenCalledTimes(3)
        // Saved: the menu closes, nothing more is asked and nothing is left to say.
        expect(screen.queryByRole("menu")).toBeNull()
        await tick(60_000)
        expect(download).toHaveBeenCalledTimes(3)
        expect(screen.queryByRole("alert")).toBeNull()
    })

    it("a 409 with no count says Translating… and never a number", async () => {
        download.mockRejectedValueOnce(waiting()).mockResolvedValueOnce(undefined)
        await exportSrt()
        expect(screen.getByRole("status").textContent).toBe("Translating…")
    })

    it("Cancel stops it: nothing is asked after", async () => {
        download.mockRejectedValue(waiting(40))
        await exportSrt()
        fireEvent.click(screen.getByRole("menuitem", { name: "Cancel" }))
        await tick(60_000)
        expect(download).toHaveBeenCalledTimes(1)
        expect(screen.queryByRole("alert")).toBeNull()
    })

    it("closing the menu stops it: nothing is asked after", async () => {
        download.mockRejectedValue(waiting(40))
        await exportSrt()
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
        await tick(60_000)
        expect(screen.queryByRole("menu")).toBeNull()
        expect(download).toHaveBeenCalledTimes(1)
    })

    it("a 429 waits for its Retry-After and says so", async () => {
        download.mockRejectedValueOnce(busy("20")).mockResolvedValueOnce(undefined)
        await exportSrt()
        expect(screen.getByRole("status").textContent).toBe("The AI is busy; trying again in 20 s")
        await tick(19_999)
        expect(download).toHaveBeenCalledTimes(1)
        await tick(1)
        expect(download).toHaveBeenCalledTimes(2)
    })

    it("gives up after five minutes, saying so, with Try again", async () => {
        download.mockRejectedValue(waiting(500))
        await exportSrt()
        await tick(EXPORT_CAP_MS + REREAD_EVERY_MS)
        const asked = download.mock.calls.length
        expect(screen.getByRole("alert").textContent).toContain("Still translating; try Export again in a moment")
        expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument()
        await tick(60_000)
        expect(download).toHaveBeenCalledTimes(asked)
    })

    it("a 409 that answers after the menu closed leaves no stale Translating row", async () => {
        const answer = await exportOut()
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
        await tick()
        answer(waiting(20))
        await tick(60_000)
        expect(download).toHaveBeenCalledTimes(1)
        await openMenu()
        expect(screen.queryByRole("status")).toBeNull()
    })

    it("a failure that answers after the menu closed shows no alert", async () => {
        const answer = await exportOut()
        fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
        await tick()
        answer(broken)
        await tick(60_000)
        expect(screen.queryByRole("alert")).toBeNull()
    })
})
