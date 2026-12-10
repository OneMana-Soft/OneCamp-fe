import { UserProfileDataInterface } from "@/types/user";
import type { EventBooking } from "@/lib/calendar/bookedMeeting";

export interface CalendarEventInterface {
    uid?: string;
    event_uuid: string;         // 'uuid' in struct, 'event_uuid' in JSON
    event_title: string;        // 'event_title' in JSON
    event_description?: string; // 'event_description' in JSON
    event_start_time: string;   // 'event_start_time' in JSON
    event_end_time: string;     // 'event_end_time' in JSON
    event_created_by?: UserProfileDataInterface; // 'event_created_by' in JSON
    event_google_calendar_id?: string;
    event_participants?: UserProfileDataInterface[];
    /** Focus time: the creator's notifications pause while it runs. */
    event_is_focus?: boolean;
    /** Time off: the creator is away; the workload counts those working days out of their capacity. */
    event_is_away?: boolean;
    /** A working location (head 5d): where its creator works that day, the place its title names. */
    event_working_location?: string;
    /**
     * A Google all-day event: placed by event_start_date and event_end_date
     * ("YYYY-MM-DD", the end exclusive), never by its midnight-UTC instants
     * (lib/calendar/allDay).
     */
    event_all_day?: boolean;
    event_start_date?: string;
    event_end_date?: string;
    /** Someone booked it through a booking page: shown to its creator only, while the booking is to come. */
    event_booking?: EventBooking;
    /** Each guest's answer, from the calendar's one store (calendar A2): members by uuid, guests invited by email by address. */
    event_guests?: EventGuest[];
    /**
     * The reader's own reminders for it (calendar A5, the one store): minutes
     * before it starts (an all-day event's, before 00:00 of its first day);
     * empty for none. event_reminders_default says they set none and these
     * are the default's.
     */
    event_reminders?: number[];
    event_reminders_default?: boolean;
    /** Those of event_reminders that come by email, not as a pop-up (calendar head A). */
    event_reminders_email?: number[];
    /** Its own colour, one of the camp hues (the Event Form), and where it is: from the one store. */
    event_hue?: string;
    event_location?: string;
    /**
     * A timed event's own zone (IANA), and the one it ends in when that's
     * another (calendar head 6): its card says its own time where the reader
     * is elsewhere. None for an all-day event, or one given no zone.
     */
    event_zone?: string;
    event_end_zone?: string;
    /** The calendar it is on (calendar A6), and that calendar's colour as the reader sees it: an event without its own colour is drawn in it. */
    event_calendar_id?: string;
    calendar_hue?: string;
    /** That calendar's name, where it isn't the reader's own (an import's, a project's, one they subscribe to). */
    calendar_name?: string;
    /** On a calendar the reader subscribes to (B8): seen whole, changed only where it is published. */
    event_read_only?: boolean;
    /** An entry its calendar fills itself with (gcal-14: a task, a milestone, time off): where it comes from and the page that opens it. */
    event_source?: import("@/lib/calendar/derived").DerivedSource;
    /** "private" for one its organiser made private (V-643): its card and view say so. Else the calendar's default, or public. */
    event_visibility?: string;
    /** A task block's task (B1, gcal-new-task-blocks): its uuid, and its name, state and project when the reader may read it. */
    event_task?: CalendarEventTask | null;
    /**
     * Its own call (calendar B11): the address its guests come in at; a member
     * comes in as themselves. invitees_wait: its guests by email knock at it
     * like anyone from outside, its host having turned their way in off (meet-02).
     */
    event_call?: { slug: string; address: string; invitees_wait?: boolean } | null;
    /**
     * Its own call room (gcal-15 head B), which every OneCamp event has: the
     * page a member joins it at, made the first time someone does. Only to a
     * reader who may join it (Google's copy, own time and a Busy block come
     * without one). guest_links: a guest link may be added to it (guest access
     * and its rooms on).
     */
    event_room?: EventRoom | null;
    isTask?: boolean;
}

/** An event's call room as its readers see it (the server's event_room, and the calendar API's room). */
export interface EventRoom {
    join: string;
    guest_links: boolean;
}

/** The task a block on the grid is time for, as the reader may read it (the server's event_task). */
export interface CalendarEventTask {
    task_uuid: string;
    task_name?: string;
    task_status?: string;
    project_uuid?: string;
    project_name?: string;
    /** How many open tasks it waits on, and the first of them when the reader may read it (CAL51-TB). */
    task_blocked_open?: number;
    task_blocked_by?: { task_uuid: string; task_name?: string }[];
}

/** One guest's answer to an event: needs_action, accepted, declined or tentative, with their note. */
export interface EventGuest {
    user_uuid?: string;
    email?: string;
    name?: string;
    role: string;
    response: string;
    note?: string;
    /** To the organiser alone: whether a guest by email was emailed their invitation. */
    invite?: "sent" | "not_sent" | "failed";
    /** Another time they proposed: for them and whoever may change the event alone, while it stands. */
    proposal?: EventProposal;
    /** Their decline is their out of office's (calendar head 5c). */
    out_of_office?: boolean;
    /** Their answer before the event moved (gcal-16). */
    earlier_answer?: { response: string; answered_at?: string };
}

/** A time a guest proposed for an event, instead of its own (RFC 3339 instants). */
export interface EventProposal {
    start: string;
    end: string;
}

export interface GetEventsResponse {
    data: CalendarEventInterface[];
    msg?: string;
}

// Payload for creating/updating respects camelCase still
export interface CreateEventPayload {
    title: string;
    description?: string;
    startTime: string;
    endTime: string;
    syncToGoogleCalendar?: boolean;
    participants?: string[];
    isFocus?: boolean;
    isAway?: boolean;
}
