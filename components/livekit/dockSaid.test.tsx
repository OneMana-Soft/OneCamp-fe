import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

// CODE-REVIEWER-888, 9 Dec 2026. N3: the dock's switches say their state by
// their name (Mute/Unmute, Turn camera off/on), and several screen readers
// don't say a focused button's new name, so turning the microphone off was
// silent. One polite live region in the dock now says each switch, once per
// change. N5: More drew nothing when Raise hand was its only row (its `any`
// left out the hand), and between 768 and 896 px Raise hand lives only there.

vi.mock("@livekit/components-react", () => ({
  useMediaDeviceSelect: () => ({ devices: [], activeDeviceId: "", setActiveMediaDevice: vi.fn() }),
  useRoomContext: () => ({ disconnect: vi.fn() }),
  useLocalParticipant: () => ({
    localParticipant: { setMicrophoneEnabled: vi.fn(), setCameraEnabled: vi.fn(), setScreenShareEnabled: vi.fn() },
    isMicrophoneEnabled: true,
    isCameraEnabled: true,
    isScreenShareEnabled: false,
  }),
}))
vi.mock("@/hooks/useClientConfig", () => ({ FEATURE_AI: "ai", useFeature: () => false }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true, isTablet: false }) }))

import { CallDock, type CallDockProps } from "./VideoControls"

afterEach(cleanup)

const base: CallDockProps = { micOn: true, cameraOn: true, onToggleMic: () => {}, onToggleCamera: () => {}, onDisconnect: () => {} }

describe("the dock says each switch once, in one polite live region", () => {
  const said = () => {
    const regions = document.querySelectorAll('[aria-live="polite"][role="status"]')
    expect(regions).toHaveLength(1)
    return regions[0].textContent
  }

  it("says nothing on joining, then each change of the microphone and the camera", () => {
    const { rerender } = render(<CallDock {...base} />)
    expect(said()).toBe("")
    rerender(<CallDock {...base} micOn={false} />)
    expect(said()).toBe("Microphone off")
    rerender(<CallDock {...base} micOn={false} />)
    expect(said()).toBe("Microphone off")
    rerender(<CallDock {...base} micOn={false} cameraOn={false} />)
    expect(said()).toBe("Camera off")
    rerender(<CallDock {...base} cameraOn={false} />)
    expect(said()).toBe("Microphone on")
    rerender(<CallDock {...base} />)
    expect(said()).toBe("Camera on")
  })

  it("says both when a hold turns both off at once", () => {
    const { rerender } = render(<CallDock {...base} />)
    rerender(<CallDock {...base} micOn={false} cameraOn={false} />)
    expect(said()).toBe("Microphone off. Camera off")
  })

  it("stays out of the toolbar's controls and out of sight", () => {
    render(<CallDock {...base} />)
    const region = document.querySelector('[aria-live="polite"][role="status"]')!
    expect(screen.getByRole("toolbar", { name: "Call controls" }).contains(region)).toBe(false)
    expect(region.className).toContain("sr-only")
  })
})

describe("More is drawn whenever it holds a row", () => {
  it("holds Raise hand when that is its only row", () => {
    const onToggle = vi.fn()
    render(<CallDock {...base} hand={{ raised: false, onToggle }} />)
    fireEvent.keyDown(screen.getByRole("button", { name: "More call options" }), { key: "Enter" })
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Raise your hand" }))
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it("is not drawn with no row at all", () => {
    render(<CallDock {...base} />)
    expect(screen.queryByRole("button", { name: "More call options" })).toBeNull()
  })
})
