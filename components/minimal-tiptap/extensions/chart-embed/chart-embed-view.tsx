"use client"

import React from "react"
import { NodeViewWrapper } from "@tiptap/react"
import type { NodeViewProps } from "@tiptap/react"
import { SvgChartPart, warmSvgChart } from "@/components/charts/svgChartPart"

/** Awaited by this view's loader (chart-embed.ts) before it hands the view over: the block's chart draws at once. */
export const ready = warmSvgChart

// ChartEmbedView renders the inline chart for a chartEmbed node. It reuses the
// same spec reader and SvgChart as the AI chat bubble (SvgChart's SpecChart, read
// in the chart's own chunk, V-1320), so a chart looks identical whether it
// appears in the assistant panel or in a channel/DM message. The node's `spec`
// attribute is the raw JSON string; if it can't be normalized into a safe,
// bounded chart the node renders nothing (rather than a broken box), which also
// makes a stale/garbled spec harmless.
export const ChartEmbedView: React.FC<NodeViewProps> = ({ node }) => {
  const raw = String(node.attrs.spec || "")

  return (
    <NodeViewWrapper className="chart-embed" data-drag-handle={false}>
      <div contentEditable={false}>
        <SvgChartPart spec={raw} />
      </div>
    </NodeViewWrapper>
  )
}
