// A COPY of lucide's Bookmark icon as lib/icons hands it out
// (lucide-react/dist/esm/icons/bookmark.js, lucide-react 0.474.0, ISC), drawn
// by lucide's own createLucideIcon, for the table's More menu, "Version
// history". Why a copy (MAIN 02:5x 3 Dec, W2's import-edge cut): the menus'
// chunk importing the original put it in one more chunk group, and Turbopack
// regrouped it, which moved the app layout's chunks on every route. This copy
// rides in the menus' own lazy chunk, which already reaches createLucideIcon,
// and keeps the icon's module off the layout's chunk groups.
// tableMenuIcons.test.tsx draws the original and this copy with the same props
// and goes red when the original changes and the copy doesn't.

import { createLucideIcon } from "lucide-react"

export const Bookmark = createLucideIcon("Bookmark", [["path", { d: "m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z", key: "1fy3hk" }]])
