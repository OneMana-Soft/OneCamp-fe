"use client"

import * as React from "react"
import { useLatch } from "@/hooks/useLatch"
import { createPortal } from "react-dom"
import { format } from "date-fns"

import { CalendarIcon, Clock } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import { clockTime } from "@/lib/utils/date/clock"
import { dayDate } from "@/lib/utils/timeZone"
import { inputSizing } from "@/components/ui/input"
import { useSheetMode } from "@/components/ui/overlayMode"
import { useSheetPanel } from "@/components/ui/sheetPanels"
import { PickerSheet } from "@/components/ui/pickerSheet"
import { lazyView } from "@/lib/lazy/lazyView"

// The pickers load as a field is pointed at, focused or opened (date-field-panels), and the popover's parts with
// them (popoverOnDemand), in once Radix's code is too (its loadPopover, which never throws): a field's first load
// brings none of it (MAIN's size ruling, 23 Nov). The parts come by import(): a static one put them in every group
// that holds the field, and the task panel's lazy pool re-paired (MAIN, 30 Nov; lib/ui/dateFieldChunkGuard.test.ts).
const panels = lazyView(() => import("@/components/ui/date-field-panels"))
const parts = lazyView(() => import("@/components/ui/popoverOnDemand").then((m) => m.loadPopover().then(() => m)))
const warm = () => {
  void panels.prefetch()
  void parts.prefetch()
}

/**
 * ONE DATE FIELD AND ONE TIME FIELD (INTERACTION_SPEC D14, PG2-06), in place
 * of the browser's own boxes, which were mm/dd/yyyy in one browser and a
 * 12-hour box with its own clock icon in another, and like nothing else in a
 * form. Every date the app asks for opens the one date picker (DatePicker:
 * a typed date, the quick days, the month and Clear), by its trigger on a
 * computer and in a sheet on a phone. A form's field (DateField) is one
 * trigger for it; a task's or a goal's date (components/task/taskDateField's
 * DateProperty) is another. Every time opens the one time picker
 * (TimePicker), the same two ways.
 */

type Trigger = React.ReactElement<React.ButtonHTMLAttributes<HTMLButtonElement> & { "data-state"?: string }>

/**
 * A picker's trigger as the field draws it itself: a phone's sheet opens by
 * it, and where overlays float it stands in for the popover's until the
 * field's first open with their parts in. A press does `press` unless the
 * trigger's own handler stopped it.
 */
function own(trigger: React.ReactElement, press: () => void, props: Trigger["props"]) {
  const button = trigger as Trigger
  const { onClick } = button.props
  return React.cloneElement(button, {
    ...props,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      onClick?.(event)
      if (!event.defaultPrevented) press()
    },
  })
}

/**
 * Where a picker opens, the same panel each way (design/drawers-v3 §1.5): by
 * its field where overlays float; on a phone (portrait or landscape), as a
 * panel of the sheet it is in, with Back and the field's name, else in a sheet
 * of its own, titled, never stacked over a sheet like a popup.
 */
