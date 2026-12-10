import { avatarSeed } from "@/lib/utils/getAvatarColor";
import { displayNameOf } from "@/lib/personName"
import React, { Suspense, useState } from 'react';
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { format, parseISO, isSameDay } from "date-fns";
import { shortDateTime } from "@/lib/utils/date/shortDate";
import { useFetch, useFetchOnlyOnce } from "@/hooks/useFetch";
import { usePost } from "@/hooks/usePost";
import { GetEndpointUrl } from "@/services/endPoints";
import { CalendarPost } from "@/services/endpoints/calendar";
import type { CalendarEventInterface, EventProposal, GetEventsResponse } from "@/types/calendar";
import { OWN_ERRORS } from "@/lib/axiosInstance";
import { ErrorState } from "@/components/ui/error-state";
import { UserProfileInterface } from "@/types/user";
import { Trash2, CalendarClock, Sparkles, LogOut, Ellipsis, Video, VideoOff } from "@/lib/icons";
import { eventCallChoice, eventCallOf, inviteesSkipLobby, joinOffer } from "@/lib/calendar/joinLink";
import { useEventCallActions } from "@/components/calendar/useEventCallActions";
import { EventOptionCheckbox } from "@/components/calendar/FocusTimeCheckbox";
import { VisibilityLine } from "@/components/calendar/visibilityLine";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EventMenuRows, type EventMenuItem } from "@/components/calendar/eventMenu";
import { PhoneBarActions } from "@/components/navigationBar/mobile/phoneBarActions";
import { Edit2 } from "@/lib/icons";
import { IdentityMark } from "@/components/ui/graphics/IdentityMark";
import { SpotError } from "@/components/ui/graphics";
import { OWN_HUE } from "@/components/calendar/calendarTones";
import { isCampHue } from "@/lib/campHue";
import { RightPanelHeader } from "@/components/rightPanel/rightPanelHeader";
import { EmptyState } from "@/components/ui/empty-state";
import { EventPanelSkeleton } from "@/components/rightPanel/eventPanelSkeleton";
import { useSlowAfter } from "@/hooks/useSlowAfter";
import { SLOW_LINE } from "@/lib/http/slowLine";
import { fieldLabel, fieldRow, sectionTitle } from "@/lib/ui/fieldRow";
import { cn } from "@/lib/utils/helpers/cn";
import { allDayItem } from "@/components/calendar/calendarLayout";
import { allDayLastDay, placedByDates } from "@/lib/calendar/allDay";
import { bookedMeetingConfirm } from "@/lib/calendar/bookedMeeting";
import { submitOnModEnter } from "@/lib/keys/chord";
import { Button } from "@/components/ui/button";
import { useSWRConfig, type Cache } from "swr";
import {closeRightPanel} from "@/store/slice/desktopRightPanelSlice";
import { useDispatch } from "react-redux";
import { openUI } from "@/store/slice/uiSlice";
import { sanitizeRichHtml } from "@/lib/sanitizeHtml";
import { SafeHtml } from "@/components/safeHtml/SafeHtml";
import { clockTime } from "@/lib/utils/date/clock";
import { FEATURE_AI, FEATURE_CALENDAR_REPEATS, useFeature } from "@/hooks/useClientConfig";
import { ScopePromptView, useScopePrompt } from "@/components/calendar/scopePrompt";
import { lazyView } from "@/lib/lazy/lazyView";
import type { EventFormValues, FormProblem } from "@/lib/calendar/eventForm";
import { isRichNotes } from "@/lib/calendar/richNotes";
import { useWhenIdle } from "@/hooks/useWhenIdle";
import { isInstanceId, seriesIdOf } from "@/lib/calendar/instanceId";
import { apiEventUrl, eventArtefactsUrl, deleteCallArtefactRequest, restoreCallArtefactRequest, dismissProposalRequest, guestLinkRequest, nudgeGuestsRequest, patchApiEventRequest, readApiEventRequest, readerZone, type Answer, type ApiEvent } from "@/lib/calendar/eventsApi";
import { cantGo, eventGuests } from "@/components/calendar/rsvp/eventGuests";
import { RescheduleOffer } from "@/components/calendar/rsvp/rescheduleOffer";
import { EventGuestList } from "@/components/calendar/rsvp/guestList";
import type { FaceGuest } from "@/components/calendar/rsvp/guestFaces";
import { YourAnswer } from "@/components/calendar/rsvp/yourAnswer";
import { sendAnswer } from "@/components/calendar/rsvp/sendAnswer";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { toast } from "@/hooks/use-toast";
import { TellGuestsView, useTellGuests } from "@/components/calendar/tellGuests";
import { lazyPiece } from "@/lib/lazy/lazyPiece";
import { deletedTitle, offerUndo, restoreBy } from "@/services/restoreService";
import { useAppRouter } from "@/lib/navigation/appRouter";
import type { CallToDelete } from "@/components/recording/callArtefactList";

// lib/calendar/liveEvent's CALENDAR_CHANGED_EVENT, written here so the panel's chunk holds none of the calendar's
// cache code (MAIN size ruling, gcal-10; liveEvent.test.ts holds the two equal, eventListsGuard.test.ts the import out).
const CALENDAR_CHANGED = "onecamp:calendar-changed";

// Google's G, shown only on its events: a chunk of its own, off the event page's first load.
const GoogleMark = lazyPiece(() => import("@/components/ui/graphics/GoogleMark").then((m) => ({ default: m.GoogleMark })));
const EventRecordings = lazyPiece(() => import("@/components/calendar/eventRecordings").then((m) => ({ default: m.EventRecordings })));

