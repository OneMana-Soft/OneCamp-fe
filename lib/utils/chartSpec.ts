// chartSpec.ts — pure, dependency-free parsing/normalization for the agent
// chart block. An agent (or any AI surface) can visualize data by emitting a
// fenced ```chart code block whose body is a small JSON spec; MarkdownMessage
// detects that fence, runs the body through normalizeChartSpec, and renders the
// result as a dependency-free inline SVG (see components/charts/SvgChart.tsx).
//
// This module is intentionally UI-free and total: it never throws and returns
// null for anything it can't turn into a safe, bounded chart, so a malformed or
// still-streaming block simply falls back to a plain code block. All limits are
// hard caps so a hostile/huge spec can't blow up the DOM or the render cost.
//
// Its code comes with SvgChart's, as one chunk (V-1320, lib/lazy/svgChartGuard): only SvgChart imports more than its types,
// and a caller with a spec to draw hands it to components/charts/svgChartPart's SpecChartPart, which normalizes it there.

import { MAX_DOTS } from "@/lib/utils/chartLimits";

/** "number" is one figure (its first series' first value); "scatter" is points, not series. */
export type ChartType = "bar" | "line" | "area" | "pie" | "number" | "scatter";

export interface ChartSeries {
    /** Optional series label, shown in the legend. */
    name?: string;
    values: number[];
}

/** The raw shape an agent emits inside a ```chart block (before validation). */
interface ChartSpecInput {
    type?: string;
    title?: string;
    labels?: unknown[];
    series?: unknown;
    /** Convenience: a single unnamed series may be given as `values` directly. */
    values?: unknown;
    /** Bar and area charts: each series on the ones before it. */
    stacked?: unknown;
    /** A scatter's points, {x, y, label}, and what its two axes measure. */
    points?: unknown;
    xLabel?: unknown;
    yLabel?: unknown;
}

/** A series ready to draw. Charts the app builds itself may also set how it's
 * drawn; an agent's spec can't (normalizeChartSpec never sets these). */
export interface NormalizedSeries extends Required<ChartSeries> {
    /** Line and area charts: draw only the first `upTo` points, for a series
     * that hasn't happened past them yet (a cycle's remaining work, to today). */
    upTo?: number;
    /** Line charts: a dashed line, for a guide such as an ideal pace. */
    dashed?: boolean;
    /** A CSS colour of the app's own, where a series means something (a
     * status). Otherwise the theme's chart colours, in turn. */
    color?: string;
    /** A bar chart's series drawn as a line over its bars (a combo chart). */
    kind?: "line";
    /** Drawn against an axis of its own at the right, for a measure of another scale. */
    axis?: "right";
}

/** One point of a scatter: its two numbers and its name. */
export interface ChartPoint {
    x: number;
    y: number;
    label: string;
}

/** A validated, bounded, render-ready chart. Every series has the same length
 * as `labels`, and every value is a finite number. */
export interface NormalizedChart {
    type: ChartType;
    title: string;
    labels: string[];
    series: NormalizedSeries[];
    /** Area and bar charts: each series a band (a segment) on top of the ones
     * before it (the first at the bottom), as a cumulative flow is drawn. */
    stacked?: boolean;
    /** A scatter's points (at most MAX_DOTS) and what its axes measure. */
    points?: ChartPoint[];
    xLabel?: string;
    yLabel?: string;
    /** What the value axis counts ("Tasks", "Hours"), written above it when
     * the title alone doesn't say. Charts the app builds set it; an agent's
     * spec can't. */
    unit?: string;
}

// Hard caps. Charts are meant to summarize, not to dump a whole dataset into
// the DOM, so we bound every dimension. Anything beyond a cap is truncated.
const MAX_POINTS = 60;
const MAX_SERIES = 8;
const MAX_TITLE = 120;
const MAX_LABEL = 40;
const MAX_NAME = 40;
export { MAX_DOTS };

const CHART_TYPES: ReadonlySet<string> = new Set(["bar", "line", "area", "pie", "number", "scatter"]);

function clampString(v: unknown, max: number): string {
    if (typeof v !== "string") return "";
    const t = v.trim();
    return t.length > max ? t.slice(0, max) : t;
}

// Coerce a value to a finite number. Accepts numbers and numeric strings
// (tolerating thousands separators / surrounding whitespace); everything else,
// including NaN/Infinity, becomes null so callers can decide how to fill.
function toFiniteNumber(v: unknown): number | null {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
        const cleaned = v.replace(/[,\s]/g, "");
        if (cleaned === "") return null;
        const n = Number(cleaned);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}

function asArray(v: unknown): unknown[] | null {
    return Array.isArray(v) ? v : null;
}

