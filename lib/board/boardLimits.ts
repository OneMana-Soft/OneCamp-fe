// How many (non-deleted) elements a board holds. Crossing the soft cap surfaces a one-time, non-blocking warning (the
// canvas); the hard cap is enforced by AI generation, which refuses to push a board past it (Ask AI's panel). These
// keep very large boards from degrading interactivity. A leaf on purpose: the AI panel is a chunk of its own, and a
// panel that read these from the canvas re-held the canvas's whole reach in its own chunk group (V-1254).

/** The soft cap: past it the canvas warns once. */
export const BOARD_WARN_ELEMENTS = 4000
/** The hard cap: AI generation never pushes a board past it. */
export const BOARD_MAX_ELEMENTS = 5000
