import { once } from "@/lib/lazy/once"

// SvgChart's one import(): all a first load has of charts (V-1320).
export const svgChartCode = once(() => import("@/components/charts/SvgChart"))

// A lazy view beside the chart's code; ready() puts its charts in.
export function withSvgChart<M extends { ready: () => Promise<boolean> }>(view: Promise<M>) {
  return Promise.all([view, svgChartCode().then(() => true, () => false)]).then(async ([m, ok]) => {
    if (ok) await m.ready()
    return m
  })
}
