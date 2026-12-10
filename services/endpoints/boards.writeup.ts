// The boards area's write-up slice (claude-boards-09 1, miro-30 2): Write this up on a selection, a frame or the whole
// board, from the board's lazy AI panel (components/board/useBoardWriteUp). A slice of its own (V-305), loaded only
// with the panel. The AI-free edition has neither route.
export enum BoardWriteUpRoutes {
  /** The preview: themes, decisions and actions of what is in scope, and where the doc will go. Writes nothing. */
  WriteUp = "/board/aiWriteUp",
  /** The doc, made of the previewed outline in one write. */
  WriteUpDoc = "/board/aiWriteUpDoc",
}
