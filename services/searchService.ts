import type { SearchWithin } from "@/lib/search/within";
import { PostEndpointUrl } from "@/services/endPoints";
import { usePost } from "@/hooks/usePost";
import { useCallback } from "react";
import axiosInstance from "@/lib/axiosInstance";

/**
 * A calendar event as search finds it (the backend's events index, written
 * from the calendar's store): never its notes, who is on it or an address.
 * A timed event's start and end are in seconds; an all-day one has its dates
 * ("2026-10-30", the end the day after its last).
 */
export interface SearchEventHit {
    event_uuid: string;
    event_title?: string;
    event_location?: string;
    event_kind?: string;
    event_start?: number;
    event_end?: number;
    event_start_date?: string;
    event_end_date?: string;
    event_tz?: string;
    event_repeats?: boolean;
    event_organiser_id?: string;
    event_organiser_full_name?: string;
    event_calendar_id?: string;
    event_project_id?: string;
    event_private?: boolean;
    created_date?: number;
    updated_date?: number;
}

/**
 * A line said in a call (zoom-13), as the one Search Query returns it: who said
 * it, where in the call (ms from its start) and the call it belongs to. Its
 * recording id is the egress id, or the call's key when nobody recorded it
 * (has_media false). Only a member, now, of the channel or chat the call was in
 * gets it, once the call has ended; times are in seconds.
 */
export interface SearchTranscriptHit {
    transcript_id: string;
    transcript_text?: string;
    transcript_offset_ms?: number;
    transcript_recording_id?: string;
    transcript_has_media?: boolean;
    transcript_conv_id?: string;
    transcript_conv_kind?: "channel" | "dm" | "group";
    transcript_by_user_id?: string;
    transcript_by_user_full_name?: string;
    transcript_call_started_at?: number;
    created_date?: number;
    deleted_date?: number;
}

/**
 * A table as search finds it (the backend's tables index, written from the
 * tables' store; business/DataTable searchEntries.go): only one its reader may
 * open.
 */
export interface SearchTableHit {
    table_uuid: string;
    table_name?: string;
    table_description?: string;
    table_icon?: string;
    created_date?: number;
    updated_date?: number;
}

/**
 * A table's row as search finds it: its title is its table's naming field
 * (the primary field) and its table's name as they are now, both named on
 * each page by the server; only a row its reader may open.
 */
export interface SearchRowHit {
    row_uuid: string;
    row_table_id: string;
    row_title?: string;
    row_table_name?: string;
    created_date?: number;
    updated_date?: number;
}

export interface SearchResult {
    type: "chat" | "post" | "comment" | "attachment" | "doc" | "board" | "task" | "user" | "project" | "channel" | "team" | "event" | "transcript" | "table" | "row";
    event?: SearchEventHit;
    transcript?: SearchTranscriptHit;
    table?: SearchTableHit;
    row?: SearchRowHit;
    chat?: any;
    post?: any;
    comment?: any;
    attachment?: any;
    doc?: any;
    board?: any;
    task?: any;
    user?: any;
    project?: any;
    channel?: any;
    team?: any;
    highlight?: Record<string, string[]>;
}

interface SearchResponse {
    page: SearchResult[];
    has_more: boolean;
    /** The cursor of the page after this one, while has_more. */
    next?: string;
}

/** `quiet`: no toast for a failed search, where the screen says so itself. */
export const useGlobalSearch = ({ quiet = false }: { quiet?: boolean } = {}) => {
    const { makeRequest, isSubmitting } = usePost();

    const search = useCallback(async (searchText: string): Promise<SearchResponse | undefined> => {
        return makeRequest<{ global_search_text: string }, SearchResponse>({
            apiEndpoint: PostEndpointUrl.GlobalSearch,
            payload: { global_search_text: searchText },
            showToast: false,
            quiet
        });
    }, [makeRequest, quiet]);

    return { search, isSubmitting };
};

/** The search's one address: what is searched goes in the body (searchBody). */
export const SEARCH_PATH = PostEndpointUrl.GlobalSearch;

/**
 * A search as the server reads it (GlobalSearchInfo): the words, the page
 * after a cursor, and at most one conversation (QA F-15), by its kind. In the
 * body of a POST to the one address (fluid-13): the words in the address made
 * each text a new URL, and a new URL cost the browser a CORS preflight before
 * the search could leave. The one address's preflight is asked once and kept.
 */
export const searchBody = (searchText: string, within?: SearchWithin | null, after?: string) => ({
    global_search_text: searchText.trim(),
    ...(after ? { after } : {}),
    ...(within ? { [within.kind]: within.id } : {}),
});

/**
 * The search as useFetch reads it: the POST of its body to the one address, and the key SWR keeps its answer under,
 * the body in it (useFetch keys a read by its URL unless its caller names the key), so each text is its own answer.
 */
export const searchRead = (searchText: string, within?: SearchWithin | null) => {
    const data = searchBody(searchText, within);
    return { key: `${SEARCH_PATH} ${JSON.stringify(data)}`, config: { method: "post", data } as const };
};

/**
 * The page of a search after the cursor a page answered with (its next), for
 * "Show more": the server asks the index for the hits after that page's last.
 * As the search page's (lib/search/queryApi): no toast, Show more stays.
 */
export async function fetchSearchPage(searchText: string, after: string, within?: SearchWithin | null): Promise<SearchResponse> {
    const res = await axiosInstance.post(SEARCH_PATH, searchBody(searchText, within, after), { suppressErrorToast: true });
    const data = res.data?.data ?? {};
    return { page: data.page ?? [], has_more: !!data.has_more, next: data.next };
}
