import { beforeEach, describe, expect, it, vi } from "vitest"
import axios from "axios"

const post = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: { post: (...a: unknown[]) => post(...a) },
}))
// The reader is somewhere other than the runner, so a passing test can't be the runner's own zone.
vi.mock("@/lib/utils/timeZone", async (actual) => ({ ...(await actual<typeof import("@/lib/utils/timeZone")>()), browserTZ: () => "Asia/Kolkata" }))

import { extractTasks } from "./taskExtractService"

// V-1688: "tomorrow" in a note is the asker's tomorrow. The server counts
// relative due dates in the zone the request names (?tz=, WithReaderZone),
// so every extraction (the board's Draft tasks, a channel, a call, a text)
// asks in the reader's zone; without it the server counts from UTC.

const urlOf = (call: unknown[]) => axios.getUri({ url: call[0] as string, ...(call[2] as object | undefined) })

beforeEach(() => {
  post.mockReset()
  post.mockResolvedValue({ data: { data: { enabled: true, tasks: [] } } })
})

describe("extractTasks", () => {
  it("asks in the reader's zone", async () => {
    await extractTasks({ source_type: "board", text: "Ship the deck tomorrow" })
    expect(urlOf(post.mock.calls[0])).toBe("/ai/extract-tasks?tz=Asia%2FKolkata")
  })

  it("a quiet ask stays quiet in the reader's zone", async () => {
    await extractTasks({ source_type: "text", text: "Call Priya on Friday" }, { quiet: true })
    expect(urlOf(post.mock.calls[0])).toBe("/ai/extract-tasks?tz=Asia%2FKolkata")
    expect(post.mock.calls[0][2]).toMatchObject({ suppressErrorToast: true })
  })
})
