// The drawing's (boardExcalidraw's) modules a canvas's parent may hold too, held by both canvases (boardCanvas,
// GuestBoardViewer) for the drawing's chunk shape (V-1167, boardPiecesChunk.test.ts "are cut once"). A lazy chunk's
// group is what its target reaches beyond what the parent already holds: when a guest's viewer did not hold
// excalidrawPart.ts, the drawing was cut once more for it, and every board library in it (layers, mind maps, cards,
// code blocks...) shipped once per cut. With both canvases holding it, every parent holds that part of the drawing.
// A bare import holds only a module the build can't prove free of side effects (excalidrawPart imports react): the
// build drops a bare import of a module that only declares, so lib/board/ids.ts and lib/board/viewport.ts are held,
// or not, by their real uses alone (V-1167's size table and V-1254's: the drawing's chunks are the same without
// them). The board page holds ids.ts no more (Ask AI's panel, its one user there, is a chunk of its own); viewport.ts
// is held by every parent but a call's stage, which does no view math ("are cut once" names it in LEFT).
import "@/components/board/excalidrawPart"
