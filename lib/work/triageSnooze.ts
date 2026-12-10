type Row = { snoozed_until?: string }

/** Held back by a snooze now: the server's rule (domain/Triage CountAwake). Only the lazy queue imports this. */
export const isSnoozed = (r: Row, now: Date | number) => !!r.snoozed_until && new Date(r.snoozed_until).getTime() > +now

/** The queue's line: the awake rows, the snoozed apart. */
export function queueLine(rows: readonly Row[], now: Date | number) {
  const snoozed = rows.filter((r) => isSnoozed(r, now)).length
  const waiting = rows.length - snoozed
  if (!snoozed) return waiting ? `${waiting} waiting, oldest first` : ""
  return waiting ? `${waiting} waiting, ${snoozed} snoozed` : `${snoozed} snoozed, none waiting`
}
