"use client"

import { useEffect, useSyncExternalStore } from "react"
import { ChartFailed, ChartRoom } from "@/components/charts/chartRoom"
import { svgChartCode } from "@/components/charts/svgChartCode"
import { lazyPart } from "@/lib/lazy/lazyPart"
import type { ChartPartProps } from "@/components/charts/SvgChart"

/**
 * The app's one chart (components/charts/SvgChart) and the spec it reads (lib/utils/chartSpec), drawn through this one
 * loader wherever they show: a dashboard's widgets, a project's reports, a release's and a cycle's burndown, a table's
 * chart view, a doc's chart block and an AI answer's query plan. Their code is ONE chunk, fetched the first time a chart
 * is drawn through its one fetch (components/charts/svgChartCode), and nothing else imports it (lib/lazy/svgChartGuard):
 * imported by those seven files, it was copied into sixteen chunks, and every byte a chart change added cost sixteen
 * times over (V-1320).
 *
 * A chart a page shows on first view never waits on its code: a lazy view's loader asks for the chart's code beside the
 * view's (svgChartCode's withSvgChart) and hands the view over once its `ready`, this file's warmSvgChart, says the code is
 * in. A doc's chart block (minimal-tiptap's chart-embed) asks after its view arrives instead: its loader is in every
 * editor's core, which never holds the chart's fetch (lib/lazy/svgChartGuard), so the view's own `ready` asks, one round
 * trip later, and the view is handed over once the code is in. A page whose charts are in its own code warms it as it is
 * first drawn, beside its figures, and keeps its own loading
 * look till the code settles (useSvgChartSettled). Once in, a chart draws at once, with no room first (lib/lazy/lazyPart:
 * React.lazy's Suspense holds its fallback a few hundred ms even then, lib/lazy/lazyView). While its code comes, its room
 * keeps the chart's place; if the code can't come, the room says so, with Try again (components/charts/chartRoom).
 */
const part = lazyPart<ChartPartProps>(() => svgChartCode().then((m) => m.ChartOf), { placeholder: ChartRoom, failed: ChartFailed })

/** SvgChart: handed a chart, it draws it; handed a `spec` as written, it reads it in the chart's chunk and draws it, or `fallback` if it's no chart. */
export const SvgChartPart = part.Part

/** Asks for the chart's code ahead (once; again after a failure): true once it's in, false if it can't come. Safe while rendering. */
export const warmSvgChart = part.warm

// Whether the chart's code has settled, in or failed, for the pages that wait on it. Kept here, not in lib/lazy/lazyPart:
// that file is in almost every route's first load, at its line (app/firstLoad.test.ts).
let settled = false
const waiting = new Set<() => void>()
const subscribe = (told: () => void) => {
  waiting.add(told)
  return () => void waiting.delete(told)
}
const settledNow = () => settled || part.isIn()
const notSettled = () => false
function settle() {
  settled = true
  waiting.forEach((told) => told())
}

/**
 * Whether the chart's code has settled, in or failed, asking for it if not (no on the server, as at hydration): a page whose
 * figures may land first keeps its own loading look till then, so no chart shows its room first; code that can't come
 * draws each chart's room saying so, with Try again.
 */
export function useSvgChartSettled(): boolean {
  const now = useSyncExternalStore(subscribe, settledNow, notSettled)
  useEffect(() => {
    if (!now) void warmSvgChart().then(settle)
  }, [now])
  return now
}
