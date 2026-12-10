"use client"

import * as React from "react"
import { NodeViewWrapper } from "@tiptap/react"
import type { NodeViewProps } from "@tiptap/react"
import { TableEmbed } from "./TableEmbed"

/** A table in a doc: the embed (TableEmbed) in its block, removable while the doc is edited. */
export const TableEmbedView: React.FC<NodeViewProps> = ({ node, editor, deleteNode, selected }) => (
  <NodeViewWrapper className="table-embed my-3" data-type="table-embed" contentEditable={false}>
    <TableEmbed tableId={String(node.attrs.tableId || "")} selected={selected} onRemove={editor?.isEditable ? () => deleteNode() : undefined} />
  </NodeViewWrapper>
)
