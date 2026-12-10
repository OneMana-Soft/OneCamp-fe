import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"

let aiOn = true
let admin = true
let caps: string[] = []
const pushed: string[] = []
// Your stars, as the sidebar's store has them, and the boards you opened lately (miro-46).
let starredPlaces: unknown[] | undefined
let recentPlaces: unknown = undefined

vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
    useAIAvailable: () => aiOn,
    useFeature: () => aiOn,
}))
vi.mock("@/hooks/useCapabilities", () => ({
    useCapabilities: () => ({ can: (c: string) => caps.includes(c) }),
}))
vi.mock("@/hooks/useFetch", () => ({
    useFetchOnlyOnce: () => ({ data: { data: { user_is_admin: admin, user_uuid: "u1", user_name: "Sam Rivera" } } }),
    useFetch: (key: string) => (key.startsWith("/places/recent?resource_kind=board") ? { data: recentPlaces } : { data: undefined }),
}))
vi.mock("@/hooks/useLogout", () => ({ useLogout: () => ({ logout: () => {} }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (p: string) => pushed.push(p) }) }))
vi.mock("@/components/activeTheme/activeTheme", () => ({ useThemeConfig: () => ({ activeTheme: "onecamp", setActiveTheme: () => {} }) }))
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme: (t: string) => themeSet.push(t) }) }))
vi.mock("@/components/invite/MemberInviteDialog", () => ({ MemberInviteDialog: () => null }))
let focusUntil: Date | null = null
let pausedUntil: Date | null = null
let themeSet: string[] = []
const started: number[] = []
const ended: number[] = []
vi.mock("@/hooks/usePauseNotifications", () => ({ usePauseNotifications: () => ({ pausedUntil, focusUntil }) }))
const dispatched: unknown[] = []
// The store holds your stars and nothing else: any other read finds nothing, as it did before.
vi.mock("react-redux", () => ({ useSelector: (pick: (s: unknown) => unknown) => {
    try {
        return pick({ users: { userSidebar: { userStarred: starredPlaces } } })
    } catch {
        return undefined
    }
}, useDispatch: () => (a: unknown) => dispatched.push(a) }))
vi.mock("@/hooks/useFocusTime", () => ({
    useFocusTime: () => ({ start: async () => (started.push(1), true), end: async () => (ended.push(1), true), busy: false }),
}))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/components/navigationBar/mobile/phoneSelfAvatar", () => ({
    PhoneSelfAvatar: ({ focus, paused }: { focus?: boolean; paused?: boolean }) => <span data-avatar="" data-focus={focus || undefined} data-paused={paused || undefined} />,
}))
let pauseSheet: { open: boolean; onOpenChange: (o: boolean) => void } | null = null
vi.mock("@/components/notifications/PauseNotificationsDialog", () => ({
    PauseNotificationsDialog: (p: { open: boolean; onOpenChange: (o: boolean) => void }) => {
        pauseSheet = p
        return p.open ? <div data-testid="pause-sheet" /> : null
    },
    pauseMenuLabel: () => "Pause notifications…",
}))

import { UserProfileDrawer } from "@/components/drawers/userProfileDrawer"

beforeEach(() => {
    aiOn = true
    admin = true
    caps = []
    pushed.length = 0
    starredPlaces = undefined
    recentPlaces = undefined
    focusUntil = null
    pausedUntil = null
    themeSet = []
    started.length = 0
    ended.length = 0
})
afterEach(cleanup)

const open = () => render(<UserProfileDrawer drawerOpenState={true} setOpenState={() => {}} />)