// What only an edit, a question or a menu's item needs, each a chunk of its
// own, as the calendar's grid keeps them (calendarApp.tsx): the repeat editor
// (its rule sheet, the date field and the rules' words), the scope question,
// "Tell guests?", and the assistant's Find a better time and Prep brief. The
// event's own page (a phone's) loaded them all with it, about 137 KB of source
// it never draws until asked. They are fetched when the page is idle, and the
// editor when Edit is pressed as well, so none waits when wanted.
// The edit kit (calendar FORM): the one form, its values from the event and its save.
const EventFormView = lazyView(() => import("@/components/calendar/form/panelEdit"));
const Reschedule = lazyView(() => import("@/components/ai/RescheduleDialog"));
const MeetingPrep = lazyView(() => import("@/components/ai/MeetingPrepDialog"));
// The reader's reminders (calendar A5): a chunk asked for once the row is drawn.
const Reminders = lazyView(() => import("@/components/calendar/rsvp/reminderRow"));
// A delete: the calendar's one way (lib/calendar/deleteEvent, CAL-40), and its toast's buttons, as the grid loads them.
const deleting = () => Promise.all([import("@/lib/calendar/deleteEvent"), import("@/components/calendar/undoToast")]);
const fetchAhead = () =>
    [EventFormView, ScopePromptView, TellGuestsView, Reschedule, MeetingPrep, Reminders, { warm: deleting }].forEach((view) => void view.warm().catch(() => {}));

interface EventInfoPanelProps {
    eventUUID: string;
    onClose?: () => void;
    /**
     * A press of the card's pencil, Edit event (V-34), by when it was pressed:
     * the event opens editing, once per press, as soon as it is in and this
     * person may change it. Opened to read, there is none.
     */
    editRequest?: number;
}

