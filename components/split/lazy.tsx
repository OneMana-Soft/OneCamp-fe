"use client"

import dynamic from "next/dynamic"
import { lazyPart } from "@/lib/lazy/lazyPart"

// Split view's pieces, the drag code among them, load with the first pane.
// The pills are lazy parts: they show once their code is in, and the page
// around them never waits for it.

const Sheet = () => <div className="app-sheet h-full w-full animate-pulse" />
export const SplitPane = dynamic(() => import("./SplitPane").then((m) => m.SplitPane), { loading: Sheet })
export const FocusPill = lazyPart(() => import("./FocusPill").then((m) => m.FocusPill)).Part
export const TuckedViews = lazyPart(() => import("./TuckedViews").then((m) => m.TuckedViews)).Part
export const SplitArrange = dynamic(() => import("./SplitArrange").then((m) => m.SplitArrange), { ssr: false })
// A call's own page (the shell's meeting branch): the frame until it's in.
export const MeetingSplit = dynamic(() => import("./MeetingSplit").then((m) => m.MeetingSplit), { loading: () => <div className="app-frame h-dvh w-full" /> })
// A doc's and a project's view, each loaded the first time it is shown, ONE
// lazy entry each: a split pane (./SplitPane) and a conversation's doc or
// project tab (conversation/tabs/TabPanel) both draw these. The import() is
// issued here, in the layout's own module, so each view's group (a doc's view
// and its editor, a project's board and the task panel's parts) is cut once.
// Issued from the tab's code, which loads in five places, Turbopack cut a copy
// of each group per place: about 720 KB gzip more across the build.
const Pulse = () => <div className="h-full w-full animate-pulse bg-press" />
export const DocView = dynamic(() => import("@/components/views/DocView").then((m) => m.DocView), { loading: Pulse })
export const ProjectView = dynamic(() => import("@/components/views/ProjectView").then((m) => m.ProjectView), { loading: Pulse })
