"use client"

import { useState, useCallback, useMemo } from "react"
import type { AxiosRequestConfig } from "axios"
import { useAppRouter } from "@/lib/navigation/appRouter"
import { useFetch } from "@/hooks/useFetch"
import { busyWaitMs, drawnAsTyped, useSupersededAbort, useTypedQuery } from "@/hooks/useTypedQuery"
import { isAbortedRequest } from "@/lib/http/aborted"
import { narrowHits } from "@/lib/search/narrow"
import { getTitle } from "@/lib/utils/helpers/search"
import { useSearchResultActions } from "@/hooks/useSearchResultActions"
import { fetchSearchPage, SEARCH_PATH, searchRead, type SearchResult } from "@/services/searchService"
import { searchWithinHref, withinParam, type SearchWithin } from "@/lib/search/within"
import { scopedText, searchPageHref } from "@/lib/search/scopePrefix"
import type { SearchScope } from "@/lib/search/scopes"

const NO_RESULTS: SearchResult[] = []
// The palette's searches say nothing on a 429: the box waits it out (hooks/useTypedQuery).
const BUSY_QUIET: AxiosRequestConfig = { quietStatuses: [429] }

interface UseSearchProps {
    initialQuery?: string;
    /** One conversation to search in (QA F-15); everything when unset. */
    within?: SearchWithin | null;
    /** One kind to search for (the palette's prefix scope, linear-28); every kind when unset. */
    scope?: SearchScope | null;
}

export const useSearch = ({
    initialQuery = "",
    within = null,
    scope = null,
}: UseSearchProps = {}) => {
    const [inputValue, setInputValue] = useState(initialQuery)
    const answer = useSearchAnswer(inputValue, { within, scope })
    const router = useAppRouter()

    // No "open" of its own any more (fluid-13): nothing read it, and the effect
    // that kept it set it again on every send. A send in a key's later commit
    // (the floor passing mid-key on a slow machine) cost the palette one more
    // render and commit for it.
    const handleClear = useCallback(() => setInputValue(""), [])

    // A search narrowed to one conversation stays narrowed (QA F-15): Enter
    // in its field opened the whole workspace's search for the same words. A
    // scope's opens on the search page's chip for it.
    const handleSearchSubmit = useCallback((query?: string) => {
        const searchQuery = (query || inputValue).trim()
        if (searchQuery.length >= 2) {
            router.push(within ? searchWithinHref(within, searchQuery) : searchPageHref(searchQuery, scope))
        }
    }, [inputValue, router, within, scope])

    // One mapping for where a hit opens (resultPath), as the page's links and
    // the palette's rows use: this switch spelled it out a second time, and
    // sent a DM message to /app/chat/<message id>. A person opens their card.
    const closeOnOpen = useCallback(() => setInputValue(""), [])
    const { handleResultClick, handlePreview } = useSearchResultActions(closeOnOpen)

    return { inputValue, setInputValue, ...answer, handleClear, handleResultClick, handlePreview, handleSearchSubmit }
}

/**
 * The search's answer to what is typed, apart from the field's own state
 * (fluid-13): the palette keeps the field and draws this in the hit rows'
 * part alone, so an answer that lands renders the rows, not the palette.
 */
