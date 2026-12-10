/**
 * The Event Model's shapes on the web (calendar programme, PROGRAM.md §4.2
 * #38; A1 builds the model, A7 the surfaces that read it).
 *
 * The package that builds the model owns its final shape: A1 brings zoned and
 * floating times (CAL3), series with their occurrences, the kinds of event, and
 * a sequence for every write. On day 0 an event is today's, as /event/getEvents
 * sends it.
 */

import type { KeyedMutator } from 'swr'
import type { CalendarEventInterface, GetEventsResponse } from '@/types/calendar'

/** One event on the calendar: today's, as the API sends it. */
export type CalendarEvent = CalendarEventInterface

/** A stretch of the calendar to show: start inclusive, end exclusive. */
export interface CalendarRange {
  start: Date
  end: Date
}

/** What useCalendarRange answers for a range. */
export interface CalendarRangeState {
  /** The range's months' events, each once, in time order; the last answer while the next loads. */
  events: CalendarEvent[]
  /**
   * 'loading' while a month of the range has no answer of its own yet (the
   * last answer may still be on screen) and 'error' when one failed: the
   * calendar says so over its grid, and never shows a failed range as free.
   */
  status: 'loading' | 'ready' | 'error'
  /** Some answer is on screen: this range's, or the last one while it loads. */
  answered: boolean
  /** What failed, for the words over the grid. */
  error?: unknown
  /** Asks again: the view's one read over its months, as mutate() with no change does (the calendar's Try again). */
  retry(): void
  /** Changes every month of the range the way SWR's mutate changes one answer. */
  mutate: KeyedMutator<GetEventsResponse>
}