describe("the mobile More drawer", () => {
    // Five cells of bottom bar plus this drawer is the whole of mobile
    // navigation, so anything missing here is missing from the phone.
    it("carries Tables, which had no door on a phone at all", () => {
        open()
        expect(screen.getByText("Tables")).toBeTruthy()
    })

    it("does not spend a row on Channels, which is in the bottom bar", () => {
        open()
        expect(screen.queryByText("Channels")).toBeNull()
    })

    it("gets an admin to Admin without going via the org avatar", () => {
        open()
        expect(screen.getByText("Admin")).toBeTruthy()
    })

    it("shows no Admin row to everyone else", () => {
        admin = false
        open()
        expect(screen.queryByText("Admin")).toBeNull()
    })

    it("reaches what the AI did in your name", () => {
        open()
        expect(screen.getByText("AI activity")).toBeTruthy()
    })

    // The AI-free edition has no AI routes, so a door to them is a door to a
    // failure the user only discovers after tapping.
    it("offers no AI anywhere when the server has none", () => {
        aiOn = false
        open()
        expect(screen.queryByText("AI activity")).toBeNull()
        expect(screen.queryByText("Agents & skills")).toBeNull()
        expect(screen.getByText("Tables")).toBeTruthy()
    })

    it("keeps the agent builder behind its capability as well as AI", () => {
        open()
        expect(screen.queryByText("Agents & skills")).toBeNull()
    })

    it("groups the rows rather than stacking a dozen unrelated ones", () => {
        open()
        for (const section of ["Work", "AI", "Workspace"]) {
            expect(screen.getByText(section), `no ${section} heading`).toBeTruthy()
        }
    })

    // The dark-mode row was a button with the Switch, itself a button, inside
    // it: invalid markup, two overlapping hit targets on a phone, and an
    // accessible name assistive tech reads twice.
    it("nests no control inside another", () => {
        open()
        expect(document.querySelectorAll("button button").length).toBe(0)
    })

    // Design v3 (Ph3, M2): one row with a three-way choice. A "Dark mode"
    // switch could not say "match my device", which is the default.
    it("sets the theme with a three-way choice named Theme", () => {
        open()
        const group = screen.getByRole("radiogroup", { name: "Theme" })
        expect(document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent).toBe("Theme")
        const radios = within(group).getAllByRole("radio")
        expect(radios.map((r) => r.getAttribute("title"))).toEqual(["Light", "Dark", "Match my device"])
        fireEvent.click(radios[1])
        expect(themeSet).toEqual(["dark"])
    })

    // The account menu's theme colours (hub P2), each a 44px target here.
    it("offers the six theme colours at a finger's size, spread to the row's edges", () => {
        open()
        const colours = screen.getByRole("radiogroup", { name: "Theme colour" })
        const swatches = [...colours.querySelectorAll("[data-theme-swatch]")]
        expect(swatches).toHaveLength(6)
        // A 24px circle touched as 44 (2.5 × 4 = 10px past each side).
        for (const s of swatches) expect(s.className).toMatch(/\bsize-6\b[\s\S]*after:-inset-2\.5/)
    })
})

