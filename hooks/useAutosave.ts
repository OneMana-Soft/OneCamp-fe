"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { reasonOf, type SaveStatus } from "@/components/ui/saveStatus"
import { saysWriteFailure } from "@/lib/http/writeSaid"

/**
 * A field saved as the person types (the task's title and description): call
 * edit(value) from the field's own change handler, and the value is sent
 * `delay` ms after the last edit, or at once on flush() (blur, Enter, a Retry).
 * Nothing is sent per keystroke and nothing renders per keystroke: edit()
 * sets no state.
 *
 * It says Saved only once the server has answered. A save that fails keeps
 * its value waiting, so the next flush (blur, Enter, Retry, closing the panel)
 * sends it again; until then the status is "error" with the server's reason,
 * said under the field rather than by a toast. One save goes at a time: a
 * flush while one is going queues the latest value for its key, sent after.
 *
 * The description used to mark its text saved before the request, so after a
 * refused save no blur or close ever sent it again; the title's field sent
 * its first keystroke at once and then every 3 s.
 *
 * `saved` is the value as the server last sent it, what an edit is compared
 * against (`same`). A change of `key` (the panel moved to another task) or the
 * field going sends what waits for the old key, with the save it was made
 * with; such a save that fails is said by its request's toast, the field
 * having moved on.
 *
 * restore() undoes the edit (Escape on a task's title, UXA2-2): what waits is
 * dropped unsent, a failure it left is no longer said, and it returns the value
 * as last saved for the field to show. A save already going may still land, so
 * that value is sent after it, and the server ends where the field does.
 */
export interface AutosaveOptions<T> {
  /** Sends a value: resolves once the server holds it, rejects when it doesn't. */
  save: (value: T) => Promise<unknown>
  saved: T
  same?: (a: T, b: T) => boolean
  delay?: number
  key?: string
}

export interface Autosave<T> {
  edit: (value: T) => void
  /** Sends what waits, now: on blur, on Enter, and as the Retry. */
  flush: () => void
  /** For AutosaveTick (components/ui/autosaveTick, with its onRetry); idle at rest. */
  status: SaveStatus
  /** Drops what waits and returns the value as last saved: Escape on the field. */
  restore: () => T
}

type Edit<T> = { value: T; save: (value: T) => Promise<unknown>; key: string | undefined }

const IDLE: SaveStatus = { state: "idle", failures: 0 }
/** As useSaveStatus's tick: shown 1.6 s, then its fade. */
const SAVED_MS = 1900

export function useAutosave<T>({ save, saved, same = Object.is, delay = 500, key }: AutosaveOptions<T>): Autosave<T> {
  const [shown, setShown] = useState<{ key: string | undefined; status: SaveStatus }>({ key, status: IDLE })
  const latest = useRef({ save, same })
  useEffect(() => {
    latest.current = { save, same }
  })
  const baseline = useRef(saved)
  useEffect(() => {
    baseline.current = saved
  }, [saved])
  const keyNow = useRef(key)
  const live = useRef(true)
  const pending = useRef<Edit<T> | null>(null)
  // What waits for the save in flight (going): the latest edit per key.
  const queued = useRef<Edit<T>[]>([])
  const going = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** The status of `edit`'s field, while it is still this field's key. */
  const show = useCallback((edit: Edit<T>, next: (s: SaveStatus) => SaveStatus) => {
    if (!live.current || edit.key !== keyNow.current) return
    clearTimeout(rest.current)
    setShown((s) => {
      const was = s.key === edit.key ? s.status : IDLE
      const now = next(was)
      return now === was && s.key === edit.key ? s : { key: edit.key, status: now }
    })
  }, [])

  const send = useCallback(
    (edit: Edit<T>) => {
      if (edit.key === keyNow.current && latest.current.same(edit.value, baseline.current)) {
        // Back to what the server holds: nothing to send, nothing unsaved. What waits behind it goes now
        // (CODE-REVIEWER-900's O2: the panel went A -> B -> A within one request, and B's rename stayed unsent).
        show(edit, (s) => (s.state === "error" ? { ...s, state: "idle", error: undefined } : s))
        const after = queued.current.shift()
        if (after) send(after)
        return
      }
      going.current = true
      show(edit, (s) => ({ ...s, state: "saving", error: undefined }))
      const next = () => {
        going.current = false
        const after = queued.current.shift()
        if (after) send(after)
      }
      const waiting = () => queued.current.some((q) => q.key === edit.key)
      edit.save(edit.value).then(
        () => {
          if (edit.key === keyNow.current) baseline.current = edit.value
          if (!waiting()) {
            show(edit, (s) => ({ ...s, state: "saved", error: undefined }))
            if (live.current && edit.key === keyNow.current) {
              rest.current = setTimeout(() => {
                setShown((s) => (s.status.state === "saved" ? { ...s, status: { ...s.status, state: "idle" } } : s))
              }, SAVED_MS)
            }
          }
          next()
        },
        (err: unknown) => {
          if (live.current && edit.key === keyNow.current) {
            saysWriteFailure(err)
            // Kept to be sent again, unless something newer already waits.
            if (!pending.current && !waiting()) pending.current = edit
            show(edit, (s) => ({ state: "error", error: reasonOf(err), failures: s.failures + 1 }))
          }
          next()
        },
      )
    },
    [show],
  )

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const edit = pending.current
    pending.current = null
    if (!edit) return
    if (!going.current) return send(edit)
    queued.current = [...queued.current.filter((q) => q.key !== edit.key), edit]
  }, [send])

  const edit = useCallback(
    (value: T) => {
      pending.current = { value, save: latest.current.save, key: keyNow.current }
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, delay)
    },
    [delay, flush],
  )

  const restore = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    pending.current = null
    const back: Edit<T> = { value: baseline.current, save: latest.current.save, key: keyNow.current }
    queued.current = queued.current.filter((q) => q.key !== back.key)
    // One going may land: the saved value follows it (send skips it if the server kept that value).
    if (going.current) queued.current.push(back)
    else show(back, (s) => (s.state === "error" ? { ...s, state: "idle", error: undefined } : s))
    return back.value
  }, [show])

  // Another key, or the field going: what waits for the old one goes now.
  useEffect(() => {
    keyNow.current = key
    return () => flush()
  }, [key, flush])
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      clearTimeout(rest.current)
    }
  }, [])

  return { edit, flush, restore, status: shown.key === key ? shown.status : IDLE }
}
