import { once } from "@/lib/lazy/once"
import type MessageMoreMenu from "@/components/MessageDesktopHover/messageMoreMenu"

// The More menu's open body is a chunk of its own (moreMenuChunk.test.ts). Its
// loader lives here, apart from the trigger, so what fetches it ahead of a
// press imports nothing but the body's drawing pieces: the tests' setup asks
// here before any test, as a pointer near More does.

let body: typeof MessageMoreMenu | undefined
/** The open menu (messageMoreMenu), once its chunk is here. */
export const loadedMenu = () => body
/** Fetches the open menu's chunk, once (again after a failed fetch). */
export const loadMenu = once(() => import("@/components/MessageDesktopHover/messageMoreMenu").then((m) => (body = m.default)))
