"use client"

import React from "react"

import { ChartFailed, ChartRoom } from "@/components/charts/chartRoom"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import type { ScatterChartProps } from "@/components/charts/ScatterChart"

// The app's one scatter (ScatterChart) is fetched the first time one shows, wherever it shows: a table's or an AI
// answer's scatter (components/charts/SvgChart) and a report's or a dashboard's control chart
// (components/reports/insightParts). Every one draws through this one loader, so its code comes once, and a scatter
// whose code can't come says so in its own room, with Try again, never at the page's error boundary
// (lib/lazy/lazyPiece). Nothing else imports ScatterChart's code (lib/lazy/lazyStaticGuard). Its rooms are every
// chart's (components/charts/chartRoom).

const Scatter = lazyPiece(() => import("@/components/charts/ScatterChart").then((m) => ({ default: m.ScatterChart })), { failed: ChartFailed })

/** ScatterChart, drawn once its code has come; until then its room (with the chart's own className), and if it can't come, the room says so. */
export function ScatterPart(props: ScatterChartProps) {
    return (
        <React.Suspense fallback={<ChartRoom className={props.className} />}>
            <Scatter {...props} />
        </React.Suspense>
    )
}
