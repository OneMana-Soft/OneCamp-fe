// The boards area's ask slice (claude-boards-03): Ask about this and What's missing? on a selection, a frame or the
// whole board, from the board's lazy AI panel (components/board/boardAIAsk). A slice of its own
// (services/endpoints/<area>.<slice>.ts, V-305): BoardsPost loads with every board route's first screen, and this
// route only with the panel.
export enum BoardAskRoutes {
  AskBoardContent = "/board/aiAsk",
}
