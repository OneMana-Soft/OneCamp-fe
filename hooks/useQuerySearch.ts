"use client"

import { useCallback, useMemo, useState } from "react"
import { useAppRouter } from "@/lib/navigation/appRouter"
import useSWR from "swr"
import { busyWaitMs, drawnAsTyped, useSupersededAbort, useTypedQuery } from "@/hooks/useTypedQuery"
import { isAbortedRequest } from "@/lib/http/aborted"
import { narrowHits } from "@/lib/search/narrow"
import { getTitle } from "@/lib/utils/helpers/search"
import { useSearchResultActions } from "@/hooks/useSearchResultActions"
import { querySearch, querySearchKey, querySearchRequest, queryNotes, scopeTotals, shownCounts, type QuerySearchAnswer, type QuerySort } from "@/lib/search/queryApi"
import { searchWithinHref, type SearchWithin } from "@/lib/search/within"
import type { SearchScope } from "@/lib/search/scopes"
import type { SearchResult } from "@/services/searchService"

const NO_RESULTS: SearchResult[] = []

interface UseQuerySearchProps {
    initialQuery?: string
    /** The chip the page opens on (its address's in=). */
    initialScope?: SearchScope
    /** One conversation to search in (QA F-15); everything when unset. */
    within?: SearchWithin | null
}

/**
 * The search page's search on the one grammar (POST /query/search, docs
 * C2-1): the text is the server's to read, so a modifier typed or written by
 * a filter chip filters there, and the chips' counts are the server's honest
 * counts (D-23), never "20+". The chip on show and the order are the
 * server's to apply, page by page.
 *
 * As the palette's search does (hooks/useSearch.ts): the last answer stays up
 * while the next is on its way, never for a query whose search failed, and
 * the pages Show more fetched belong to the search they were fetched for.
 */
export function useQuerySearch({ initialQuery = "", initialScope = "all", within = null }: UseQuerySearchProps = {}) {
    const field = useQuerySearchField({ initialQuery, within })
    return { ...field, ...useQuerySearchAnswer(field.inputValue, { initialScope, within }) }
}

/**
 * The search page's field, apart from its answer (fluid-13): what is typed,
 * what Enter does with it, and what opening a hit does. The page keeps this
 * and draws useQuerySearchAnswer in a part of its own, so an answer that
 * lands renders that part, not the page around the field.
 */
export function useQuerySearchField({ initialQuery = "", within = null }: Pick<UseQuerySearchProps, "initialQuery" | "within"> = {}) {
    const [inputValue, setInputValue] = useState(initialQuery)
    const router = useAppRouter()
    const { handleResultClick, handlePreview } = useSearchResultActions()

    const handleSearchSubmit = useCallback((query?: string) => {
        const text = (query || inputValue).trim()
        if (text.length >= 2) router.push(within ? searchWithinHref(within, text) : `/app/search?query=${encodeURIComponent(text)}`)
    }, [inputValue, router, within])

    return { inputValue, setInputValue, handleResultClick, handlePreview, handleSearchSubmit }
}

/**
 * The search's answer to what is typed (as hooks/useSearch.ts's
 * useSearchAnswer is the palette's): sent while typed, the chip on show and
 * the order, the counts, the notes, and the pages Show more fetched.
 */
