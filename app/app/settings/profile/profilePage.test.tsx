// First: it counts what React draws (lib/testing/reactRenders), so it loads before React does.
import { renders } from "@/lib/testing/reactRenders"
import { afterEach, describe, expect, it, vi } from "vitest"
import { warmBeforeTests } from "@/lib/testing/lazyCode"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

// Your profile as a page (design v3, admin D1, mock M7b). The identity band is
// the one playful moment in settings, so it is drawn in the person's OWN hue
// (the hue of their avatar, from lib/campHue), never the accent; the theme
// is three cards that re-theme as they are picked; passkeys are rows; and the
// sections keep the ids Search settings lands on (lib/adminSections).

const { setTheme, setAccent } = vi.hoisted(() => ({ setTheme: vi.fn(), setAccent: vi.fn() }))
const profile = {
  user_uuid: "u1",
  user_name: "Sam Rivera",
  user_full_name: "Sam Rivera",
  user_handle: "sam-rivera",
  user_email_id: "visitor@demo.onemana.dev",
  user_profile_object_key: "",
  user_app_lang: "en",
  user_status: "online",
}
const fetched = { data: { data: profile }, mutate: vi.fn(), isError: undefined }
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => fetched, useFetch: () => ({ data: undefined }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: "" }) }))
vi.mock("@/hooks/useClientConfig", () => ({ useClientConfig: () => ({ upload_limit_bytes: 10_000_000, upload_limit_mb: 10 }) }))
vi.mock("@/hooks/useUserInfoState", () => ({ useUserInfoState: () => undefined }))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/hooks/useStatusIsExpired", () => ({ useStatusIsExpired: () => false }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
vi.mock("@/lib/utils/i18n", () => ({ useTranslation: () => ({ t: (k: string) => k }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme }) }))
vi.mock("@/components/activeTheme/activeTheme", () => ({
  VALID_COLOR_THEMES: ["onecamp", "blue", "green"],
  useThemeConfig: () => ({ activeTheme: "onecamp", setActiveTheme: setAccent }),
}))
vi.mock("@/components/dialog/appLanguageCombobox", () => ({ AppLanguageCombobox: () => null }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: vi.fn(async (url: string) => (url === "/auth/has-password" ? { data: { has_password: true } } : { data: { data: { isConnected: false, taskSyncEnabled: false } } })),
    post: vi.fn(async () => ({})),
  },
}))
vi.mock("@/services/twoFactorService", () => ({
  default: { getStatus: async () => ({ ok: true, data: { enrolled: true, pendingEnrolment: false, unusedRecoveryCodes: 8 } }) },
}))
vi.mock("@/services/passkeyService", () => ({
  listPasskeys: async () => [
    { id: "k1", name: "Passkey on Mac", created_at: "2026-10-03T10:00:00Z", last_used_at: "2026-10-10T10:00:00Z" },
    { id: "k2", name: "Passkey on iPhone or iPad", created_at: "2026-10-04T10:00:00Z", last_used_at: null },
  ],
  addPasskey: vi.fn(),
  removePasskey: vi.fn(),
  renamePasskey: vi.fn(),
}))
vi.mock("@/lib/auth/webauthn", () => ({ passkeysSupported: () => true, passkeyErrorMessage: () => null }))

import ProfileSettingsPage from "./page"
import { leaveForPage } from "@/lib/ui/leaveForPage"
import { hueFor } from "@/lib/campHue"
import { PROFILE_HREF, SETTINGS_PLACES } from "@/lib/adminSections"
import { useJumpFlash } from "@/hooks/useJumpFlash"
import { SETTINGS_FIELDS } from "@/lib/settingsFields"

afterEach(cleanup)

