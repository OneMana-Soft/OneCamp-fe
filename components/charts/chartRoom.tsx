"use client"

import React from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils/helpers/cn"

// A chart's room while its code comes, and when it can't come: the app's one chart's (components/charts/svgChartPart) and
// the scatter's (components/charts/scatterPart). Both loaders' files ride in the chunk of every page that draws a chart,
// the Releases tab's burndown among them, which keeps the shared core out (app/releasesLazy.test.ts), so this file brings
// nothing but the Button.

/** A chart's place: about a plot's height, so what's under it doesn't move twice. */
const ROOM = "h-[220px] w-full"

/** A chart's room while its code comes, with the chart's own className. */
export function ChartRoom({ className }: { className?: string }) {
    return <div data-chart-room="" aria-busy="true" className={cn(ROOM, className)} />
}

/**
 * A chart whose code couldn't come: its room says so in the chart's own quiet ink (SvgChart's "Nothing to chart yet."),
 * with the words lazy pieces say (lib/lazy/pieceUnavailable) and Try again. It's drawn here, not with PieceUnavailable:
 * that row (LoadFailedRow) brings the notice bar and the failed-read toast, the shared core, and it put a copy of itself in
 * five more chunks and moved the chunks around them. A code fetch is no read, so there's no read's toast to keep quiet either.
 */
export function ChartFailed({ className, retry }: { className?: string; retry: () => void }) {
    return (
        // A column, so the words wrap in the room's width and Try again stays in view.
        <div data-chart-failed="" role="status" className={cn("flex flex-col items-start justify-center gap-3", ROOM, className)}>
            <p className="text-sm text-ink-2">Couldn&apos;t load this chart. Check your connection, then try again.</p>
            <Button type="button" variant="secondary" size="sm" onClick={retry}>
                Try again
            </Button>
        </div>
    )
}
