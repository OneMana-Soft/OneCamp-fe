import { afterEach, describe, expect, it, vi } from "vitest"

// UX review 7 Dec, A14: getFCMToken asked the browser for push itself, on every start and every return to the
// tab, where Safari and Firefox refuse a prompt no press asked for. It only reads the answer now: a device whose
// person hasn't allowed push (lib/push/askPush, from a press) gets no token, and nothing is asked.
vi.mock("firebase/app", () => ({ initializeApp: () => ({}) }))
vi.mock("firebase/messaging", () => ({ getMessaging: () => ({}), getToken: async () => "token-1", onMessage: () => () => {} }))
vi.mock("@/lib/push/firebaseConfig", () => ({ isFirebaseConfigured: true, firebaseConfig: {} }))
vi.mock("@/lib/pwa/serviceWorker", () => ({ registerAppWorker: async () => ({ active: { state: "activated" } }) }))

const allowed = { now: "default" as NotificationPermission }
const asked = vi.fn(async () => "granted" as NotificationPermission)
vi.stubGlobal("Notification", { get permission() { return allowed.now }, requestPermission: asked })

const { getFCMToken } = await import("@/lib/firebase")

afterEach(() => asked.mockClear())

describe("getFCMToken", () => {
  it("asks nothing, and gets no token, where push hasn't been allowed", async () => {
    allowed.now = "default"
    await expect(getFCMToken()).resolves.toBeNull()
    expect(asked).not.toHaveBeenCalled()
  })

  it("gets the device's token once a press has allowed push, still asking nothing", async () => {
    allowed.now = "granted"
    await expect(getFCMToken()).resolves.toBe("token-1")
    expect(asked).not.toHaveBeenCalled()
  })
})