export default function EventInfoPanel({ eventUUID, onClose, editRequest }: EventInfoPanelProps) {
    const post = usePost();
    const router = useAppRouter();
    const { copy } = useCopyToClipboard();
    const [isEditing, setIsEditing] = useState(false);
    const [rescheduleOpen, setRescheduleOpen] = useState(false);
    const [prepOpen, setPrepOpen] = useState(false);
    // Each of the assistant's dialogs is drawn from its first opening on, so
    // it plays its closing motion.
    const [rescheduleUsed, setRescheduleUsed] = useState(false);
    const [prepUsed, setPrepUsed] = useState(false);
    // Where Find a better time moved an event from and to: its offer after a
    // decline (gcal-16) stays away while the event is at either, as the
    // server keeps the guests' answers when its time moves.
    const [moved, setMoved] = useState<{ id: string; from: number; to: number } | null>(null);
    const aiOn = useFeature(FEATURE_AI);
    // The event by its id (CAL-BUG-7). The panel used to look for it in the
    // list of the month on screen, or of today's month when it had none (a
    // phone, a link), so an event in any other month couldn't be opened,
    // edited, deleted or left there. A copy from a list already loaded stands
    // in while it comes.
    const { data: eventRes, isError, mutate } = useFetch<{ data: CalendarEventInterface }>(
        eventUUID ? `${GetEndpointUrl.GetEvent}/${encodeURIComponent(eventUUID)}` : "",
        undefined,
        { shouldRetryOnError: (err) => !isUnavailable(err) },
        OWN_ERRORS,
    );
    // Its own call is for whoever may change it to add and take off (calendar B11).
    const callActions = useEventCallActions(eventUUID, () => mutate());
    // The lobby switch as asked, until the event read again says so (meet-02).
    const [skipAsked, setSkipAsked] = useState<boolean | null>(null);
    const { cache } = useSWRConfig();
    const listed = React.useMemo(() => listedCopy(cache, eventUUID), [cache, eventUUID]);
    const gone = isUnavailable(isError);
    const found = eventRes?.data ?? (gone ? undefined : listed);
    // A Google all-day event by its dates, never its instants (CAL-BUG-2).
    const event = React.useMemo(() => (found ? placedByDates(found) : undefined), [found]);
    // Still reading it after 10 s (a slow line): said, with Try again, and the event comes in by itself once read (V-180).
    const [slow, readAgain] = useSlowAfter(!event && !isError);
    const { data: selfProfile } = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile);
    const dispatch = useDispatch();
    // Where events repeat (the calendar's one store), the calendar's own API
    // says what the /event routes can't: how a series repeats and the
    // version a change is made from. An instance of a series is changed or
    // deleted through it, for the scope the person picks (D-CAL-6).
    const repeats = useFeature(FEATURE_CALENDAR_REPEATS);
    const ownApi = repeats && eventUUID && !eventUUID.startsWith("gcal-");
    const { data: apiRes, mutate: mutateApi } = useFetch<{ data: ApiEvent }>(
        ownApi ? apiEventUrl(eventUUID) : "",
        undefined,
        undefined,
        OWN_ERRORS,
    );
    // Its calls' recordings and notes, by the calendar's read rule (meet-02).
    const { data: artefacts, mutate: readArtefacts } = useFetch<{ data?: unknown[] }>(ownApi ? eventArtefactsUrl(eventUUID) : "", undefined, undefined, OWN_ERRORS);
    const apiEvent = apiRes?.data;
    const { ask: askScope, prompt: scopePrompt } = useScopePrompt();
    const { ask: askTell, prompt: tellPrompt } = useTellGuests();
    useWhenIdle(fetchAhead);

    const currentUserUUID = selfProfile?.data?.user_uuid;
    // On a calendar the person subscribes to (B8), an event is theirs to see,
    // never to change: it changes where that calendar is published.
    const readOnly = !!event?.event_read_only;
    const isCreator = event?.event_created_by?.user_uuid === currentUserUUID && !readOnly;
    const isParticipant = event?.event_participants?.some(p => p.user_uuid === currentUserUUID);
    // Who may change the event here: its organiser, or a guest the organiser
    // lets change it (not what guests may do otherwise). Edit event, and an
    // edit asked for on opening (editRequest), go by this one rule.
    const mayEdit = isCreator || (!!isParticipant && !!apiEvent?.guests_can_modify);

    // The Event Form's values while it is being edited (calendar FORM):
    // read from the calendar's own API where it keeps its events, else from
    // the event as listed (the old stores), when Edit is pressed.
    const [draft, setDraft] = useState<EventFormValues | null>(null);
    const [was, setWas] = useState<EventFormValues | null>(null);
    const [problem, setProblem] = useState<FormProblem | null>(null);
    const [saving, setSaving] = useState(false);
    // Another event opened: an edit of the last one is left.
    const eventId = event?.event_uuid;
    React.useEffect(() => {
        setIsEditing(false);
        setDraft(null);
    }, [eventId]);
    // Edit opens the Event Form with the event as it is now (below).
    const startEditing = React.useCallback(() => {
        setDraft(null);
        setProblem(null);
        setIsEditing(true);
    }, []);
    // Opened by the card's pencil, Edit event (V-34): editing at once, once
    // per press, as soon as the event is in and this person may change it.
    // After the reset above, which runs first when the event's id arrives.
    const editAnswered = React.useRef<number | undefined>(undefined);
    React.useEffect(() => {
        if (!editRequest || editAnswered.current === editRequest || !eventId || !mayEdit) return;
        editAnswered.current = editRequest;
        startEditing();
    }, [editRequest, eventId, mayEdit, startEditing]);
    // The form's values come with the edit kit, fetched when the page was idle,
    // so usually here already: from the calendar's API where it keeps its
    // events, else from the event as listed (the old stores).
    // An edit begun before the API answered starts from the event as listed;
    // once the API answers, a form nobody has changed yet takes its values
    // (its colour, its calendar, guests' roles), which a save changes from.
    const fromList = React.useRef(false);
    React.useEffect(() => {
        const upgrade = !!draft && draft === was && fromList.current && !!apiEvent;
        if (!isEditing || (draft && !upgrade) || !event) return;
        let live = true;
        const zone = readerZone();
        EventFormView.warm().then(
            (m) => {
                if (!live) return;
                const values = apiEvent ? m.eventValues(apiEvent, m.ownReminders(event), zone, event) : m.listedValues(event, zone);
                fromList.current = !apiEvent;
                setDraft(values);
                setWas(values);
            },
            () => {},
        );
        return () => {
            live = false;
        };
    }, [isEditing, draft, was, event, apiEvent]);

    // In the right panel the shared header carries the view's actions and the
    // close button; on the phone's own page the app bar has the way back.
    const inPanel = !onClose;
    const close = () => (onClose ? onClose() : dispatch(closeRightPanel()));

    if (!event) {
        if (gone) {
            return (
                <EventPanelFrame inPanel={inPanel}>
                    <EmptyState
                        illustration={<SpotError />}
                        title="This event isn't available"
                        description="It may have been deleted, or you're no longer one of its guests."
                        action={
                            <Button variant="outline" size="sm" onClick={close}>
                                Close
                            </Button>
                        }
                        className="pt-10"
                    />
                </EventPanelFrame>
            );
        }
        return (
            <EventPanelFrame inPanel={inPanel}>
                {isError || slow ? (
                    <ErrorState
                        subject="this event"
                        detail={isError ? undefined : SLOW_LINE}
                        onRetry={() => {
                            readAgain();
                            void mutate();
                        }}
                        className="pt-10"
                    />
                ) : (
                    <EventPanelSkeleton />
                )}
            </EventPanelFrame>
        );
    }

    const start = parseISO(event.event_start_time);
    const end = parseISO(event.event_end_time);
    // An all-day event ends at the next day's midnight: its last day is the one
    // before, counted in days (a day the clocks change on isn't 24 hours).
    const allDay = allDayItem(event, start, end);
    const lastMoment = allDay ? allDayLastDay(start, end) : end;
    // Its guest call (calendar B11), else the link in its notes, else its own room (gcal-15).
    const call = eventCallOf(event, window.location.origin);
    const callLink = call?.join ?? null;
    const join = joinOffer(callLink, start, end, new Date());

    // Edit opens the Event Form with the event as it is now; Save sends what
    // changed (components/calendar/form/saveEvent): through the calendar's own
    // API, asking the scope for an instance and "Tell guests?" for a change
    // guests would hear of, or through the /event routes for the old stores.
    // After this and following or all events, its id may name another
    // instance, so the panel closes and the lists show where everything went.
    const stopEditing = () => {
        setIsEditing(false);
        setDraft(null);
    };
    // Saves a change: the edited draft, or a guest's proposed time (calendar
    // head 4), which is for its one event of a series without asking.
    const saveChange = async (next: EventFormValues, before: EventFormValues, scope?: "this") => {
        if (saving) return;
        // Here already: the draft came with it.
        const m = await EventFormView.warm();
        const wrong = m.formProblem(next);
        setProblem(wrong);
        if (wrong) return;
        const go = async () => {
            setSaving(true);
            const deps = { makeRequest: post.makeRequest, askScope: scope ? async () => scope : askScope, askTell };
            const r = apiEvent ? await m.saveEventChange(deps, { v: next, was: before, api: apiEvent, organiser: isCreator }) : await m.saveLegacyChange(deps, event.event_uuid, next);
            setSaving(false);
            if (!r.saved) {
                // Changed meanwhile: read again, and the edit stays open. Gone: the panel says so.
                if (r.why === "stale") void mutateApi();
                if (r.why === "gone") void mutate();
                // A room it books is taken, too many or gone: said at the form's Rooms row while they stay chosen (gcal-6).
                if (r.why === "room") setProblem({ field: "rooms", message: r.message, taken: r.taken, rooms: m.roomsKey(next) });
                return;
            }
            stopEditing();
            if (r.moved) {
                closeGone();
                return;
            }
            await Promise.all([mutate(), mutateApi()]);
            refreshLists();
        };
        // A booked meeting asks before its time changes, naming its guest (CAL-BUG-4).
        const booking = event.event_booking;
        const times = m.whenOf(next);
        const at = (w: { at?: string; date?: string }) => new Date(w.at ?? `${w.date}T00:00:00`);
        const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
        const moved = minute(at(times.start)) !== minute(start) || minute(at(times.end)) !== minute(end);
        if (!booking || !moved) return go();
        dispatch(openUI({
            key: 'confirmAlert',
            data: {
                ...bookedMeetingConfirm(booking, "move", at(times.start), at(times.end)),
                onConfirm: go,
            }
        }));
    };
    const saveDraft = () => (draft && was ? saveChange(draft, was) : undefined);
    const handleClose = close;

    // Every list of events asks again: the calendar's ranges and Home's today, the months kept off screen when shown.
    // Told by a window event: an open calendar reads again through liveEvent's eventsChanged, Home's today its own.
    function refreshLists() {
        window.dispatchEvent(new Event(CALENDAR_CHANGED));
    }

    // refreshEvents re-pulls the event and the calendar after a mutation (reschedule, etc.).
    const refreshEvents = async () => {
        await mutate();
        refreshLists();
    };
    const findBetterTime = () => {
        setRescheduleUsed(true);
        setRescheduleOpen(true);
    };
    const rescheduled = (to: { start: string }) => {
        setMoved({ id: event.event_uuid, from: start.getTime(), to: Date.parse(to.start) });
        void refreshEvents();
    };

    // An event left or deleted is closed, and its copy dropped rather than asked for again.
    const closeGone = () => {
        refreshLists();
        handleClose();
        void mutate(undefined, { revalidate: false });
    };

    const executeLeave = async () => {
        try {
            await post.makeRequest({
                apiEndpoint: (CalendarPost.LeaveEvent + `/${event?.event_uuid}`) as string,
                payload: {},
                showErrorToast: true,
                failureTitle: "Couldn't leave the event",
            });
            closeGone();
        } catch {
            // The toast said why.
        }
    };

    const handleLeave = async () => {
        dispatch(openUI({
            key: 'confirmAlert',
            data: {
                title: "Leave this event?",
                description: "You're taken off its guest list. You can join again if you're invited.",
                confirmText: "Leave event",
                destructive: true,
                onConfirm: executeLeave
            }
        }));
    };

    // Deleted the way the grid deletes: nothing for good, so never "can't be undone". On the one store it
    // goes to the Trash with Undo, asking "Tell your guests it's cancelled?" first when anyone else is on
    // it; an instance asks its scope first, and a booked meeting names its guest, each then offering the Trash.
    const handleDelete = async () => {
        const parts = await deleting().catch(() => null);
        if (!parts) return void toast({ title: `Couldn't delete “${event.event_title}”`, description: "Check your connection and try again.", variant: "destructive" });
        const [{ deleteEvent, trashRoute }, { toastAction }] = parts;
        await deleteEvent(
            {
                makeRequest: post.makeRequest,
                askScope,
                askTell,
                confirm: (data) => dispatch(openUI({ key: "confirmAlert", data })),
                toast,
                action: toastAction,
                gone: closeGone,
                back: refreshLists,
                openTrash: () => router.push(trashRoute(window.location)),
                full: !!ownApi,
            },
            event,
            apiEvent?.sequence,
        );
    };

    // Which calendar it is on, in that calendar's hue, the way the calendar
    // draws it: dot and word under the title, as a task's status sits under its.
    const onGoogle = event.event_uuid.startsWith("gcal-");
    // Private or not, as the calendar's own read says it, else as the list's row did (V-643).
    const visibility = apiEvent?.visibility ?? event.event_visibility;

    // Guests' answers (calendar A2), where the calendar keeps them: a guest
    // answers, with a note for the organiser, until the event is over; the
    // organiser sees who said what, asks again, and copies the link of a
    // guest invited by email.
    const guestView = eventGuests(event, currentUserUUID);
    // A guest invited by email (a guest with no member: the server keeps an
    // address for each, though the public demo serves it blank): the lobby's
    // switch and the recap's both ask this one question.
    const outsideGuests = guestView.faces.some((f) => f.outside);
    const ended = end <= new Date();
    const callChoice = eventCallChoice(event, { mayChange: mayEdit, google: onGoogle, ended });
    const skipLobby = inviteesSkipLobby(event, { mayChange: mayEdit, google: onGoogle, ended, outsideGuests });
    // One change at a time: the switch waits, busy, while the first is asked.
    const setSkipLobby = async (on: boolean) => {
        setSkipAsked(on);
        await callActions.setInviteesWait(!on);
        setSkipAsked(null);
    };
    const answering = !onGoogle && !isCreator && guestView.answered && guestView.mine !== undefined && !ended;
    // The organiser's offer of a better time after a decline (gcal-16): the organiser alone (isCreator, never mayEdit).
    const movedHere = moved?.id === event.event_uuid && (start.getTime() === moved.from || start.getTime() === moved.to);
    const declined = movedHere ? [] : cantGo(guestView, { organiser: isCreator, google: onGoogle, ended });
    const answer = async (a: Answer, note?: string, proposal?: EventProposal | null) => {
        const ok = await sendAnswer({ post, askScope, selfId: currentUserUUID }, event, a, note, proposal);
        if (ok !== null) {
            await mutate();
            refreshLists();
        }
        return ok;
    };
    // A guest's proposed time (calendar head 4), for whoever may change the
    // event (mayEdit, as the server rules): used as any change is, or dismissed.
    const changesEvent = !onGoogle && !!apiEvent && mayEdit;
    const useProposal = async (p: EventProposal) => {
        if (!apiEvent) return;
        const m = await EventFormView.warm();
        const now = m.eventValues(apiEvent, m.ownReminders(event), readerZone(), event);
        await saveChange({ ...now, start: new Date(p.start), end: new Date(p.end) }, now, "this");
    };
    const dismissProposal = async (g: FaceGuest) => {
        try {
            await post.makeRequest(dismissProposalRequest(event.event_uuid, g.outside ? { email: g.email } : { user_uuid: g.key }));
            await mutate();
        } catch {
            // The toast said why.
        }
    };
    const nudge = async () => {
        try {
            const res = await post.makeRequest<unknown, { asked?: number }>(nudgeGuestsRequest(event.event_uuid));
            const asked = res?.asked ?? 0;
            toast(asked
                ? { title: `Asked ${asked} guest${asked === 1 ? "" : "s"} again` }
                : { title: "Nobody else to ask", description: "Everyone has answered, or was asked in the last day." });
            await mutate();
        } catch {
            // The toast said why.
        }
    };
    const copyLink = async (email: string, name: string) => {
        try {
            const res = await post.makeRequest<{ email: string }, { url?: string }>(guestLinkRequest(event.event_uuid, email));
            if (res?.url) void copy(res.url, `${name}'s answer link. Anyone with it can answer as them.`);
        } catch {
            // The toast said why.
        }
    };
    // The organiser's "Email me when guests answer" is the series', for an instance of one.
    const setEmailOnAnswers = async (on: boolean) => {
        if (!apiEvent) return;
        const failureTitle = "Couldn't change how you hear of answers";
        try {
            const target = isInstanceId(apiEvent.id)
                ? await post.makeRequest<unknown, ApiEvent>({ ...readApiEventRequest(seriesIdOf(apiEvent.id)), quiet: false, showErrorToast: true, failureTitle })
                : apiEvent;
            if (target) await post.makeRequest({ ...patchApiEventRequest(target.id, { sequence: target.sequence, email_on_answers: on }), failureTitle });
        } catch {
            // The toast said why.
        }
        void mutateApi();
    };
    // What one of its calls made, its recording and transcript (calls
    // follow-up 1): deleted by whoever may change the event (mayEdit, as the
    // server rules), soft, so Undo brings it back. The list is a lazy chunk
    // and only presents; the request, the read again and the Undo are here.
    const deleteArtefact = async (c: CallToDelete) => {
        // It leaves the list at once, so it can't be pressed twice; the read
        // again below brings it back if the server refused.
        void readArtefacts((now) => now && { ...now, data: now.data?.filter((r) => (r as { key?: unknown } | null)?.key !== c.key) }, { revalidate: false });
        try {
            await post.makeRequest(deleteCallArtefactRequest(eventUUID, c.key, c.what));
            offerUndo(deletedTitle(c.label, c.what), () => restoreBy(() => post.makeRequest(restoreCallArtefactRequest(eventUUID, c.key)), () => readArtefacts()));
        } catch {
            // The toast said why.
        } finally {
            // What's there now: without it, or as a refusal found it (a 404: deleted already).
            void readArtefacts();
        }
    };
    // A call's recap's action item as a task (gcal-new-event-notes): by
    // whoever may change the event (mayEdit, as the server rules), into a
    // project they pick; the list reads again so the item shows its task.
    // The organiser's "Send the recap to guests" is theirs alone, shown with
    // a guest by email and a call. The list only presents; these are here.
    const recapMeans = mayEdit
        ? {
              makeTask: async (key: string, index: number, project: string) => {
                  try {
                      const { makeActionTaskRequest } = await import("@/lib/calendar/eventRecap");
                      await post.makeRequest(makeActionTaskRequest(eventUUID, key, index, project));
                  } finally {
                      void readArtefacts();
                  }
              },
              projects: async () => {
                  const { projectsRequest, projectsOf } = await import("@/lib/calendar/eventRecap");
                  return projectsOf(await post.makeRequest(projectsRequest));
              },
          }
        : undefined;
    const recapSwitch =
        isCreator && apiEvent && (event?.event_call || artefacts?.data?.length) && outsideGuests
            ? {
                  on: !!apiEvent.recap_to_guests,
                  Toggle: Switch,
                  set: async (on: boolean) => {
                      const { recapToGuestsRequest } = await import("@/lib/calendar/eventRecap");
                      await post.makeRequest(recapToGuestsRequest(apiEvent.id, on));
                      void mutateApi();
                  },
              }
            : undefined;
    // What the person can do with the event, once: quiet icon buttons in the
    // right panel's header, where hovering names them; on the phone's page,
    // where nothing hovers, Edit with its name and the rest in a labelled menu
    // (PTC-53), the app bar's.
    const viewActions: EventAction[] = [
        ...(callChoice === "remove"
            ? [{ label: "Remove call", icon: VideoOff, onSelect: callActions.remove, destructive: true }]
            : callChoice === "add"
              ? [{ label: "Add a guest link", icon: Video, onSelect: () => void callActions.add() }]
              : []),
        // The assistant's actions only while it is on: off, their dialogs draw nothing.
        ...(aiOn && (isCreator || isParticipant)
            ? [
                  {
                      label: "Prep brief",
                      icon: Sparkles,
                      onSelect: () => {
                          setPrepUsed(true);
                          setPrepOpen(true);
                      },
                  },
              ]
            : []),
        ...(isCreator
            ? [
                  ...(aiOn ? [{ label: "Find a better time", icon: CalendarClock, onSelect: findBetterTime }] : []),
                  { label: "Delete event", icon: Trash2, onSelect: handleDelete, destructive: true },
                  { label: "Edit event", icon: Edit2, onSelect: startEditing, main: true },
              ]
            : isParticipant
              ? [
                    // A guest the organiser lets change the event edits it too (mayEdit).
                    ...(mayEdit ? [{ label: "Edit event", icon: Edit2, onSelect: startEditing, main: true }] : []),
                    { label: "Leave event", icon: LogOut, onSelect: handleLeave, destructive: true },
                ]
              : []),
    ];
    const phoneMain = viewActions.find((a) => a.main);

    const actions = isEditing ? (
        <>
            <Button variant="ghost" size="sm" className="h-8" onClick={stopEditing}>
                Cancel
            </Button>
            <Button size="sm" className="h-8" onClick={() => void saveDraft()} disabled={!draft} busy={saving}>
                {saving ? "Saving…" : "Save"}
            </Button>
        </>
    ) : inPanel ? (
        <>
            {viewActions.map((a) => (
                // A destructive one is red only when it is about to act: at rest
                // it is one of the row's quiet buttons. Its press and hover tint
                // are the layer's danger tone (data-tone), not a fill of its own.
                <Button key={a.label} variant="ghost" size="icon" data-tone={a.destructive ? "danger" : undefined} className={cn("h-8 w-8 text-muted-foreground", a.destructive ? "hover:text-danger-ink" : "hover:text-foreground")} title={a.label} aria-label={a.label} onClick={a.onSelect}>
                    <a.icon className="h-4 w-4" aria-hidden="true" />
                </Button>
            ))}
        </>
    ) : phoneMain ? (
        <Button variant="secondary" size="sm" onClick={phoneMain.onSelect}>
            <phoneMain.icon aria-hidden="true" />
            {phoneMain.label}
        </Button>
    ) : null;

    return (
        <EventPanelFrame
            inPanel={inPanel}
            actions={actions}
            // A guest answers at the panel's foot (calendar A2), while it's to come.
            footer={
                !isEditing && answering ? (
                    <YourAnswer
                        answer={guestView.mine}
                        note={guestView.faces.find((f) => f.key === currentUserUUID)?.note}
                        organiserName={displayNameOf(event.event_created_by) || "the organiser"}
                        onAnswer={answer}
                        proposal={guestView.myProposal}
                        // A time is proposed for one event: a whole series (opened by its own id) takes none.
                        proposeFrom={allDay || (apiEvent?.recurrence && !isInstanceId(event.event_uuid)) ? undefined : { start, end }}
                        className=""
                    />
                ) : undefined
            }
        >
                {!isEditing ? (
                    // As the task panel reads: the title, what it is under it,
                    // quiet labels in one column with each value on one line,
                    // then sections that a heading and space set apart.
                    <div data-event-view="">
                        <h2 className="text-xl font-medium tracking-tight text-foreground text-balance sm:text-2xl">{event.event_title}</h2>
                        <p className="mt-2 flex items-center gap-1.5 text-sm text-foreground">
                            {onGoogle ? <Suspense fallback={null}><GoogleMark className="size-3.5 shrink-0" /></Suspense> : <IdentityMark variant="dot" hue={isCampHue(event.calendar_hue) ? event.calendar_hue : OWN_HUE} />}
                            {onGoogle ? "Google Calendar" : event.calendar_name || "Personal event"}
                        </p>
                        {readOnly ? (
                            <p className="mt-1 text-meta text-ink-3" data-event-read-only="">
                                From a calendar you subscribe to: it changes only where it&apos;s published.
                            </p>
                        ) : null}
                        {/* Its first action, while there is a call to join
                            (lib/calendar/joinLink), as the event's pop card has it. */}
                        {callLink && join ? (
                            <Button asChild size="sm" variant={join === "primary" ? "default" : "secondary"} className="mt-4 pointer-coarse:h-11">
                                <a href={callLink} {...(call?.own ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
                                    <Video />
                                    Join call
                                </a>
                            </Button>
                        ) : null}
                        {skipLobby !== null ? (
                            <div className="mt-3" data-event-call-lobby="">
                                <EventOptionCheckbox
                                    label="Invited guests skip the lobby"
                                    hint="Guests you invited by email come straight in with their own link. When it's off, they knock and wait to be let in."
                                    checked={skipAsked ?? skipLobby}
                                    pending={skipAsked !== null}
                                    onChange={(on) => void setSkipLobby(on)}
                                />
                            </div>
                        ) : null}

                        <dl className="mt-6">
                            <div className={fieldRow()}>
                                <dt className={fieldLabel}>Date</dt>
                                <dd className="flex min-h-8 min-w-0 items-center truncate text-sm text-foreground">
                                    {isSameDay(start, lastMoment) ? format(start, "EEEE d MMMM yyyy") : `${format(start, "EEE d MMM")} to ${format(lastMoment, "EEE d MMM yyyy")}`}
                                </dd>
                            </div>
                            <div className={fieldRow()}>
                                <dt className={fieldLabel}>Time</dt>
                                <dd className="flex min-h-8 min-w-0 items-center truncate text-sm tabular-nums text-foreground">
                                    {allDay ? "All day" : isSameDay(start, end) ? `${clockTime(start)} to ${clockTime(end)}` : `${shortDateTime(start)} to ${shortDateTime(end)}`}
                                </dd>
                            </div>
                            {event.event_location ? <EventFormView.View fallback={null} render={(m) => <m.EventExtra place={event.event_location} />} /> : null}
                            {apiEvent?.rooms?.length ? (
                                <div className={fieldRow()} data-event-rooms="">
                                    <dt className={fieldLabel}>Rooms</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center truncate text-sm text-foreground">
                                        {apiEvent.rooms.map((r) => r.name).join(", ")}
                                    </dd>
                                </div>
                            ) : null}
                            {apiEvent?.recurrence ? (
                                <div className={fieldRow()} data-event-repeats="">
                                    <dt className={fieldLabel}>Repeats</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center truncate text-sm text-foreground">
                                        {apiEvent.recurrence.text || "Repeats"}
                                    </dd>
                                </div>
                            ) : null}
                            {/* Made private (V-643, gcal-1a): one line, as its card says it. */}
                            {visibility === "private" ? (
                                <div className={fieldRow()} data-event-visibility="">
                                    <dt className={fieldLabel}>Visibility</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center">
                                        <VisibilityLine visibility={visibility} />
                                    </dd>
                                </div>
                            ) : null}
                            {/* Each person's own reminders (calendar A5), where the calendar keeps them;
                                none for a guest who said no, as nobody is reminded of those. */}
                            {event.event_reminders && !onGoogle && !ended && (isCreator || guestView.mine !== "declined") ? (
                                <div className={fieldRow()} data-event-reminders="">
                                    <dt className={fieldLabel}>Reminders</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center">
                                        <Reminders.View
                                            render={(m) => (
                                                <m.ReminderRow
                                                    event={event}
                                                    phone={!inPanel}
                                                    onSaved={() => {
                                                        void mutate();
                                                        refreshLists();
                                                    }}
                                                />
                                            )}
                                            fallback={<span className="min-h-7" aria-hidden="true" data-reminders-loading="" />}
                                        />
                                    </dd>
                                </div>
                            ) : null}
                            {event.event_is_focus && (
                                <div className={fieldRow()}>
                                    <dt className={fieldLabel}>Focus time</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center truncate text-sm text-foreground">Pauses {displayNameOf(event.event_created_by) || "its owner"}&apos;s notifications</dd>
                                </div>
                            )}
                            {event.event_is_away && (
                                <div className={fieldRow()}>
                                    <dt className={fieldLabel}>Away</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center truncate text-sm text-foreground">Out of {displayNameOf(event.event_created_by) || "its owner"}&apos;s workload</dd>
                                </div>
                            )}
                            {event.event_created_by && (
                                <div className={fieldRow()}>
                                    <dt className={fieldLabel}>Organiser</dt>
                                    <dd className="flex min-h-8 min-w-0 items-center gap-2 text-sm text-foreground">
                                        <IdentityMark
                                            variant="avatar"
                                            size={20}
                                            id={avatarSeed(event.event_created_by)}
                                            label={displayNameOf(event.event_created_by) || "Unknown"}
                                            src={event.event_created_by.user_profile_object_key ? `${GetEndpointUrl.PublicAttachmentURL}?objKey=${event.event_created_by.user_profile_object_key}` : undefined}
                                        />
                                        <span className="truncate">{displayNameOf(event.event_created_by) || "Unknown"}</span>
                                    </dd>
                                </div>
                            )}
                        </dl>

                        <EventGuestList
                            guests={guestView}
                            organiser={isCreator}
                            ended={ended}
                            onNudge={() => void nudge()}
                            onCopyLink={(email, name) => void copyLink(email, name)}
                            emailOnAnswers={apiEvent?.email_on_answers}
                            onEmailOnAnswers={apiEvent ? (on) => void setEmailOnAnswers(on) : undefined}
                            onUseProposal={changesEvent && !ended ? useProposal : undefined}
                            onDismissProposal={changesEvent ? dismissProposal : undefined}
                        />
                        <RescheduleOffer guests={declined} onFind={aiOn ? findBetterTime : undefined} />

                        <section className="mt-6 space-y-2">
                            <h3 className={sectionTitle}>Notes</h3>
                            {event.event_description && !isRichNotes(event.event_description) ? (
                                // Typed into a plain field: its own line breaks.
                                <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground">{event.event_description}</p>
                            ) : event.event_description ? (
                                <SafeHtml
                                    as="div"
                                    sanitizer={sanitizeRichHtml}
                                    html={event.event_description}
                                    className="text-sm leading-relaxed text-foreground max-w-none [&_a]:text-primary [&_a]:underline [&_a]:break-all"
                                />
                            ) : (
                                <p className="text-sm text-muted-foreground">No notes.</p>
                            )}
                        </section>
                        {apiEvent?.files?.length ? <EventFormView.View fallback={null} render={(m) => <m.EventExtra files={apiEvent.files} />} /> : null}
                        {artefacts?.data?.length || recapSwitch ? (
                            <Suspense fallback={null}>
                                <EventRecordings
                                    body={artefacts}
                                    recap={recapMeans}
                                    recapToGuests={recapSwitch}
                                    selfUUID={currentUserUUID}
                                    onPlay={(call) => {
                                        // The one player reads the call by the event's own routes: its recording, or that it
                                        // wasn't recorded, and its words when it kept some (head C2).
                                        const at = `${eventArtefactsUrl(eventUUID)}/${encodeURIComponent(call.key)}`;
                                        dispatch(openUI({ key: "recordingPlayer", data: { mediaPath: `${at}/recording`, transcriptPath: call.transcript ? `${at}/transcript` : undefined, fileName: `${event.event_title} ${call.recorded ? "recording" : "transcript"}`, home: "event" } }));
                                    }}
                                    onDelete={mayEdit ? deleteArtefact : undefined}
                                    // Beside the calendar, a link that leaves the event closes the panel, so the page it
                                    // opens isn't squeezed beside it (DESIGN-BUILD-61's MUST 1); a phone's page just leaves.
                                    onLeave={inPanel ? close : undefined}
                                />
                            </Suspense>
                        ) : null}

                    </div>
                ) : draft ? (
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            void saveDraft();
                        }}
                        onKeyDown={submitOnModEnter}
                        data-event-edit=""
                    >
                        <EventFormView.View
                            render={(m) => (
                                <m.EventForm
                                    values={draft}
                                    onChange={setDraft}
                                    full={!!apiEvent}
                                    organiser={isCreator}
                                    exclude={currentUserUUID ? [currentUserUUID] : []}
                                    problem={problem}
                                    ownTimeRefused={apiEvent?.own_time_refused}
                                    titleClassName="font-sans text-xl font-medium tracking-tight sm:text-2xl"
                                    autoFocusTitle
                                    layout="panel"
                                />
                            )}
                            fallback={<EventPanelSkeleton />}
                        />
                    </form>
                ) : (
                    // The edit kit on its way (rarely: it is fetched when the page is idle).
                    <EventPanelSkeleton />
                )}
            {rescheduleUsed ? (
                <Reschedule.View
                    render={(m) => <m.default open={rescheduleOpen} onOpenChange={setRescheduleOpen} eventUUID={event.event_uuid} onRescheduled={rescheduled} />}
                    fallback={null}
                />
            ) : null}
            {prepUsed ? (
                <MeetingPrep.View render={(m) => <m.default open={prepOpen} onOpenChange={setPrepOpen} eventUUID={event.event_uuid} />} fallback={null} />
            ) : null}
            {!inPanel && !isEditing ? <PhoneEventMenu actions={viewActions.filter((a) => !a.main)} /> : null}
            {scopePrompt}
            {tellPrompt}
        </EventPanelFrame>
    );
}

