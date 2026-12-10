"use client"

import * as React from "react"
import { format } from "date-fns"
import { Calendar as CalendarIcon } from "@/lib/icons"

import { cn } from "@/lib/utils/helpers/cn"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useSheetMode } from "@/components/ui/overlayMode"
import { SHEET_MONTH } from "@/components/ui/sheetMonth"
import { parseEventText, parsedRange } from "@/lib/calendar/parseEventText"
import { clockTime } from "@/lib/utils/date/clock"
import { zoneName } from "@/lib/utils/zones"
import { ix } from "@/lib/ui/interactive"
import { MenuCheck } from "@/components/ui/menuCheck"
import { atWall, onDeviceClock, wallOf } from "@/lib/utils/date/wallTime"

interface DateTimePickerProps {
  value?: Date
  onChange?: (date: Date) => void
  disabled?: boolean
  /** The trigger's id, so a label's htmlFor (a FormControl's) names it. */
  id?: string
  /** For an end time: the start, so the time list shows durations ("10:15 · 45 min"). */
  since?: Date
  /** The zone whose clock it reads and picks on: an event's own (V-642). The device's own when absent. */
  zone?: string
  /** Names `zone` after the time, over the times and to a screen reader: a time on another clock than the reader's (V-642). */
  named?: boolean
  "aria-label"?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
}

/** Every quarter hour of a day, as minutes from midnight: 96 options. */
export const QUARTER_HOURS = Array.from({ length: 96 }, (_, i) => i * 15)

/**
 * What a time answers to when typed: its label on the reader's clock ("930am"
 * or "0930"), and the 24-hour clock's with and without its leading zero
 * ("930", "2130"). A label on a 24-hour clock starts with its zero, so "9"
 * found nothing there; now 9 finds 09:00 and 21 finds 21:00 on either clock.
 */
export function typedKeys(minutes: number, label: string): string[] {
  const h = Math.floor(minutes / 60)
  const mm = String(minutes % 60).padStart(2, "0")
  return [label.toLowerCase().replace(/[^\da-z]/g, ""), `${h}${mm}`, `${String(h).padStart(2, "0")}${mm}`]
}

/** How far a key moves the time list's cursor. */
const STEPS = { ArrowDown: 1, ArrowUp: -1, PageDown: 4, PageUp: -4 }

function durationText(minutes: number): string {
  if (minutes <= 0) return ""
  if (minutes < 60) return `${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${m}` : `${h} h`
}

/**
 * The time list (content.md C16): quarter hours in a 160 px scroll list of
 * 28 px rows, the chosen one an ink fill, scrolled into view on open. For an
 * end time it shows how long the event would be.
 *
 * One Tab stop (CA-31): the arrows, Home and End move through the times,
 * typing "9" or "930" jumps to the first that starts so, and Enter or Space
 * picks. Each time is a row of the interaction layer (its ring, its tint).
 *
 * `flow`, in a phone's sheet: no scroller of its own (a sheet has one, its
 * body), 44px rows for a finger, and the chosen time in the middle of the
 * sheet as it rises.
 */