export function useSearchAnswer(inputValue: string, { within = null, scope = null }: Pick<UseSearchProps, "within" | "scope"> = {}) {
    // Searched while typed (fluid-13): hooks/useTypedQuery.
    const [landed, setLanded] = useState<{ text: string; failure?: unknown } | null>(null)
    const sentValue = useTypedQuery(inputValue, landed?.text ?? null, { failure: landed?.failure, resend: () => void retrySearch() })

    const searching = sentValue.length >= 2
    const q = sentValue
    // What the server reads: the words, with a scope's kinds as type: ahead
    // of them (lib/search/scopePrefix).
    const text = scopedText(q, scope)
    // A query in a conversation, or in a scope, is its own search (QA F-15):
    // its answer, and the pages Show more fetches for it, never join the same
    // words searched everywhere.
    const searchKey = (words: string) => scopedText(words, scope) + (within ? `\u0000${withinParam(within)}` : "")
    const key = searchKey(q)
    // This query's own answer, and only its own: no other query's answer
    // stands in for it in SWR's cache (keepPreviousData did, and a failed
    // search kept the last query's results under the new query's heading,
    // QA DSA-04).
    // Sent in a POST's body to the one address (services/searchService), so
    // a new text costs no CORS preflight; kept per body, under the key the
    // service builds (hooks/useFetch's fetchConfig.key).
    // The search the next text supersedes is aborted (hooks/useTypedQuery).
    const read = searchRead(text, within)
    const signal = useSupersededAbort(key)
    const typed = inputValue.trim()
    const { data: searchData, isLoading, isError: readError, mutate: retrySearch } = useFetch<any>(
        searching ? SEARCH_PATH : "",
        undefined,
        // An answer that lands while the keys still come draws with the next key (hooks/useTypedQuery).
        { revalidateOnFocus: false, key: searching ? read.key : "", use: [drawnAsTyped(q, typed)] },
        { ...BUSY_QUIET, ...read.config, signal },
    )
    // An aborted search kept in SWR's cache is no failure: a text typed again asks again.
    const isError = isAbortedRequest(readError) ? undefined : readError
    // A 429 isn't a failure to show: the last answer stays while the box waits.
    const busy = busyWaitMs(isError) !== undefined
    // This query's search failed, whatever an earlier one found.
    const failed = searching && Boolean(isError) && !busy && searchData === undefined
    // Only a 429 is the box's to hold on (by its identity, as SWR keeps it).
    const failure = busy && searchData === undefined ? isError : undefined
    if (searching && (searchData !== undefined || isError) && (landed?.text !== q || landed.failure !== failure)) setLanded({ text: q, failure })

    // The last answer, with the query it answered, stays up while the next one
    // is on its way. Each new query was a new key with nothing in it, so the
    // results blinked to a skeleton and back on every pause in typing, and the
    // command palette swapped its commands in and out under the cursor. It
    // never stands in for a query whose search failed.
    // Kept as the answer arrives, while rendering (React's "information from
    // previous renders"): an effect would cost the palette a commit a key.
    // Kept as it is while it holds the same page.
    const [last, setLast] = useState<{ key: string; q: string; data: any } | null>(null)
    if (searching && searchData !== undefined && (last?.key !== key || last.data?.data?.page !== searchData?.data?.page)) {
        setLast({ key, q, data: searchData })
    }
    const shown = searchData !== undefined ? { key, q, data: searchData } : searching && !failed ? last : null
    const shownData = shown?.data
    const shownQ = shown?.q
    const narrowed = useMemo(
        () => (shownQ !== undefined && typed !== shownQ ? narrowHits<SearchResult>(shownData?.data?.page ?? NO_RESULTS, shownQ, typed, getTitle) : null),
        [shownData, shownQ, typed],
    )
    const answer = shown && narrowed ? { key: shown.key, q: typed, data: { data: { page: narrowed } } } : shown
    // The shown results answer the query being searched (not one before it).
    const current = searching && answer?.key === key

    // One empty list, so a list with nothing in it is the same list each render.
    const firstPage: SearchResult[] = (searching && answer?.data?.data?.page) || NO_RESULTS

    // The pages "Show more" fetched after the first, for the query they were
    // fetched for: a new query starts from its own first page. The page used
    // to say "20 results" for the first 20 of any number, with no way on.
    const [more, setMore] = useState<{ key: string; rows: SearchResult[]; next?: string; hasMore: boolean }>({ key: "", rows: [], hasMore: false })
    const [isLoadingMore, setIsLoadingMore] = useState(false)
    // Show more has answered for this query, even with nothing.
    const ownMore = current && more.key === key
    const results: SearchResult[] = useMemo(() => (ownMore ? [...firstPage, ...more.rows] : firstPage), [ownMore, firstPage, more.rows])
    // Only the query's own first page goes on to its next: an earlier query's
    // cursor would fetch that query's second page under this one.
    const hasMore = current && (ownMore ? more.hasMore : !!answer?.data?.data?.has_more)
    const nextCursor: string | undefined = !current ? undefined : ownMore ? more.next : answer?.data?.data?.next

    const loadMore = useCallback(async () => {
        if (!hasMore || !nextCursor || isLoadingMore) return
        setIsLoadingMore(true)
        try {
            const page = await fetchSearchPage(text, nextCursor, within)
            setMore((m) => {
                const before = m.key === key ? m.rows : []
                return { key, rows: [...before, ...page.page], next: page.next, hasMore: page.has_more && !!page.next }
            })
        } catch {
            // Show more stays; pressing it again asks again.
        } finally {
            setIsLoadingMore(false)
        }
    }, [hasMore, nextCursor, isLoadingMore, key, text, within])
    // Typed ahead of the text sent: its answer isn't due yet, so nothing is
    // "not found" (the palette said "Nothing called “Wh”" between two keys).
    const pending = typed.length >= 2 && typed !== q
    // Waiting with nothing to show yet (a first search, not a refinement), and
    // refreshing while an older answer shows, which lists dim. A failed search
    // being asked again stays failed until it answers (isRetrying), so the
    // page doesn't flicker between its error and a skeleton.
    const asking = searching && (isLoading || busy) && !failed
    // A text that goes on from an empty answer to the same search has nothing
    // coming (narrowHits: the newer answer can't have more), so nothing is
    // waited on. At a person's pace some keys send and some wait, and
    // "Searching…" came back between keys only for the text's own empty
    // answer to take it away (fluid-13).
    const nothingComing = narrowed !== null && !shownData?.data?.page?.length && !!shown && shown.key === searchKey(shown.q)
    const isSearching = (asking || pending) && results.length === 0 && !nothingComing
    // An answer is due, waited on or not: nothing is "not found" until the
    // text's own answer is in. A longer text can find more than an empty
    // answer before it (the server matches a message's words whole and
    // fuzzily; OR; typed filters), so the empty state looks for it instead.
    const answerDue = (asking || pending) && results.length === 0
    // Narrowed rows all match what's typed, so they don't dim.
    const isRefreshing = (asking || pending) && results.length > 0 && !narrowed

    return {
        sentValue,
        results,
        // The query the results answer: the one typed, or while its answer is
        // on its way, the one before.
        resultsFor: answer?.q ?? "",
        isLoading: isSearching,
        isRefreshing,
        answerDue,
        // This query's search failed, so the page says so rather than
        // "nothing matches", and shows no earlier query's results.
        isError: failed,
        // Try again is under way.
        isRetrying: failed && isLoading,
        retry: () => void retrySearch(),
        // More than these: "20+ results", and Show more fetches the next page.
        hasMore,
        loadMore,
        isLoadingMore,
    }
}
