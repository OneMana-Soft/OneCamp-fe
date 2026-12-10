// zoom-05 C2b: the transcript panel's read again for a language's poller.
// SWR's mutate() answers the OLD words when a revalidation fails, so the
// panel counts its reads' answers (useFetch's onFetched): a read again that
// no answer came for resolves undefined, and the poller stops on it.
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Provider } from "react-redux"
import { configureStore } from "@reduxjs/toolkit"
import type { TranscriptRead } from "@/lib/addOns/core"

const state = vi.hoisted(() => ({ read: null as TranscriptRead | null, onFetched: undefined as (() => void) | undefined, answers: true }))
const TRANSLATION = { language: "Spanish", model: "qwen3:4b-instruct", pending: 2 }
const DATA = vi.hoisted(() => ({
  data: {
    recording_transcript: [{ uid: "0x1", transcript_text: "Buenos días.", transcript_timestamp: 1, transcript_offset_ms: 1000, transcript_from: { user_uuid: "u1", user_name: "Sam" } }],
    transcript_count: 1,
    translation: { language: "Spanish", model: "qwen3:4b-instruct", pending: 2 },
  },
  pageCount: 1,
}))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false }) }))
vi.mock("@/hooks/useFetch", () => ({
  useFetchOnlyOnce: () => ({ data: undefined }),
  useFetch: (url: string, _fetcher: unknown, options?: { onFetched?: () => void }) => {
    state.onFetched = options?.onFetched
    // A read again: SWR answers the words it has either way; only an answer that came calls onFetched.
    const mutate = async () => {
      if (state.answers) state.onFetched?.()
      return DATA
    }
    return { data: url ? DATA : undefined, isLoading: false, isError: false, mutate }
  },
}))
// The AI edition's Translate, picked: it keeps what the panel gives it.
vi.mock("@/lib/addOns/transcript", () => ({
  useTranscriptAddOn: () => ({
    lang: "Spanish",
    control: (read: TranscriptRead) => {
      state.read = read
      return null
    },
  }),
}))
vi.mock("@/components/dialog/useRecordingPlayback", async (real) => ({
  ...(await real<typeof import("@/components/dialog/useRecordingPlayback")>()),
  useRecordingPlayback: () => ({
    media: { status: "ready", url: "https://media.test/r.mp4" },
    loadError: false,
    playbackFailed: false,
    videoRef: { current: null },
    videoProps: { onTimeUpdate: () => {}, onLoadedMetadata: () => {} },
    seekTo: vi.fn(),
    freshUrl: vi.fn(),
    retry: vi.fn(),
    reload: vi.fn(),
  }),
}))

import { RecordingPlayerDialog } from "./RecordingPlayerDialog"

const CHANNEL = { egressId: "EG_1", mediaGetUrl: "/ch/getRecordingURL/c1", transcriptGetUrl: "/ch/getTranscript/c1", fileName: "Recording.mp4" }

afterEach(() => {
  cleanup()
  state.read = null
  state.answers = true
})

describe("the transcript panel's read again in a language", () => {
  it("answers the read's translation when an answer came, and nothing when the read failed, so the re-reads stop", async () => {
    render(
      <Provider store={configureStore({ reducer: { ui: (s = { recordingPlayer: { isOpen: true, data: CHANNEL } }) => s } })}>
        <RecordingPlayerDialog />
      </Provider>,
    )
    expect(state.read?.translation).toEqual(TRANSLATION)
    await expect(state.read!.reread()).resolves.toEqual(TRANSLATION)
    // The read again fails: SWR still answers the old words, but no answer came.
    state.answers = false
    await expect(state.read!.reread()).resolves.toBeUndefined()
    // Try again: an answer comes, and the polling can carry on.
    state.answers = true
    await expect(state.read!.reread()).resolves.toEqual(TRANSLATION)
  })
})