function PickerFrame({
  trigger,
  label,
  open,
  onOpenChange,
  detent,
  floatClassName,
  children,
}: {
  trigger: React.ReactElement
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  detent: "medium" | "half"
  floatClassName: string
  children: React.ReactNode
}) {
  const sheet = useSheetMode()
  const { inSheet, host } = useSheetPanel(sheet && open, label, () => onOpenChange(false))
  // Mounted from the first open on, so the sheet can animate away.
  const used = useLatch(!!(sheet && open && !inSheet))
  // Where overlays float, the popover opens once its picker is in: Radix
  // places it by its first size, and a stand-in's kept a taller panel below
  // its field, cut at the window's foot. One that can't load shuts.
  const loaded = panels.useLoaded(false)
  React.useEffect(() => {
    if (open && !loaded) panels.warm().catch(() => onOpenChange(false))
  }, [open, loaded, onOpenChange])
  // The popover's parts the same way. Until its first open with them and its
  // picker in, the field's trigger is its own, drawn as theirs draws it, so
  // a field pressed early keeps its focus until the popover takes it.
  const pop = parts.useLoaded(false)
  React.useEffect(() => {
    if (open && !sheet && !pop) parts.warm().catch(() => onOpenChange(false))
  }, [open, sheet, pop, onOpenChange])
  const held = useLatch(!sheet && open && !!pop && !!loaded)
  if (sheet) {
    return (
      <>
        {/* A button as the popover's trigger is, never the submit of a form it is drawn in. */}
        {own(trigger, () => onOpenChange(true), { type: (trigger as Trigger).props.type ?? "button", "aria-expanded": open })}
        {inSheet ? (host && children ? createPortal(children, host) : null) : used ? (
          <PickerSheet label={label} open={open} onOpenChange={onOpenChange} detent={detent}>
            {children}
          </PickerSheet>
        ) : null}
      </>
    )
  }
  const shown = open && !!loaded
  if (!held || !pop) {
    const { type, onPointerEnter, onFocus } = (trigger as Trigger).props
    // Drawn and toggled as popoverOnDemand.tsx:62-79's trigger: keep the two in step.
    return own(trigger, () => onOpenChange(!shown), {
      type: type ?? "button",
      "aria-haspopup": "dialog",
      "aria-expanded": shown,
      "data-state": shown ? "open" : "closed",
      onPointerEnter: (event) => (onPointerEnter?.(event), warm()),
      onFocus: (event) => (onFocus?.(event), warm()),
    })
  }
  const { Popover, PopoverContent, PopoverTrigger } = pop
  return (
    <Popover open={shown} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild onPointerEnter={warm} onFocus={warm}>{trigger}</PopoverTrigger>
      <PopoverContent data-overlay-holds-body="" collisionPadding={8} className={cn("content-float rounded-xl bg-pop p-0 shadow-e3", floatClassName)} align="start">
        {/* The body (app/overlay.css): a short window scrolls it, never runs it off the screen. */}
        <div data-overlay-body="" className="-mx-1 min-h-0 p-1">
          {children}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** The date picker: a typed date, the quick days, the month and Clear. A pick or Clear closes it. */
export function DatePicker({
  trigger,
  label,
  open,
  onOpenChange,
  value,
  from,
  to,
  clearable,
  onPick,
}: {
  trigger: React.ReactElement
  /** What it picks ("Due date"): the sheet's name. */
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  value?: Date
  from?: Date
  to?: Date
  /** Whether the date may be empty: Clear shows while it has one. */
  clearable: boolean
  /** The day picked, or undefined for Clear. */
  onPick: (day: Date | undefined) => void
}) {
  const sheet = useSheetMode()
  return (
    <PickerFrame trigger={trigger} label={label} open={open} onOpenChange={onOpenChange} detent="medium" floatClassName="w-auto">
      {open ? (
        <panels.View
          fallback={<div className="size-[280px]" />}
          render={(m) => (
            <m.DatePanel
              day={value}
              from={from}
              to={to}
              clearable={clearable}
              sheet={sheet}
              onPick={(d) => {
                onPick(d)
                onOpenChange(false)
              }}
              onClear={() => {
                onPick(undefined)
                onOpenChange(false)
              }}
            />
          )}
        />
      ) : null}
    </PickerFrame>
  )
}

/** The time picker: the quarter hours flow in a sheet's one scroller. A time picked or typed closes it. */
function TimePicker({
  trigger,
  label,
  open,
  onOpenChange,
  minutes,
  since,
  after,
  onPick,
}: {
  trigger: React.ReactElement
  /** What it picks ("Until"): the sheet's name. */
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  minutes: number | null
  since?: number
  after?: number
  onPick: (minutes: number) => void
}) {
  const sheet = useSheetMode()
  return (
    <PickerFrame trigger={trigger} label={label} open={open} onOpenChange={onOpenChange} detent="half" floatClassName="w-[220px]">
      {open ? (
        <panels.View
          fallback={<div className="h-[212px]" />}
          render={(m) => (
            <m.TimePanel
              minutes={minutes}
              since={since}
              after={after}
              sheet={sheet}
              onPick={(at) => {
                onPick(at)
                onOpenChange(false)
              }}
            />
          )}
        />
      ) : null}
    </PickerFrame>
  )
}

interface FieldProps {
  /** "yyyy-MM-dd" for a date, "HH:mm" (24 hour) for a time; "" for none. */
  value: string
  onChange: (value: string) => void
  id?: string
  name?: string
  required?: boolean
  disabled?: boolean
  placeholder?: string
  className?: string
  /** As Input's: the caller's height everywhere, no 44px floor on a phone. */
  dense?: boolean
  "aria-label"?: string
  /** Its picker's name, a sheet's head on a phone, where aria-label names a part (a filter's "Value"). */
  pickerTitle?: string
  "aria-describedby"?: string
  "aria-invalid"?: boolean
}

const DAY = "yyyy-MM-dd"

/** "09:30" as minutes from midnight; null when it isn't a time. */
export function minutesOf(value: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value ?? "")
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

/** A moment's time of day as a TimeField's value ("HH:mm"), for a caller that keeps a Date. */
export const timeValueOf = (d: Date) => hhmm(d.getHours() * 60 + d.getMinutes())

const TRIGGER = "field-surface flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 text-left text-sm tabular-nums text-ink disabled:cursor-not-allowed"

/**
 * Whether a field's box is the first of its form's that fails: the browser
 * fires `invalid` at each of them on a submit, and puts its bubble on the
 * first only. With two empty required dates, each opened itself over the
 * other, none stayed open and focus fell to the page (REVIEW-FE-SHELL db2 F1).
 */
function firstInvalid(box: HTMLInputElement): boolean {
  const form = box.form
  if (!form) return true
  for (const el of Array.from(form.elements)) {
    const control = el as HTMLInputElement
    if (control.willValidate && !control.validity.valid) return control === box
  }
  return true
}

/**
 * The id of the <label for> that names a field, given one, so the field's
 * name can carry its value after the label's words. Read once mounted: a
 * label elsewhere in the form can't be known while rendering.
 */
function useLabelFor(id: string | undefined, skip: boolean): string | undefined {
  const [labelId, setLabelId] = React.useState<string>()
  React.useEffect(() => {
    if (skip || !id) return
    const label = Array.from(document.getElementsByTagName("label")).find((l) => l.htmlFor === id)
    if (!label) return
    if (!label.id) label.id = `${id}-label`
    setLabelId(label.id)
  }, [id, skip])
  return labelId
}

/**
 * One field's frame: the trigger, its picker (`picker` wraps the trigger in
 * it), and what a form validates (a box no one sees that carries the value
 * and the required flag; empty and required, it stops the submit and opens
 * the field instead of the browser's bubble over nothing, the first such
 * field of the form only).
 *
 * Its name says its value too, as a date box's did ("Starts on, Thu 15 Oct
 * 2026"): named by its label alone, a screen reader never heard the date it
 * showed (REVIEW-FE-SHELL db2 F3).
 */
function Field({
  icon: Icon,
  shown,
  empty,
  picker,
  props,
}: {
  /** None where the row already says what it is (a working day's ranges). */
  icon: typeof Clock | null
  shown: string
  empty: boolean
  picker: (trigger: React.ReactElement, open: boolean, setOpen: (open: boolean) => void) => React.ReactNode
  props: FieldProps
}) {
  const { value, placeholder, className, dense, id, name, required, disabled } = props
  const label = props["aria-label"]
  const [open, setOpen] = React.useState(false)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const valueId = React.useId()
  const labelId = useLabelFor(id, !!label)
  const named = label ? { "aria-label": empty ? label : `${label}, ${shown}` } : labelId && !empty ? { "aria-labelledby": `${labelId} ${valueId}` } : {}
  const button = (
    <button
      ref={trigger}
      type="button"
      id={id}
      disabled={disabled}
      {...named}
      // A form's error state drives the field's red edge (field-surface).
      {...{ "aria-describedby": props["aria-describedby"], "aria-invalid": props["aria-invalid"] }}
      className={cn(TRIGGER, inputSizing(className, dense), className)}
    >
      {Icon ? <Icon className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" /> : null}
      <span id={valueId} className={cn("truncate", empty && "text-ink-3")}>
        {empty ? placeholder : shown}
      </span>
    </button>
  )
  return (
    <span className="relative block min-w-0">
      {picker(button, open, setOpen)}
      {name || required ? (
        <input
          tabIndex={-1}
          aria-hidden="true"
          name={name}
          value={value}
          required={required}
          onChange={() => {}}
          onInvalid={(e) => {
            e.preventDefault()
            if (!firstInvalid(e.currentTarget)) return
            trigger.current?.focus()
            setOpen(true)
          }}
          className="sr-only"
        />
      ) : null}
    </span>
  )
}

/** A date, picked from the date picker. `min` and `max` ("yyyy-MM-dd") bound what can be picked. */
export function DateField({ min, max, ...props }: FieldProps & { min?: string; max?: string }) {
  const day = dayDate(props.value)
  return (
    <Field
      icon={CalendarIcon}
      shown={day ? format(day, "EEE d MMM yyyy") : ""}
      empty={!day}
      props={{ placeholder: "Pick a date", ...props }}
      picker={(trigger, open, setOpen) => (
        <DatePicker
          trigger={trigger}
          label={props.pickerTitle ?? props["aria-label"] ?? "Date"}
          open={open}
          onOpenChange={setOpen}
          value={day}
          from={dayDate(min)}
          to={dayDate(max)}
          clearable={!props.required}
          onPick={(d) => props.onChange(d ? format(d, DAY) : "")}
        />
      )}
    />
  )
}

/**
 * A time, typed ("9:30", "4pm") or picked from the quarter hours, written on
 * the reader's own clock (12 or 24 hour) and stored as "HH:mm". `since`
 * ("HH:mm"), for an end time: the list starts after it and says how long.
 * `after` ("HH:mm"): the list offers only later times, and says nothing more.
 */
export function TimeField({ since, after, bare, ...props }: FieldProps & { since?: string; after?: string; bare?: boolean }) {
  const minutes = minutesOf(props.value)
  return (
    <Field
      icon={bare ? null : Clock}
      shown={minutes === null ? "" : clockTime(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60))}
      empty={minutes === null}
      props={{ placeholder: "Pick a time", ...props }}
      picker={(trigger, open, setOpen) => (
        <TimePicker
          trigger={trigger}
          label={props.pickerTitle ?? props["aria-label"] ?? "Time"}
          open={open}
          onOpenChange={setOpen}
          minutes={minutes}
          since={minutesOf(since) ?? undefined}
          after={minutesOf(after) ?? undefined}
          onPick={(m) => props.onChange(hhmm(m))}
        />
      )}
    />
  )
}
