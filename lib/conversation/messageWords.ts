import { THREAD_WORD } from "@/lib/conversation/messageActions"

/**
 * A message's actions, registered once (slack-11 H4): their words, in the menu's order, and the menu's rule.
 * The toolbar, the More menu, the phone's sheet (its own short words) and the keys (messageFocusKeys) draw them.
 *
 * The words come only with what draws them once a message is opened up: the open More menu (messageMoreMenu),
 * the phone's sheet and the keys, each a chunk of its own, so no first load carries this table (MAIN 23:0x 2 Dec,
 * moreMenuChunk.test). The rule stays with the trigger (lib/conversation/messageActions), and so does the one
 * word a first load draws, the toolbar's thread button: the table takes it from there, so it has one source.
 */
export const MESSAGE_WORDS = {
  thread: THREAD_WORD,
  react: "Add a reaction",
  save: "Save for later",
  quote: "Reply here",
  forward: "Forward",
  "copy-link": "Copy link",
  task: "Make a task",
  request: "Add as a request",
  remind: "Remind me…",
  pin: "Pin message",
  unread: "Mark unread",
  "copy-text": "Copy text",
  follow: "Follow thread",
  edit: "Edit message",
  delete: "Delete message",
}