export function useQuerySearchAnswer(
    inputValue: string,
    { initialScope = "all", within = null, view = null }: Pick<UseQuerySearchProps, "initialScope" | "within"> & {
        /** A saved search opened: run as the reader while its text is searched. */
        view?: { id: string; text: string } | null
    } = {},
) {
    // Searched while typed (fluid-13): hooks/useTypedQuery.
    const [landed, setLanded] = useState<{ text: string; failure?: unknown } | null>(null)
    const sentValue = useTypedQuery(inputValue, landed?.text ?? null, { failure: landed?.failure, resend: () => void mutate() })
    const q = sentValue
    const searching = q.length >= 2

    // A new query starts on All: a chip picked for the last words may hold nothing now.
    const [scopeState, setScopeState] = useState<{ q: string; scope: SearchScope }>({ q, scope: initialScope })
    const scope = scopeState.q === q ? scopeState.scope : "all"
    const setScope = useCallback((s: SearchScope) => setScopeState({ q, scope: s }), [q])
    const [sort, setSort] = useState<QuerySort>("best")

    const viewId = view && view.text === q ? view.id : undefined
    const request = useMemo(() => (searching ? querySearchRequest(q, scope, sort, within, undefined, viewId) : null), [searching, q, scope, sort, within, viewId])
    const key = request ? querySearchKey(request) : ""
    // The search the next key supersedes is aborted (hooks/useTypedQuery); kept in SWR's cache, it is no failure.
    const signal = useSupersededAbort(key)
    const typed = inputValue.trim()
    const { data, error: readError, isLoading, mutate } = useSWR<QuerySearchAnswer>(key || null, () => querySearch(request!, signal), {
        revalidateOnFocus: false,
        shouldRetryOnError: false,
        // An answer that lands while the keys still come draws with the next key (hooks/useTypedQuery).
        use: [drawnAsTyped(q, typed)],
    })
    const error = isAbortedRequest(readError) ? undefined : readError
    // A 429 isn't a failure to show: the last answer stays while the box
    // waits it out (queryApi asks with no toast).
    const busy = busyWaitMs(error) !== undefined
    const failed = searching && Boolean(error) && !busy && data === undefined
    // Only a 429 is the box's to hold on (by its identity, as SWR keeps it).
    const failure = busy && data === undefined ? error : undefined
    if (searching && (data !== undefined || error) && (landed?.text !== q || landed.failure !== failure)) setLanded({ text: q, failure })

    // The page draws an answer's rows only for the text in the field (fluid-13,
    // MAIN's ruling 5 Dec): one for a text the keys have gone past leaves the
    // rows on show, narrowed to what is typed where they still match, until
    // the settled text's answer lands. Each result set drawn while the keys
    // came cost the phone ~12 commits at 4x (app/app/search/searchTypingCommits.test).
    // Its landing still counts for what is sent next (setLanded above); the
    // palette (hooks/useSearch.ts) draws such answers as they come.
    const drawn = q === typed ? data : undefined
    // The last answer drawn, with the search it answered, stays up while the
    // next is on its way (kept while rendering, as hooks/useSearch.ts does).
    const [last, setLast] = useState<{ key: string; q: string; data: QuerySearchAnswer } | null>(null)
    if (searching && drawn !== undefined && (last?.key !== key || last.data !== drawn)) {
        setLast({ key, q, data: drawn })
    }
    const answer = drawn !== undefined ? { key, q, data: drawn } : searching && !failed ? last : null
    const current = searching && answer?.key === key
    const answerData = answer?.data
    const answerQ = answer?.q
    const narrowed = useMemo(
        () => (answerQ !== undefined && typed !== answerQ ? narrowHits<SearchResult>(answerData?.page ?? NO_RESULTS, answerQ, typed, getTitle) : null),
        [answerData, answerQ, typed],
    )
    const firstPage = (searching && (narrowed ?? answer?.data.page)) || NO_RESULTS

    // The pages Show more fetched after the first, for the search they were
    // fetched for; the newest page's counts are the ones shown (each page's
    // are counted again).
    const [more, setMore] = useState<{ key: string; rows: SearchResult[]; next?: string; hasMore: boolean; latest?: QuerySearchAnswer }>({ key: "", rows: [], hasMore: false })
    const [isLoadingMore, setIsLoadingMore] = useState(false)
    const ownMore = current && more.key === key
    const results = useMemo(() => (ownMore ? [...firstPage, ...more.rows] : firstPage), [ownMore, firstPage, more.rows])
    const hasMore = current && (ownMore ? more.hasMore : !!answer?.data.has_more)
    const nextCursor = !current ? undefined : ownMore ? more.next : answer?.data.next
    const latest = ownMore && more.latest ? more.latest : answer?.data

    const loadMore = useCallback(async () => {
        if (!hasMore || !nextCursor || isLoadingMore || !request) return
        setIsLoadingMore(true)
        try {
            const page = await querySearch({ ...request, after: nextCursor })
            setMore((m) => {
                const before = m.key === key ? m.rows : []
                return { key, rows: [...before, ...page.page], next: page.next, hasMore: page.has_more && !!page.next, latest: page }
            })
        } catch {
            // Show more stays; pressing it again asks again.
        } finally {
            setIsLoadingMore(false)
        }
    }, [hasMore, nextCursor, isLoadingMore, request, key])

    // The counts: the server's, and once every page is in, the rows (D-23).
    // While another search's answer stands in, its own counts do: the rows
    // it shows aren't this search's.
    const counts = useMemo(
        () => shownCounts(scopeTotals(latest?.totals ?? {}), results, scope, current ? hasMore : true),
        [latest, results, scope, current, hasMore],
    )
    const total = counts[scope]
    const shownAnswer = answer?.data
    const notes = useMemo(() => (current ? queryNotes(shownAnswer) : []), [current, shownAnswer])

    // Typing ahead of the search: no answer is due yet, so nothing is "not found".
    const pending = typed.length >= 2 && typed !== q
    const asking = searching && (isLoading || busy) && !failed
    // Nothing is coming for a text that goes on from an empty answer to the
    // same search (as hooks/useSearch.ts): the page doesn't wait on it.
    const nothingComing = narrowed !== null && !answerData?.page?.length && !!answer && answer.key === querySearchKey(querySearchRequest(answer.q, scope, sort, within, undefined, view && view.text === answer.q ? view.id : undefined))
    const isSearching = (asking || pending) && results.length === 0 && !nothingComing
    // As hooks/useSearch.ts: an answer is due, waited on or not.
    const answerDue = (asking || pending) && results.length === 0
    // Narrowed rows all match what's typed, so they don't dim.
    const isRefreshing = (asking || pending) && results.length > 0 && !narrowed

    return {
        sentValue,
        results,
        // The query the results answer: the one typed, or while its answer is on its way, the one before.
        resultsFor: answer?.q ?? "",
        scope,
        setScope,
        sort,
        setSort,
        // Each chip's count, and the count of the chip on show, as D-23 shows them.
        counts,
        total,
        // How the text was read, and what couldn't be applied, in the server's words.
        notes,
        isLoading: isSearching,
        isRefreshing,
        answerDue,
        isError: failed,
        isRetrying: failed && isLoading,
        retry: () => void mutate(),
        hasMore,
        loadMore,
        isLoadingMore,
    }
}