// Pull the list of series out of the input, tolerating the two shapes an agent
// might reasonably produce: an explicit `series` array of {name, values}, or a
// bare `values` array (a single unnamed series). A `series` given as a flat
// number array is also accepted as one unnamed series.
function extractRawSeries(input: ChartSpecInput): { name?: unknown; values: unknown[]; kind?: unknown; axis?: unknown }[] {
    const out: { name?: unknown; values: unknown[]; kind?: unknown; axis?: unknown }[] = [];

    const series = input.series;
    if (Array.isArray(series)) {
        // Flat number/string array => a single unnamed series.
        const looksFlat = series.every((e) => typeof e === "number" || typeof e === "string");
        if (looksFlat && series.length > 0) {
            out.push({ values: series });
        } else {
            for (const entry of series) {
                if (entry && typeof entry === "object") {
                    const e = entry as { name?: unknown; values?: unknown; kind?: unknown; axis?: unknown };
                    const values = asArray(e.values);
                    if (values) out.push({ name: e.name, values, kind: e.kind, axis: e.axis });
                }
            }
        }
    }

    if (out.length === 0) {
        const bare = asArray(input.values);
        if (bare) out.push({ values: bare });
    }

    return out;
}

/**
 * normalizeChartSpec turns arbitrary parsed JSON (or a raw JSON string) into a
 * safe, bounded NormalizedChart, or null when it can't (invalid JSON, no usable
 * numeric data, etc.). It never throws.
 */
export function normalizeChartSpec(raw: unknown): NormalizedChart | null {
    let input: ChartSpecInput | null = null;

    if (typeof raw === "string") {
        const t = raw.trim();
        if (t === "") return null;
        try {
            input = JSON.parse(t) as ChartSpecInput;
        } catch {
            return null;
        }
    } else if (raw && typeof raw === "object") {
        input = raw as ChartSpecInput;
    }
    if (!input || typeof input !== "object") return null;

    const type: ChartType = CHART_TYPES.has(String(input.type).toLowerCase())
        ? (String(input.type).toLowerCase() as ChartType)
        : "bar";
    const title = clampString(input.title, MAX_TITLE);
    if (type === "scatter") {
        const points: ChartPoint[] = [];
        for (const p of asArray(input.points) ?? []) {
            const o = (p ?? {}) as { x?: unknown; y?: unknown; label?: unknown };
            const x = toFiniteNumber(o.x);
            const y = toFiniteNumber(o.y);
            if (x !== null && y !== null && points.length < MAX_DOTS) points.push({ x, y, label: clampString(o.label, MAX_LABEL) });
        }
        return points.length ? { type, title, labels: [], series: [], points, xLabel: clampString(input.xLabel, MAX_NAME), yLabel: clampString(input.yLabel, MAX_NAME) } : null;
    }

    const rawSeries = extractRawSeries(input);
    if (rawSeries.length === 0) return null;

    // Determine the number of points from the raw labels and the longest series.
    const rawLabels = asArray(input.labels) ?? [];
    let points = Math.min(rawLabels.length, MAX_POINTS);
    for (const s of rawSeries) {
        points = Math.max(points, Math.min(s.values.length, MAX_POINTS));
    }
    if (points === 0) return null;

    // Labels: use provided labels, padding with 1-based indices when short.
    const labels: string[] = [];
    for (let i = 0; i < points; i++) {
        const l = clampString(rawLabels[i], MAX_LABEL);
        labels.push(l !== "" ? l : String(i + 1));
    }

    // Series: coerce every value to a finite number (non-finite/blank => 0) and
    // pad/truncate to `points`. Drop a series that has no finite value at all.
    const series: NormalizedSeries[] = [];
    for (let si = 0; si < rawSeries.length && series.length < MAX_SERIES; si++) {
        const rs = rawSeries[si];
        const values: number[] = [];
        let sawFinite = false;
        for (let i = 0; i < points; i++) {
            const n = toFiniteNumber(rs.values[i]);
            if (n !== null) sawFinite = true;
            values.push(n ?? 0);
        }
        if (!sawFinite) continue;
        series.push({
            name: clampString(rs.name, MAX_NAME) || `Series ${series.length + 1}`,
            values,
            ...(rs.kind === "line" ? { kind: "line" as const } : {}),
            ...(rs.axis === "right" ? { axis: "right" as const } : {}),
        });
    }
    if (series.length === 0) return null;

    // A pie chart is single-series by definition; keep only the first.
    const finalSeries = type === "pie" || type === "number" ? series.slice(0, 1) : series;

    return {
        type,
        title,
        labels,
        series: finalSeries,
        ...(input.stacked === true && (type === "bar" || type === "area") ? { stacked: true } : {}),
    };
}

/**
 * Round tick values for a value axis: a step of 1, 2, 2.5 or 5 times a power
 * of ten, from a round number at or below the data to one at or above it, so
 * an axis reads 0 2 4 6 rather than 0 1.38 2.75 4.13. Whole-number data
 * (counts) never gets a fractional step. Pure.
 */
export function niceTicks(min: number, max: number, count = 4, integers = false): number[] {
    // A flat series still gets an axis, as the chart draws it: one unit tall.
    if (!(max > min)) max = min + 1;
    const span = max - min;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw - 1e-12) ?? 10 * mag;
    if (integers) step = Math.max(1, Math.ceil(step));
    const lo = Math.floor(min / step + 1e-9) * step;
    const hi = Math.ceil(max / step - 1e-9) * step;
    const ticks: number[] = [];
    for (let i = 0; lo + i * step <= hi + step / 2; i++) {
        // Rounded to the step's precision, so 0.1 + 0.2 reads 0.3.
        ticks.push(parseFloat((lo + i * step).toPrecision(12)));
    }
    return ticks.length > 1 ? ticks : [lo, lo + step];
}