// Its sections are a chunk of their own, which the shell warms once the first screen has settled
// (components/profile/profileSections, fluid-14): warmed before the tests (V-138), never inside one. So is the jump's
// watch (hooks/jumpSeek), which a jump fetches as it starts: its timing case measures the watch, not its fetch.
warmBeforeTests(
  async () => (await import("@/components/profile/profileSections")).warmProfileSections(),
  async () => import("@/hooks/jumpSeek"),
)

// Drawn whole: the sections below Details come once the page's top has painted (components/profile/ProfilePage).
const renderPage = async () => {
  await act(async () => void render(<ProfileSettingsPage />))
  await waitFor(() => expect(document.getElementById("profile-security")).not.toBeNull())
}

const place = SETTINGS_PLACES.find((p) => p.href === PROFILE_HREF)!
// What the commit that opens Your profile may draw (the header, the identity band and Details): 99 components, most
// of them Details' six fields. It drew 235 when it drew the whole page (web LIVE wZ40m, 100195584).
const FIRST_PAINT_RENDERS = 99
// Every place a jump lands on (Search settings, the profile menu's "More colours"): the profile's cards, and Who knows.
const ANCHORS = [...new Set([...(place.cards ?? []).map((c) => c.id), "profile-who-knows"])]

describe("the profile page", () => {
  it("draws the identity band in the person's own hue, with their name, handle and address", async () => {
    await renderPage()
    const band = document.querySelector<HTMLElement>("[data-identity-band]")!
    const hue = hueFor("Sam Rivera")
    expect(band.dataset.hue).toBe(hue)
    expect(band.className).toContain(`hue-${hue}`)
    expect(within(band).getByText("Sam Rivera")).toBeInTheDocument()
    expect(within(band).getByText("@sam-rivera · visitor@demo.onemana.dev")).toBeInTheDocument()
    // The avatar's initials are the same hue, so the glow and the face agree.
    expect(within(band).getByText("SR").className).toContain(`hue-${hue}`)
    expect(within(band).getByRole("button", { name: "Set a status" })).toBeInTheDocument()
  })

  it("changes the theme from its cards, and the accent from its swatches", async () => {
    await renderPage()
    const themes = screen.getByRole("radiogroup", { name: "Theme" })
    fireEvent.click(within(themes).getByRole("radio", { name: "Dark" }))
    expect(setTheme).toHaveBeenCalledWith("dark")
    const accents = screen.getByRole("radiogroup", { name: "Accent colour" })
    expect(within(accents).getByRole("radio", { name: "OneCamp" })).toHaveAttribute("aria-checked", "true")
    fireEvent.click(within(accents).getByRole("radio", { name: "Blue" }))
    expect(setAccent).toHaveBeenCalledWith("blue")
  })

  it("lists passkeys as rows with where they live, when they were added and used, and Remove", async () => {
    await renderPage()
    const list = await screen.findByRole("list", { name: "Your passkeys" })
    const rows = within(list).getAllByRole("listitem")
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent(/Added .* · last used/)
    expect(rows[1]).toHaveTextContent("not used yet")
    expect(within(rows[0]).getByRole("button", { name: "Remove Passkey on Mac" })).toBeInTheDocument()
  })

  it("says two-step verification is on with the authenticator app", async () => {
    await renderPage()
    expect(await screen.findByText("On · authenticator app")).toBeInTheDocument()
  })

  it("keeps the ids Search settings lands on", async () => {
    await renderPage()
    for (const id of ["profile-appearance", "profile-calendar", "profile-security"]) {
      expect(document.getElementById(id), id).not.toBeNull()
    }
  })

  // The press on Settings draws what the first screen needs before it paints (fluid-14): on a computer the commit
  // that opened Your profile drew the whole page (959 components from the press until it settled, against 136 for
  // a phone's settings list), most of it below the first screen (the theme cards, the calendar, sign-in and
  // security), and Settings' heading waited for all of it. Now that commit draws the header, the identity band and
  // Details, and the sections below them come once it has painted, however warm their code is.
  it("draws only its header, identity band and Details before its first paint, and the sections below them after", async () => {
    renders.reset()
    act(() => void render(<ProfileSettingsPage />))
    const first = renders.count
    const drawn = renders.top(40)
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument()
    expect(document.getElementById("profile-details"), "Details").not.toBeNull()
    for (const id of ["profile-presence", "profile-who-knows", "profile-appearance", "profile-calendar", "profile-security"]) {
      expect(document.getElementById(id), `#${id} before the first paint`).toBeNull()
    }
    expect(first, `drawn before the first paint: ${drawn}`).toBeLessThanOrEqual(FIRST_PAINT_RENDERS)
    await waitFor(() => {
      for (const id of ["profile-presence", "profile-who-knows", "profile-appearance", "profile-calendar", "profile-security"]) expect(document.getElementById(id), `#${id}`).not.toBeNull()
    })
  })

  // The press on Settings draws the page's top once (fluid-14): the sections below Details that come later (their
  // own chunks) never draw the header, the identity band or Details again. Details' second draw is its form's own
  // ready pass (react-hook-form's isReady, in the commit), not the page's.
  it("draws its header, identity band and Details once, however the sections below them come", async () => {
    renders.reset()
    await renderPage()
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    for (const name of ["PageFrameHeader", "ProfileIdentityBand"]) expect(renders.of(name), `${name}: ${renders.top()}`).toBe(1)
    expect(renders.of("ProfileFieldsCard"), `ProfileFieldsCard: ${renders.top()}`).toBeLessThanOrEqual(2)
  })

  // Details' form draws its card once more inside the commit that mounts it (react-hook-form's isReady, before
  // the first paint): the six fields stay out of that draw, each drawing for its own state (fluid-14).
  it("draws each of Details' fields once as the page opens", async () => {
    renders.reset()
    await renderPage()
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(renders.of("FormLabel"), renders.top()).toBe(6)
  })

  // Opened from the profile menu, which takes focus out of itself as the row is picked (fluid-14), the page
  // starts with focus on its heading once painted, for keyboard and screen reader users; opened otherwise, not.
  it("starts on its heading when a menu row opened it", async () => {
    await renderPage()
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    const heading = screen.getByRole("heading", { level: 1 })
    expect(document.activeElement).not.toBe(heading)
    cleanup()
    leaveForPage()
    await renderPage()
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }))
  })

  // A jump still lands on each of them: the settings layout's useJumpFlash looks for the card, and watches for
  // it when it isn't drawn yet (hooks/jumpSeek).
  it.each(ANCHORS)("lands a jump to #%s", async (id) => {
    const into = vi.spyOn(Element.prototype, "scrollIntoView")
    window.history.replaceState(null, "", `#${id}`)
    function Landing() {
      useJumpFlash(PROFILE_HREF)
      return <ProfileSettingsPage />
    }
    try {
      await act(async () => void render(<Landing />))
      await waitFor(() => {
        const target = document.getElementById(id)
        expect(target, id).not.toBeNull()
        expect(into.mock.contexts).toContain(target!.closest("[data-setting-row]") ?? target)
      }, { timeout: 5_000 })
    } finally {
      window.history.replaceState(null, "", window.location.pathname)
      into.mockRestore()
    }
  })

  // A section that comes after the first paint is landed in the commit that draws it, not at the watch's next
  // look a quarter of a second later (hooks/jumpSeek): on a hard load of /app/settings/profile#profile-presence
  // the page showed its top for ~0.4 s after Presence had drawn, and a wheel, key or press in that time dropped
  // the jump (CODE-REVIEWER-842). Timed from Presence's arrival, so a busy machine's slow render can't hide it.
  // A link that names Presence as the page opens now draws it with the page (the cases below); the watch still lands
  // a jump that comes once the page has opened, before Presence has drawn (Search settings, asked on the page), and
  // whatever else draws late, which is what this times.
  it("lands a jump to #profile-presence as Presence draws, well before the watch's first look", async () => {
    const at: { drawn?: number; landed?: number } = {}
    const presence = () => document.getElementById("profile-presence")
    // Made before the page mounts, so it hears Presence arrive before the watch does.
    const arrival = new MutationObserver(() => void (at.drawn ??= presence() ? performance.now() : undefined))
    arrival.observe(document.body, { childList: true, subtree: true })
    const into = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      if (this === presence()) at.landed ??= performance.now()
    })
    function Landing() {
      useJumpFlash(PROFILE_HREF)
      return <ProfileSettingsPage />
    }
    try {
      // Opened with no link, then the jump, before the first frame: Presence comes after the jump has looked.
      act(() => void render(<Landing />))
      expect(presence(), "Presence before the first paint").toBeNull()
      act(() => {
        window.history.replaceState(null, "", "#profile-presence")
        window.dispatchEvent(new HashChangeEvent("hashchange"))
      })
      await waitFor(() => expect(at.landed, "Presence landed").toBeDefined(), { timeout: 5_000 })
      expect(at.drawn, "Presence drew").toBeDefined()
      expect(at.landed! - at.drawn!, "ms from Presence drawing to its landing").toBeLessThan(100)
    } finally {
      arrival.disconnect()
      window.history.replaceState(null, "", window.location.pathname)
      into.mockRestore()
    }
  })

  // A link that names a part below Details (`#<id>`: a deep link, a settings search hit) draws them in the commit
  // that opens the page, and the jump lands there, before any frame: on a hard load of
  // /app/settings/profile#profile-presence Presence came only after the first paint, and flashed 0.17-0.34 s after
  // the heading, where LIVE flashed it with the heading (FLUID-SETTINGS-3's probe, MAIN's ruling, fluid-14 deep-link
  // round). Every place below Details a jump lands on: the profile's cards, Who knows, and the rows Search settings
  // lands on (lib/settingsFields).
  const LINKED = [...ANCHORS.filter((id) => id !== "profile-details"), ...SETTINGS_FIELDS.filter((f) => f.place === place.key).map((f) => f.id)]
  it.each(LINKED)("draws the sections below Details with the page, landed on, when a link names #%s", (id) => {
    const into = vi.spyOn(Element.prototype, "scrollIntoView")
    window.history.replaceState(null, "", `#${id}`)
    function Landing() {
      useJumpFlash(PROFILE_HREF)
      return <ProfileSettingsPage />
    }
    try {
      act(() => void render(<Landing />))
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument()
      expect(document.querySelector("[data-profile-below-room]"), "the room kept for them").toBeNull()
      expect(document.getElementById("profile-presence"), "Presence").not.toBeNull()
      // A card is there, landed on in that commit; a row that waits for its own data (Who knows' setting) is
      // watched for as it comes (hooks/jumpSeek).
      const target = document.getElementById(id)
      if (ANCHORS.includes(id)) expect(target, `#${id}`).not.toBeNull()
      if (target) expect(into.mock.contexts, `#${id} landed before the first frame`).toContain(target.closest("[data-setting-row]") ?? target)
    } finally {
      window.history.replaceState(null, "", window.location.pathname)
      into.mockRestore()
    }
  })

  // Every other open keeps them for after the first paint: a link to Details, drawn first, or to nothing here.
  it.each(["profile-details", "nothing-here"])("keeps the sections below Details for after the first paint when a link names #%s", (id) => {
    window.history.replaceState(null, "", `#${id}`)
    try {
      act(() => void render(<ProfileSettingsPage />))
      expect(document.getElementById("profile-details"), "Details").not.toBeNull()
      expect(document.querySelector("[data-profile-below-room]"), "the room kept for them").not.toBeNull()
      expect(document.getElementById("profile-presence"), "Presence before the first paint").toBeNull()
    } finally {
      window.history.replaceState(null, "", window.location.pathname)
    }
  })
})
