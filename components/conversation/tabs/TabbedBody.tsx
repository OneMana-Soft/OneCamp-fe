"use client"

import { lazyPart } from "@/lib/lazy/lazyPart"

// The strip and the open tab are chunks of their own (the conversation's
// header is hot): the strip comes with the conversation, after its first
// draw, and an open tab's view (a doc, a board, a table) with its opening.
// The strip's room (its 40 px and its line) is held from the first frame,
// here while its code comes and by the strip while its answer does, so the
// messages under it never move when it lands.
// That room and this loader are all the conversation's first load holds of
// its tabs: which tab is open, and hiding the messages under it, come with
// the strip's code (TabsAndPanel). So the body is never wrapped here, and a
// channel's or a group's page carries no state or markup of its own for its
// tabs (CHAT-B16-8: their first load within +300 B gzip of the build before).
const StripRoom = () => <div aria-hidden="true" className="h-10 shrink-0 border-b border-line bg-sheet" />

/**
 * A channel's or a group DM's tabs (chat B16), placed first in its body,
 * under the header: what follows it (the messages and the composer) is the
 * body an open tab takes the place of (TabsAndPanel). The conversation is
 * the one the page's composers write to (ConversationView's host).
 */
export const TabbedBody = lazyPart(() => import("./TabsAndPanel").then((m) => m.TabsAndPanel), { placeholder: StripRoom }).Part