describe("the More sheet's You section", () => {
    it("comes first, with you, your state and the things you set about yourself", () => {
        open()
        const headings = ["You", "Work", "Workspace"].map((t) => screen.getByText(t))
        expect(headings[0].compareDocumentPosition(headings[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        const you = screen.getByRole("button", { name: /^Your profile: Sam Rivera, Active/ })
        fireEvent.click(you)
        expect(pushed).toEqual(["/app/profile"])
        expect(screen.getByRole("button", { name: /^Start focus time/ })).toBeTruthy()
        expect(screen.getByRole("button", { name: /^Pause notifications/ })).toBeTruthy()
    })

    it("starts an hour of focus from the row", async () => {
        open()
        fireEvent.click(screen.getByRole("button", { name: /^Start focus time/ }))
        await Promise.resolve()
        expect(started).toEqual([1])
    })

    it("says you are in focus, and rings your avatar, while you are", () => {
        focusUntil = new Date(Date.now() + 30 * 60_000)
        open()
        expect(document.querySelector("[data-you-status]")?.textContent).toMatch(/^In focus until /)
        expect(document.querySelector("[data-avatar]")?.hasAttribute("data-focus")).toBe(true)
        expect(screen.queryByRole("button", { name: /^Start focus time/ })).toBeNull()
    })

    // The owner (23 Oct 2026): "End focus button is not working". In focus, the
    // row opened the pause sheet, which can't end focus time: the phone had no End.
    it("ends focus time from the row while you are in it", async () => {
        focusUntil = new Date(Date.now() + 30 * 60_000)
        open()
        fireEvent.click(screen.getByRole("button", { name: /^End focus time.*In focus until / }))
        await Promise.resolve()
        expect(ended).toEqual([1])
        expect(started).toEqual([])
        expect(screen.queryByTestId("pause-sheet")).toBeNull()
    })

    it("says notifications are paused, and badges your avatar", () => {
        pausedUntil = new Date(Date.now() + 60 * 60_000)
        open()
        expect(document.querySelector("[data-you-status]")?.textContent).toMatch(/^Notifications paused until /)
        expect(document.querySelector("[data-avatar]")?.hasAttribute("data-paused")).toBe(true)
    })

    it("ends with Sign out in danger ink, on no red fill", () => {
        open()
        const out = screen.getByRole("button", { name: "Sign out" })
        expect(out.className).toMatch(/text-danger-ink/)
        expect(out.className).not.toMatch(/bg-destructive/)
    })

    // A phone had no way to set a status short of Settings > Profile; the
    // desktop's profile menu has it first.
    it("sets your status from the sheet, as the profile menu does", () => {
        const setOpen = vi.fn()
        dispatched.length = 0
        render(<UserProfileDrawer drawerOpenState={true} setOpenState={setOpen} />)
        fireEvent.click(screen.getByRole("button", { name: "Set a status" }))
        expect(dispatched).toContainEqual(expect.objectContaining({ payload: expect.objectContaining({ key: "userStatusUpdate" }) }))
        expect(setOpen).toHaveBeenCalledWith(false)
    })

    // The sheet unmounts when it closes, and the pause sheet lived inside it:
    // the row opened it and closed the sheet in one go, so on a phone
    // "Pause notifications…" did nothing at all.
    it("hands over to the pause sheet, and closes only once that is done", async () => {
        const setOpen = vi.fn()
        render(<UserProfileDrawer drawerOpenState={true} setOpenState={setOpen} />)
        fireEvent.click(screen.getByRole("button", { name: "Pause notifications…" }))
        // The pause sheet loads with its first open (next/dynamic).
        expect(await screen.findByTestId("pause-sheet")).toBeTruthy()
        expect(setOpen).not.toHaveBeenCalled()
        act(() => pauseSheet!.onOpenChange(false))
        expect(setOpen).toHaveBeenCalledWith(false)
        expect(screen.queryByTestId("pause-sheet")).toBeNull()
    })
})

describe("the More menu's look", () => {
    it("is the v3 sheet: pop, e4, no border, a 32% scrim and a 36x5 grabber", () => {
        open()
        const sheet = document.querySelector("[data-phone-sheet]") as HTMLElement
        // Every sheet's look now (components/ui/drawer, design v3 mobile C5):
        // no border class at all, and the grabber drawn by app/phone.css.
        expect(sheet.className.split(/\s+/)).toEqual(expect.arrayContaining(["bg-pop", "shadow-e4"]))
        expect(sheet.className.split(/\s+/)).not.toContain("border")
        expect(sheet.getAttribute("data-detent")).toBe("large")
        expect(sheet.querySelector("[data-drawer-handle]")?.hasAttribute("data-v3-grabber")).toBe(true)
        const scrim = document.querySelector("[data-vaul-overlay]") as HTMLElement
        expect(scrim.className).toContain("bg-[rgb(10_11_14/0.32)]")
    })

    // Group labels were uppercase and tracked; DESIGN.md keeps labels read on
    // every visit in sentence case. Places sit on a tile in their hue (the
    // playful layer), the same hue wherever that place is listed.
    it("labels its groups in sentence case", () => {
        open()
        for (const label of ["Work", "AI", "Workspace"]) {
            const el = screen.getByText(label)
            expect(el.className, label).not.toMatch(/uppercase|tracking/)
        }
    })

    it("sets each place on a tile in its own hue, and leaves Sign out plain", () => {
        caps = ["agent.manage", "workflow.manage", "invitation.create"]
        open()
        const tileOf = (name: string) => {
            const b = screen.getByRole("button", { name: new RegExp(`^${name}`) })
            return b.querySelector("span[aria-hidden='true']")
        }
        expect(tileOf("My tasks")?.className).toContain("hue-moss")
        expect(tileOf("Calendar")?.className).toContain("hue-sun")
        expect(tileOf("AI activity")?.className).toContain("hue-agent")
        expect(tileOf("Sign out")).toBeNull()
        expect(screen.getByRole("button", { name: /^Your profile/ })).toBeTruthy()
        // A row is 44px.
        expect(screen.getByRole("button", { name: /^My tasks/ }).className.split(/\s+/)).toContain("h-11")
    })
})

// Starred and recent boards on a phone (miro-46): the phone has no sidebar, so
// its More carries the sidebar's Starred places and Recent boards, each only
// when it has something, each row opening its place.
describe("the More sheet's places", () => {
    const place = (resource_kind: string, resource_uuid: string, title: string) => ({ kind: "star", resource_kind, resource_uuid, position: "", title, href: `/app/${resource_kind}/${resource_uuid}` })

    it("lists what you starred, docs and boards, and opens one with a tap", () => {
        starredPlaces = [place("doc", "d1", "Launch plan"), place("board", "b1", "Q4 launch")]
        open()
        const label = screen.getByText("Starred")
        expect(label).toBeTruthy()
        expect(screen.getByRole("button", { name: /Launch plan/ })).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: /Q4 launch/ }))
        expect(pushed).toEqual(["/app/board/b1"])
    })

    it("lists the boards you opened lately, newest first", () => {
        recentPlaces = { data: { places: [{ ...place("board", "b2", "Retro"), kind: "recent" }, { ...place("board", "b1", "Q4 launch"), kind: "recent" }] } }
        open()
        expect(screen.getByText("Recent boards")).toBeTruthy()
        const rows = screen.getAllByRole("button").map((b) => b.textContent)
        expect(rows.indexOf("Retro")).toBeLessThan(rows.indexOf("Q4 launch"))
        fireEvent.click(screen.getByRole("button", { name: /Retro/ }))
        expect(pushed).toEqual(["/app/board/b2"])
    })

    // DESIGN-BUILD-119 F1: above Work, the places pushed Calendar, Docs, Boards and Tables below the sheet's cut at
    // rest, with no cue. Work's doors come first; the places follow them.
    it("keeps Work's doors first: Starred and Recent boards come after Tables", () => {
        starredPlaces = [place("board", "b1", "Q4 launch")]
        recentPlaces = { data: { places: [{ ...place("board", "b2", "Retro"), kind: "recent" }] } }
        open()
        const rows = screen.getAllByRole("button").map((b) => b.textContent)
        expect(rows.indexOf("Tables")).toBeGreaterThan(-1)
        expect(rows.indexOf("Tables")).toBeLessThan(rows.indexOf("Q4 launch"))
        expect(rows.indexOf("Tables")).toBeLessThan(rows.indexOf("Retro"))
    })

    it("shows neither heading when there is nothing, and stays quiet while the recent read fails or is offline", () => {
        starredPlaces = []
        recentPlaces = undefined
        open()
        expect(screen.queryByText("Starred")).toBeNull()
        expect(screen.queryByText("Recent boards")).toBeNull()
        expect(screen.getByText("Work")).toBeTruthy()
    })

    // fluid-02: the tab bar renders again on every move, and vaul's Root reads
    // window.innerWidth in each render, so the closed sheet made a phone lay
    // out the new page inside the route's commit.
    it("stays out of its parent's renders while its props hold, so a move never reads the window's width", () => {
        const setOpen = vi.fn()
        let reads = 0
        const own = Object.getOwnPropertyDescriptor(window, "innerWidth")
        const width = window.innerWidth
        Object.defineProperty(window, "innerWidth", { configurable: true, get: () => (reads++, width) })
        try {
            const { rerender } = render(<UserProfileDrawer drawerOpenState={false} setOpenState={setOpen} />)
            const mounted = reads
            expect(mounted).toBeGreaterThan(0)
            rerender(<UserProfileDrawer drawerOpenState={false} setOpenState={setOpen} />)
            rerender(<UserProfileDrawer drawerOpenState={false} setOpenState={setOpen} />)
            expect(reads).toBe(mounted)
        } finally {
            if (own) Object.defineProperty(window, "innerWidth", own)
        }
    })
})
