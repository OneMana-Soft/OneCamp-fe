/** Whether an element is a frame, Excalidraw's own or its magic one: its name is words on the board. */
export const isFrame = (el: { type: string }) => el.type === "frame" || el.type === "magicframe"
