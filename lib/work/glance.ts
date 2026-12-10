/**
 * A project's glance (GET /project/{id}/glance): how many of its tasks are
 * open, done, overdue and due this week, counted by the server over the tasks
 * its board list shows the reader, in the reader's day (?tz=). The glance line
 * read the whole board list for these four numbers, 1.6 MB on a big project
 * on every open (V-1242 C). The line's alone (components/project/ProjectGlanceLine,
 * which the realtime engine tells of its project's task changes by a window
 * event): nothing every route carries (the realtime engine, the live feed)
 * brings this (app/firstLoad.test).
 */
export interface GlanceAnswer {
  data: { open: number; done: number; overdue: number; due_this_week: number }
}

/** The glance's address for a reader in zone tz (IANA). */
export function glancePath(projectId: string, tz: string): string {
  return `/project/${projectId}/glance?tz=${encodeURIComponent(tz)}`
}

/** How long a burst of a project's task changes may last before its glance is read again. */
export const GLANCE_BURST_MS = 300

// Per project, the read that waits for its burst to end.
const waiting = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * Reads the project's glance again once for a burst of its task changes: the
 * first change of a burst waits GLANCE_BURST_MS, and those heard while it
 * waits join it, so a lot moved together costs one read, and so do two lines
 * of one project on a page (each hears the change).
 */
export function rereadGlance(projectId: string, read: () => void): void {
  if (waiting.has(projectId)) return
  waiting.set(
    projectId,
    setTimeout(() => {
      waiting.delete(projectId)
      read()
    }, GLANCE_BURST_MS),
  )
}