/** Something the person can do with an event, from its panel or its page: a menu row with its icon. */
interface EventAction extends EventMenuItem {
    icon: React.ElementType;
    /** The phone page's one named button. */
    main?: boolean;
}

/**
 * The phone page's labelled menu (PTC-53), in the app bar: the page's one "…",
 * as the bar leaves the calendar's own options off an event's page. In a row
 * of its own it sat under the bar's, alone when there was no Edit (DB-48).
 */
function PhoneEventMenu({ actions }: { actions: EventAction[] }) {
    if (!actions.length) return null;
    return (
        <PhoneBarActions>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More actions">
                        <Ellipsis />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                    <EventMenuRows items={actions} />
                </DropdownMenuContent>
            </DropdownMenu>
        </PhoneBarActions>
    );
}

/**
 * The panel's frame in every state (loading, missing, read, edited), so its
 * header and its body's inset never move between them. In the desktop right
 * panel the shared 48px header carries "Event", the view's actions and the
 * close button; on the phone's own page the app bar already says where you
 * are and has the way back (and the menu), so Edit takes a row of its own.
 */
function EventPanelFrame({ inPanel, actions, footer, children }: { inPanel: boolean; actions?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode }) {
    return (
        <div className="flex h-full min-h-0 flex-col bg-background" data-event-panel="">
            {inPanel ? (
                <RightPanelHeader titleKey="event" actions={actions} />
            ) : actions ? (
                <div className="flex h-12 shrink-0 items-center justify-end gap-1 border-b border-border/60 px-3">{actions}</div>
            ) : null}
            {/* Block: Radix's display:table grew past the edge. */}
            <ScrollArea className="min-h-0 flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block">
                <div className="px-6 pb-8 pt-5">{children}</div>
            </ScrollArea>
            {/* Pinned at the foot, a hairline above, however long the notes run:
                the guest's answer, as the card and the phone's sheet keep it. */}
            {footer ? (
                <div className="shrink-0 border-t border-line px-6 py-3" data-event-panel-foot="">
                    {footer}
                </div>
            ) : null}
        </div>
    );
}

/**
 * Whether the server answered that this event isn't there for this person:
 * deleted, never theirs, or an id it can't read. A 404 without a message is
 * a server without the route (an older one), not an answer about the event.
 */
function isUnavailable(err: unknown): boolean {
    const res = (err as { response?: { status?: number; data?: { msg?: unknown } } } | undefined)?.response;
    if (!res) return false;
    if (res.status === 400 || res.status === 403) return true;
    return res.status === 404 && typeof res.data?.msg === "string";
}

/** The event as a list already loaded holds it (the calendar's range, Home's today), to show while the event itself comes. */
function listedCopy(cache: Cache | undefined, uuid: string): CalendarEventInterface | undefined {
    if (!uuid || !cache) return undefined;
    for (const key of cache.keys()) {
        if (typeof key !== "string" || !key.startsWith(GetEndpointUrl.GoogleCalendarEvents)) continue;
        const hit = (cache.get(key)?.data as GetEventsResponse | undefined)?.data?.find((e) => e.event_uuid === uuid);
        if (hit) return hit;
    }
    return undefined;
}
