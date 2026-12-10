/**
 * What a message box's Ctrl/⌘+Shift+U sends its editor (Slack's "Hyperlink
 * selected text", blocks/text.ts slackKeys): the link bar (link-bar.tsx, or
 * the place that loads it, bubble-menu/link-bubble-menu.tsx) takes it and
 * opens its form on the chosen text, or at the caret with none chosen, to be
 * given an address.
 *
 * The event's name as a type alone: the key and both bars write the name,
 * checked against it (`satisfies`), so nothing here ships. A module of its
 * own, shared by the key and the bars, was cut into the message boxes' editor
 * chunks and re-merged the chat page's: 63 modules gained a copy (slack-11).
 */
export type LinkSelectionEvent = "onecamp:link-selection"
