/**
 * "Go to" keys, as Linear and GitHub have them: press G, then a letter, to go
 * somewhere without the mouse. Pure, for its test.
 */
import {
  app_board_path,
  app_calendar_path,
  app_channel_path,
  app_chat_path,
  app_doc_path,
  app_home_path,
  app_inbox_path,
  app_mail_path,
  app_later_path,
  app_my_task_path,
  app_project_path,
} from "@/types/paths"

export const GO_KEYS: { key: string; to: string; label: string }[] = [
  { key: "h", to: app_home_path, label: "Home" },
  { key: "c", to: app_channel_path, label: "Channels" },
  { key: "m", to: app_chat_path, label: "Direct messages" },
  { key: "i", to: app_inbox_path, label: "Inbox" },
  { key: "t", to: app_my_task_path, label: "My tasks" },
  // A kept alias: G A opened Activity, which is Inbox now (design v3, N1).
  { key: "a", to: app_inbox_path, label: "Inbox" },
  { key: "f", to: `${app_inbox_path}?tab=threads`, label: "Threads" },
  { key: "e", to: app_mail_path, label: "Mail" },
  { key: "l", to: app_later_path, label: "Later" },
  { key: "d", to: app_doc_path, label: "Docs" },
  { key: "b", to: app_board_path, label: "Boards" },
  { key: "p", to: app_project_path, label: "Projects" },
  { key: "k", to: app_calendar_path, label: "Calendar" },
]

/** How long after G the second key still counts. */
export const GO_WINDOW_MS = 1200

/**
 * When G was pressed and is still waiting for its letter. Shared, so other
 * single-letter keys stand aside meanwhile: G then T is My Tasks, not "tags"
 * on the task a list has highlighted.
 */
let goArmedAt = 0
export const armGo = (now: number) => {
  goArmedAt = now
}
export const disarmGo = () => {
  goArmedAt = 0
}
export const goArmed = (now: number = Date.now()) => goArmedAt > 0 && now - goArmedAt < GO_WINDOW_MS

/**
 * Pages whose own keys take G, where G then a letter goes nowhere: a
 * whiteboard, whose tools are single letters (L is its line tool, so G then L
 * must not leave the board), and the calendar, where G is Google Calendar's
 * "Go to a date". Pure.
 */
export function pageTakesG(pathname: string): boolean {
  return /^\/app\/board\/./.test(pathname) || /^\/app\/calendar\/?$/.test(pathname)
}

/** Where G then `key` goes, or null. */
export function goTarget(key: string): string | null {
  return GO_KEYS.find((g) => g.key === key.toLowerCase())?.to ?? null
}

/**
 * Whether keys belong to something else: what the person is typing in, or a
 * surface with its own single-letter keys (the whiteboard's tools: L is its
 * line tool, so G then L must not leave the board).
 */
export function isTyping(el: Element | null): boolean {
  if (!el) return false
  const h = el as HTMLElement
  return h.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(h.tagName) || !!h.closest?.('[contenteditable="true"], .excalidraw, [data-no-go-keys]')
}
