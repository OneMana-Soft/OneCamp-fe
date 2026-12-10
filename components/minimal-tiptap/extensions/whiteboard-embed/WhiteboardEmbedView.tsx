"use client"

import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import { drawnSelected } from "@/components/minimal-tiptap/utils"
import { WhiteboardEmbed } from "./WhiteboardEmbed"

/** A whiteboard in a doc: the embed (WhiteboardEmbed) in its block. */
export function WhiteboardEmbedView({ node, editor, selected }: NodeViewProps) {
  return (
    <NodeViewWrapper data-whiteboard-embed="">
      <WhiteboardEmbed boardId={node.attrs.boardId || ""} selected={drawnSelected(editor, selected)} />
    </NodeViewWrapper>
  )
}