export function TimeList({
  value,
  onPick,
  since,
  after,
  flow,
  className,
}: {
  /** Minutes from midnight. */
  value: number | null
  onPick: (minutes: number) => void
  since?: number
  /** Only the times later than this (a status's end, today: later than now), with no durations. */
  after?: number
  flow?: boolean
  className?: string
}) {
  const box = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>("[aria-selected='true']")
    const scroller = flow ? box.current?.closest<HTMLElement>("[data-sheet-body]") : box.current
    if (el && scroller?.scrollTo) {
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - scroller.clientHeight / 2 + el.offsetHeight / 2
      const reduce = flow || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      scroller.scrollTo({ top, behavior: reduce ? "auto" : "smooth" })
    }
    // Scroll once, when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const options = QUARTER_HOURS.filter((m) => (since === undefined || m > since) && (after === undefined || m > after))
  const chosen = options.findIndex((m) => value !== null && Math.abs(value - m) < 8)
  const [cursor, setCursor] = React.useState(Math.max(0, chosen))
  const typed = React.useRef({ text: "", at: 0 })
  const labelOf = (m: number) => clockTime(new Date(2000, 0, 1, Math.floor(m / 60), m % 60))
  const focusAt = (i: number) => {
    const at = Math.min(options.length - 1, Math.max(0, i))
    box.current?.querySelectorAll<HTMLElement>("[role='option']")[at]?.focus()
    setCursor(at)
  }
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = (STEPS as Record<string, number | undefined>)[e.key]
    if (step) focusAt(cursor + step)
    else if (e.key === "Home") focusAt(0)
    else if (e.key === "End") focusAt(options.length - 1)
    else if (/^[\da-z]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Typed within a beat of the last key, it adds to what was typed.
      const now = Date.now()
      typed.current = { text: (now - typed.current.at < 800 ? typed.current.text : "") + e.key.toLowerCase(), at: now }
      const hit = options.findIndex((m) => typedKeys(m, labelOf(m)).some((k) => k.startsWith(typed.current.text)))
      if (hit >= 0) focusAt(hit)
    } else return
    e.preventDefault()
  }
  return (
    // Under a finger (a phone's sheet), its rows line up with the typed field, 12px in, and its window shows
    // five 44px rows; the computer's 160px showed three and a half (DESIGN-REVIEWER-1, 9 Dec).
    <div ref={box} role="listbox" aria-label="Time" data-time-list="" onKeyDown={onKeyDown} className={cn("p-1", !flow && "h-40 overflow-y-auto overscroll-contain pointer-coarse:px-3 pointer-coarse:h-56", className)}>
      {options.map((m, i) => {
        const selected = value !== null && Math.abs(value - m) < 8
        const d = new Date(2000, 0, 1, Math.floor(m / 60), m % 60)
        return (
          <button
            key={m}
            type="button"
            role="option"
            aria-selected={selected}
            tabIndex={i === cursor ? 0 : -1}
            onFocus={() => setCursor(i)}
            onClick={() => onPick(m)}
            // The chosen time is the layer's selected row in ink (its tint and
            // leading bar, neutral) with a check, as Select marks its chosen
            // item and the month its chosen day, and its weight. In the
            // accent it was a second orange thing beside Pause or Schedule
            // (DESIGN-BUILD-3); before that an inverted bg-ink slab, a light
            // block in dark mode (SHADCN-AUDIT). The pointer's and the keys'
            // row keeps the accent's tint.
            {...ix("row", selected ? { tone: "neutral" } : undefined)}
            className={cn(
              "flex w-full items-center justify-between gap-2 tabular-nums text-ink",
              // A finger's row is 44px wherever it is (UX review 7 Dec, A33: 28px rows in the event form's sheet).
              flow ? "h-11 rounded-[10px] px-3 text-ui" : "h-7 rounded-md px-2 text-ui-sm pointer-coarse:h-11",
              selected && "font-medium",
            )}
          >
            <span>{clockTime(d)}</span>
            <span className="flex items-center gap-2">
              {since !== undefined ? <span className="text-meta text-ink-3">{durationText(m - since)}</span> : null}
              <MenuCheck checked={selected} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * A date and a time in one control (content.md C16). The trigger is a v3
 * input reading "Thu 15 Oct · 9:30 AM"; the popover holds the shared day-cell
 * month and, under a hairline, the quarter-hour time list. Typing a moment in
 * the box at the top ("tomorrow 3pm") is read as you type, with a preview.
 * Each is on `zone`'s clock (V-642): an event planned in New York reads and
 * is picked at 7:30 AM there, wherever its reader is.
 */
export function DateTimePicker({ value, onChange, disabled, id, since, zone, named, ...aria }: DateTimePickerProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  // On a phone the popover is a sheet: its month is the sheet's, 44px a day and 44px arrows (SHEET_MONTH), as a date field's.
  const sheet = useSheetMode()
  const [text, setText] = React.useState("")
  // Its day and time on the zone's clock (now's, with none picked), and as a Date on the device's for the month and the words.
  const wall = wallOf(value ?? new Date(), zone)
  const shown = onDeviceClock(wall)
  const minutes = value ? wall.minutes : null
  const said = value ? `${format(shown, "EEE d MMM")} · ${clockTime(value, { timeZone: zone })}` : ""
  // Its zone as its clock reads on that day ("EDT", "Eastern Daylight Time"); its name says its value, which an aria-label hides.
  const short = named && zone ? zoneName(zone, "short", true, value) : ""
  const long = named && zone ? zoneName(zone, "long", true, value) : ""
  const name = value && aria["aria-label"] ? `${aria["aria-label"]}, ${said.replace(" · ", ", ")}${long && ` ${long}`}` : aria["aria-label"]

  const typed = React.useMemo(() => {
    if (!text.trim()) return null
    const p = parseEventText(text, undefined, { clock: true })
    if (!p.date && p.startMinutes === undefined) return null
    // Read on the zone's clock, as the box shows it, and picked there.
    return parsedRange(p, onDeviceClock(wallOf(value ?? new Date(), zone)), 0).start
  }, [text, value, zone])

  const handleDateSelect = (selectedDate: Date | undefined) => {
    if (!selectedDate) return
    onChange?.(atWall({ ...wall, year: selectedDate.getFullYear(), month: selectedDate.getMonth(), day: selectedDate.getDate() }, zone))
  }

  const handleTime = (m: number) => {
    onChange?.(atWall({ ...wall, minutes: m }, zone))
    setIsOpen(false)
  }

  const from = since && value ? wallOf(since, zone) : null
  const sinceMinutes = from && from.year === wall.year && from.month === wall.month && from.day === wall.day ? from.minutes : undefined

  return (
    <Popover
      open={isOpen}
      onOpenChange={(o) => {
        setIsOpen(o)
        if (!o) setText("")
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          {...aria}
          aria-label={name}
          disabled={disabled}
          data-date-time-trigger=""
          className={cn(
            "flex h-8 w-full items-center gap-2 rounded-lg bg-raised px-2.5 text-left text-ui tabular-nums text-ink shadow-e1 outline-none transition-shadow pointer-coarse:h-11",
            "focus-visible:focus-halo aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-destructive/60",
            !value && "text-ink-3",
            disabled && "cursor-not-allowed opacity-50",
          )}
        >
          <CalendarIcon className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
          <span className="truncate">
            {said || "Pick a date and time"}
            {short && said ? <span className="text-ink-3"> {short}</span> : null}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="content-float w-[296px] rounded-xl bg-pop p-0 shadow-e3" align="start">
        <div className="px-3 pt-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && typed) {
                e.preventDefault()
                onChange?.(atWall(wallOf(typed), zone))
                setIsOpen(false)
                setText("")
              }
            }}
            placeholder="Type a time, like tomorrow 3pm"
            aria-label="Type a date and time"
            // 16px on a phone, or iOS zooms the page when it's focused; a finger's 44px under a coarse pointer.
            className="h-8 w-full rounded-lg bg-raised px-2.5 text-ui-sm text-ink shadow-e1 outline-none placeholder:text-ink-3 focus-visible:focus-halo max-sm:text-base pointer-coarse:h-11"
          />
          {typed ? (
            <p className="mt-1 text-meta text-ink-3">
              {format(typed, "EEE d MMM")} · {clockTime(typed)} · press Enter
            </p>
          ) : null}
        </div>
        <Calendar mode="single" selected={value ? shown : undefined} onSelect={handleDateSelect} weekStartsOn={1} initialFocus className="p-3 pb-2" classNames={sheet ? SHEET_MONTH : undefined} />
        <div className="border-t border-line">
          {long ? (
            <p className="px-3 pt-2 text-meta text-ink-3" data-picker-clock="">
              Times in {long}
            </p>
          ) : null}
          <TimeList value={minutes} onPick={handleTime} since={sinceMinutes} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
