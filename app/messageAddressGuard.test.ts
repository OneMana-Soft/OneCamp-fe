import { describe, expect, it } from "vitest"
import { readFileSync, readdirSync, statSync } from "fs"
import path from "path"

// A MESSAGE KNOWS ITS CONVERSATION FROM ITS LIST, NEVER FROM THE ADDRESS
// (UX review 7 Dec, A5). A desktop channel or DM row took its conversation's
// id from the page address (usePathname().split("/")[3]); with a second
// conversation open beside it (split view), or on any page that isn't the
// conversation's own, Reply, its attachments and its thread went to the
// wrong conversation. A row, a thread, a composer and a message's menus are
// handed their conversation by the list that draws them (ConversationRows
// gives every kind's rows its ref), so none of them reads the address.

/** Message components: rows, threads, composers and a message's own menus. */
const SCOPE: RegExp[] = [
    /^components\/(channel|chat|groupChat)\/[^/]*[Mm]essage[^/]*\.tsx$/,
    /^components\/(message|mobileMessage|mobilePost|mobileChatMessage|textInput|MessageDesktopHover)\//,
    /^components\/rightPanel\/[^/]*Comments\.tsx$/,
    /^components\/conversation\/[^/]*(Rows|ReplyBox)\.tsx$/,
]

/** What reads the address. */
const ADDRESS = /\b(usePathname|useParams|useSearchParams)\s*\(|\bwindow\.location\.pathname\b/

function sources(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const p = path.join(dir, name)
        if (statSync(p).isDirectory()) sources(p, out)
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
    }
    return out
}

const code = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

describe("message components take their conversation from props", () => {
    const files = sources("components").filter((f) => SCOPE.some((r) => r.test(f)))

    it("finds the message components it rules over", () => {
        for (const f of ["components/channel/chanelMessage.tsx", "components/chat/chatMessage.tsx", "components/chat/chatMessageMobile.tsx", "components/conversation/ThreadReplyBox.tsx"]) {
            expect(files).toContain(f)
        }
    })

    it("none reads the page address", () => {
        expect(files.filter((f) => ADDRESS.test(code(f))), "hand the conversation in as a prop (the list knows it); the address may be another conversation's").toEqual([])
    })
})

describe("who may delete whose message is the same on a phone as on a computer", () => {
    // lib/conversation/messageActions canDo("delete"): the author, or a
    // channel admin. Both the computer's menu and the phone's sheet ask it,
    // so a channel's list must be told whether the reader is its admin: the
    // phone's channel page drew its list without it, and an admin could not
    // delete anyone else's message there.
    it("every channel page hands its list the admin flag", () => {
        const hosts = sources("components/channel").filter((f) => /<ConversationMessages\b/.test(code(f)))
        expect(hosts.length).toBeGreaterThanOrEqual(2)
        const without = hosts.filter((f) => [...code(f).matchAll(/<ConversationMessages\b[^>]*>/g)].some((m) => !/\bisAdmin=/.test(m[0])))
        expect(without).toEqual([])
    })
})
