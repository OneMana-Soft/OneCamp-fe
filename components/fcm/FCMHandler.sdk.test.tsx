import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { Provider } from "react-redux"

// Web push's SDK (lib/firebase: firebase/app and firebase/messaging, ~30 KB, which start an app on import) is
// fetched only where push is allowed (CR-887). The foreground previews' listener fetched it on every visit once
// the page had settled, whatever the answer, so a device that never allowed push still carried it. Its own file:
// what's counted is the module's one load, which the rest of FCMHandler's tests make on their first render.

const sdk = vi.hoisted(() => ({ loads: 0, listening: 0 }))
vi.mock("@/lib/firebase", () => {
  sdk.loads++
  return {
    getFCMToken: async () => null,
    onForegroundMessage: () => {
      sdk.listening++
      return () => void sdk.listening--
    },
  }
})
vi.mock("@/lib/push/firebaseConfig", async (real) => ({ ...(await real<typeof import("@/lib/push/firebaseConfig")>()), isFirebaseConfigured: true }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: async () => ({}), isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ toast: () => ({ dismiss: () => {} }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "5e1f0000-0000-4000-8000-000000000001" } } }) }))
vi.mock("@/lib/workerCommunication", () => ({ setWorkerUserUUID: () => {} }))
vi.mock("@/components/command/CommandActionBridge", () => ({ isDndActive: () => false }))

const { default: store } = await import("@/store/store")
const { FCMHandler } = await import("@/components/fcm/FCMHandler")
const { QUIET_MS, SETTLE_MS } = await import("@/lib/ui/whenQuiet")
const { PUSH_GRANTED_EVENT } = await import("@/lib/push/firebaseConfig")

const allowed = { now: "default" as NotificationPermission }
const settle = () => act(() => vi.advanceTimersByTimeAsync(SETTLE_MS + QUIET_MS + 100))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] })
  vi.stubGlobal("requestIdleCallback", (cb: () => void) => window.setTimeout(cb, 0))
  vi.stubGlobal("cancelIdleCallback", (id: number) => window.clearTimeout(id))
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" })
  allowed.now = "default"
  vi.stubGlobal("Notification", { get permission() { return allowed.now }, requestPermission: vi.fn() })
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {} })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// In this order: the first test proves no load at all, before the second makes the one.
describe("web push's SDK", () => {
  it("is never fetched on a device that hasn't allowed push: not on start, once the page has settled, or on coming back", async () => {
    render(<Provider store={store}><FCMHandler /></Provider>)
    await settle()
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(sdk.loads).toBe(0)
    expect(sdk.listening).toBe(0)
  })

  it("comes as a press allows push, and the previews start listening then, once", async () => {
    render(<Provider store={store}><FCMHandler /></Provider>)
    await settle()
    expect(sdk.loads).toBe(0)
    expect(sdk.listening).toBe(0)
    allowed.now = "granted"
    await act(async () => void window.dispatchEvent(new Event(PUSH_GRANTED_EVENT)))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(sdk.loads).toBe(1)
    expect(sdk.listening).toBe(1)
    // A second grant (Settings after the Inbox) adds no second listener.
    await act(async () => void window.dispatchEvent(new Event(PUSH_GRANTED_EVENT)))
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(sdk.listening).toBe(1)
    cleanup()
    expect(sdk.listening).toBe(0)
  })
})
