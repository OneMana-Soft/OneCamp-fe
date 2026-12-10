"use client"

import { useSearchParams } from "next/navigation"
import { ScrollArea } from "@/components/ui/scroll-area"
import { LazySearchInput } from "@/components/ui/lazy-search-input"
import { ArrowLeft, ChevronRight, Sparkles } from "@/lib/icons"
import { useRouter } from "next/navigation"
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { useQuerySearchAnswer, useQuerySearchField } from "@/hooks/useQuerySearch"
import { answerDueLine } from "@/lib/search/narrow"
import { useFetch, useFetchOnlyOnce } from "@/hooks/useFetch"
import { useAIAvailable } from "@/hooks/useClientConfig"
import { GetEndpointUrl } from "@/services/endPoints"
import type { UserProfileInterface } from "@/types/user"
import { searchResultKeys } from "@/lib/utils/helpers/search"
import { cn } from "@/lib/utils/helpers/cn"
import { WhoKnowsSlot } from "@/components/whoKnows/WhoKnowsSlot"
import { moveListFocus } from "@/lib/search/listFocus"
import { looksLikeQuestion, paletteTargets } from "@/lib/search/paletteMatch"
import { useSelector } from "react-redux"
import type { RootState } from "@/store/store"
import { resultPath } from "@/lib/search/resultPath"
import { groupResults, isScope, visibleScopes, type SearchScope } from "@/lib/search/scopes"
import { querySearch, querySearchKey, querySearchRequest } from "@/lib/search/queryApi"
import { useFreeWords } from "@/hooks/useFreeWords"
import { HubRowSkeleton } from "@/components/ui/hubRow"
import { ScopeChips } from "@/components/search/scopeChips"
import { SearchResultRow } from "@/components/search/searchResultRow"
import { useStableCallback } from "@/hooks/useStableCallback"
import type { SearchResult } from "@/services/searchService"
import { ErrorState } from "@/components/ui/error-state"
import { askAIHref } from "@/lib/search/askAI"
import { readSearchWithin, withinParam, type SearchWithin } from "@/lib/search/within"
import { addressLater } from "@/lib/navigation/addressLater"
import { useTabInAddress } from "@/components/task/tabInAddress"
import { SearchWithinChip, useWithinName } from "@/components/search/searchWithinChip"
import { lazyPart } from "@/lib/lazy/lazyPart"

// The filter chips (with the grammar they write in), the AI's answer and the
// connected apps' results are chunks of their own: the page is at its source
// ceiling (app/firstLoad.test.ts). So is Who knows' strip (WhoKnowsSlot). A
// part whose code can't come (offline) is nothing, and the page carries on:
// React.lazy threw to the page's error screen, and kept that failure for the
// rest of the visit, Try again included.
// The filter row's parts, the order's menu and the empty states' art are one
// chunk (components/search/searchPageParts), asked for at the first render.
const parts = () => import("@/components/search/searchPageParts")
const queryFilters = lazyPart(() => parts().then((m) => m.QueryFilters))
const searchAnswer = lazyPart(() => import("@/components/ai/SearchAnswer").then((m) => m.default))
const connectorResults = lazyPart(() => import("@/components/ai/ConnectorSearchResults").then((m) => m.default))
// Drawn memoised (fluid-13), here rather than in lib/lazy/lazyPart or the row's
// file, which every route's first screen takes (app/firstLoad.test.ts): a key
// redraws the parts its text changed, and a key that narrows the answer leaves
// the rows of the hits it still shows.
// Saved searches (asana-13): Save, Saved and opening ?view= by the filters, the blank page's list.
const savedTools = lazyPart(() => parts().then((m) => m.SavedSearchTools))
const savedList = lazyPart(() => parts().then((m) => m.SavedSearchList))
const sortMenu = lazyPart(() => parts().then((m) => m.SortMenu))
// Filter with AI (jira-13, linear-31): drawn only when the workspace's AI is on.
const aiFilter = lazyPart(() => parts().then((m) => m.AIFilter))
// The art keeps its place while it comes, so nothing under it moves.
const spot = lazyPart(() => parts().then((m) => m.SpotSearchV3), { placeholder: SpotPlace })
const SEARCH_API = { querySearch, querySearchKey, querySearchRequest }
const FiltersPart = memo(queryFilters.Part)
const SavedToolsPart = memo(savedTools.Part)
const SavedListPart = memo(savedList.Part)
const SortPart = memo(sortMenu.Part)
const AIFilterPart = memo(aiFilter.Part)
const SpotPart = spot.Part
const AnswerPart = memo(searchAnswer.Part)
const ConnectorsPart = memo(connectorResults.Part)
const HitRow = memo(SearchResultRow)

/**
 * The search page (design v3, hub.md S7–S13): a 52px header, the hub's 760px
 * column from the sheet's edge, a raised 44px field, the filters it holds as
 * chips, scope chips with their counts, the AI's answer, and the results as
 * two-line rows grouped by type. The text is read with the one grammar on the
 * server (docs C2-1): the counts are its honest counts (D-23), and what it
 * read differently from what was typed is said under the field.
 */
export default function SearchPage() {
    const searchParams = useSearchParams()
    // query is what the app links with; q is what people and browsers type; view, a saved search.
    const query = searchParams.get("query") || searchParams.get("q") || ""
    const viewId = searchParams.get("view") || ""
    // One conversation, when the search came from its header (QA F-15): said
    // as a chip, and kept as the address follows what is typed. Read as the
    // conversation's own key, so the address catching up with the words keeps
    // it (and the answer's part, fluid-13) as it is.
    const withinKey = withinParam(readSearchWithin(searchParams))
    const within = useMemo(() => readSearchWithin(new URLSearchParams(withinKey)), [withinKey])
    const withinName = useWithinName(within)
    const router = useRouter()

    const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)
    const selfUUID = selfProfile.data?.data?.user_uuid || ""
    // A call's line names the channel or chat it was said in, by the names this person already sees in their sidebar.
    const sidebar = useSelector((state: RootState) => state.users.userSidebar)
    const places = useMemo(() => {
        const names = new Map<string, string>()
        for (const t of paletteTargets(sidebar, selfUUID)) {
            if (t.kind === "channel") names.set(t.id, `#${t.label}`)
            else if (t.kind === "chat") names.set(t.id, t.label)
        }
        return names
    }, [sidebar, selfUUID])

    // The chip the page opens on (its address's in=): read once, as the
    // search only ever started on it.
    const [initialScope] = useState<SearchScope>(() => {
        const opening = searchParams.get("in")
        return isScope(opening) ? opening : "all"
    })
    // The field is the page's; the answer is its own part's (SearchPageAnswer).
    const { inputValue, setInputValue, handleResultClick, handlePreview, handleSearchSubmit } = useQuerySearchField({ initialQuery: query, within })

    const inputRef = useRef<HTMLInputElement>(null)
    const listRef = useRef<HTMLDivElement>(null)
    // The address follows what is typed, so a reload and a shared link show
    // the search on screen: a moment after the last key, or at once for a
    // press, so a result clicked meanwhile still opens (addressLater). The
    // query this page wrote itself is remembered, so the address catching up
    // never rewrites the box while somebody types.
    const written = useRef(query)
    const toAddress = useTabInAddress()

    useEffect(() => {
        if (query === written.current) return
        written.current = query
        setInputValue(query)
    }, [query, setInputValue])

    // A saved search opened (savedTools): its text as this reader reads it, which the server runs as the saved search.
    const [opened, setOpened] = useState<{ id: string; text: string } | null>(null)
    const onOpened = useCallback((id: string, text: string) => {
        setOpened({ id, text })
        written.current = text
        if (text) setInputValue(text)
    }, [setInputValue])
    const view = opened?.id === viewId ? opened : null

    // Merged into the address: the conversation searched stays; ?q= (as a
    // browser types it), the opening scope (in) and a saved search (view) go.
    useEffect(() => {
        const next = inputValue.trim()
        if (next === written.current.trim()) return
        return addressLater(() => {
            written.current = next
            toAddress({ query: next || null, q: null, in: null, view: null })
        }, 150)
    }, [inputValue, toAddress])

    // Everywhere again: the same words, without the conversation.
    const searchEverywhere = useStableCallback(() => {
        const words = inputValue.trim()
        written.current = words
        router.replace(words ? `/app/search?query=${encodeURIComponent(words)}` : "/app/search", { scroll: false })
        inputRef.current?.focus()
    })

    // "/" focuses the field from anywhere on the page that is not a field.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
            const t = e.target as HTMLElement | null
            if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
            e.preventDefault()
            inputRef.current?.focus()
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [])

    // The words without the filters: what the AI's answer, the connected
    // apps and Who knows search for, which read no modifiers.
    const words = useFreeWords(inputValue) ?? ""
    const openHit = useStableCallback(handleResultClick)
    const previewHit = useStableCallback(handlePreview)
    const goBack = useStableCallback(() => router.back())
    // Read when Save opens: a key redraws Save only when the text starts or stops being searchable.
    const textNow = useStableCallback(() => inputValue)
    const ai = useAIAvailable()

    const onSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        handleSearchSubmit()
    }

    // A filter chip writes its text, and the field keeps the caret.
    const writeFilters = useCallback((text: string) => {
        setInputValue(text)
        inputRef.current?.focus()
    }, [setInputValue])
    const toFirstHit = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown" && listRef.current) {
            e.preventDefault()
            moveListFocus(listRef.current, 1)
        }
    }, [])

    return (
        <div className="flex h-full flex-col overflow-hidden bg-background font-sans">
            <SearchTitleRow onBack={goBack} />

            {/* Radix wraps the content in a display:table box that grows to its widest
                row, so a long result title pushed the whole column past a phone's edge. */}
            <ScrollArea className="flex-1 [&_[data-radix-scroll-area-viewport]>div]:!block">
                <div data-search-column="" className="max-w-[760px] px-4 pb-16 pt-4 md:px-6 md:pt-6">
                    <form onSubmit={onSearchSubmit} role="search" className="relative w-full">
                        <LazySearchInput
                            ref={inputRef}
                            size="lg"
                            value={inputValue}
                            onValueChange={setInputValue}
                            onKeyDown={toFirstHit}
                            aria-label="Search"
                            name="query"
                            placeholder={within ? `Search in ${withinName}…` : "Search messages, docs, tasks and people…"}
                            hint={SLASH_HINT}
                        />
                    </form>

                    {/* The conversation searched, then the filter chips; the row keeps its height while they load, so nothing under it moves. */}
                    {/* One line on a phone: the chips scroll under Save and Saved, which stay at its end; a long chip truncates. */}
                    <div className="mt-3 flex min-h-[26px] items-center gap-1.5">
                        <div data-filter-chips="" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 max-sm:no-scrollbar max-sm:-m-1 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:p-1 max-sm:[&_.chip]:max-w-56 max-sm:[&_.chip]:shrink-0">
                            {within ? <SearchWithinChip name={withinName} onRemove={searchEverywhere} /> : null}
                            <FiltersPart text={inputValue} onChange={writeFilters} inConversation={!!within} />
                        </div>
                        {ai ? <AIFilterPart runs={inputValue.trim().length >= 2} textNow={textNow} onText={writeFilters} /> : null}
                        <SavedToolsPart runs={inputValue.trim().length >= 2} textNow={textNow} viewId={viewId} within={within} onOpened={onOpened} api={SEARCH_API} />
                    </div>
                    <SavedSearchesAsked />

                    <SearchPageAnswer
                        inputValue={inputValue}
                        words={words}
                        within={within}
                        view={view}
                        opening={!!viewId && !view}
                        initialScope={initialScope}
                        selfUUID={selfUUID}
                        places={places}
                        onOpen={openHit}
                        onPreview={previewHit}
                        inputRef={inputRef}
                        listRef={listRef}
                    />

                    <ConnectorsPart query={words} />
                </div>
            </ScrollArea>
        </div>
    )
}

/** The empty states' art's place while its chunk comes (components/ui/graphics/hubSpots: 96 px). */
function SpotPlace({ className }: { className?: string }) {
    return <span aria-hidden className={`block size-24 ${className ?? ""}`} />
}

/** The saved searches, asked for with their chunk (savedTools reads hooks/useTaskViews' same address); draws nothing. */
function SavedSearchesAsked() {
    useFetch("/task/views?scope=search")
    return null
}

const SLASH_HINT = <kbd className="kbd pointer-events-none me-0.5 hidden md:inline-flex">/</kbd>

/**
 * The header: 52px, a ghost back and the page's name. Not on a phone, whose
 * top bar already says "Search". Drawn once: a key or an answer leaves it.
 */
const SearchTitleRow = memo(function SearchTitleRowView({ onBack }: { onBack: () => void }) {
    return (
        <div data-search-title-row="" className="hidden h-[52px] shrink-0 items-center gap-2 border-b border-line px-4 sm:flex md:pl-5">
            <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Go back" className="-ml-1">
                <ArrowLeft className="size-4" />
            </Button>
            <h1 className="text-title-3 font-semibold text-foreground">Search</h1>
        </div>
    )
})

/**
 * Everything the search's answer says under the field (fluid-13): how the
 * text was read, the scope chips, the count and order, the AI's answer, Who
 * knows, and the results or the state in their place. The answer is searched
 * here (useQuerySearchAnswer), so one that lands renders this part, and the
 * field, its filter chips and the header stay as they are.
 */
const SearchPageAnswer = memo(function SearchPageAnswerPart({
    inputValue,
    words,
    within,
    view,
    opening,
    initialScope,
    selfUUID,
    places,
    onOpen,
    onPreview,
    inputRef,
    listRef,
}: {
    inputValue: string
    words: string
    within: SearchWithin | null
    view: { id: string; text: string } | null
    /** A saved search's text is on its way: the list waits. */
    opening: boolean
    initialScope: SearchScope
    selfUUID: string
    places: Map<string, string>
    onOpen: (result: SearchResult) => void
    onPreview: (result: SearchResult) => void
    inputRef: React.RefObject<HTMLInputElement | null>
    listRef: React.RefObject<HTMLDivElement | null>
}) {
    const router = useRouter()
    const aiAvailable = useAIAvailable()
    const {
        sentValue,
        results,
        resultsFor,
        scope,
        setScope,
        sort,
        setSort,
        counts,
        total,
        notes,
        isLoading,
        isRefreshing,
        answerDue,
        isError,
        isRetrying,
        retry,
        hasMore,
        loadMore,
        isLoadingMore,
    } = useQuerySearchAnswer(inputValue, { initialScope, within, view })

    const shown = sentValue
    const shownWords = useFreeWords(shown)
    // The count names the words alone: a date or a person spelled out in it
    // wrapped the line at 390; the chips say those.
    const countWords = useFreeWords(resultsFor)
    // A filtered search's words wait for the grammar, and its count and list
    // wait with them: Who knows' place is settled before the first result
    // draws, so no result moves for it, and the count never says done over
    // rows still loading.
    const listLoading = isLoading || shownWords === undefined || opening

    // The server sorts, and counts every chip, pages not fetched yet included.
    const chips = useMemo(() => visibleScopes(results, counts), [results, counts])
    const groups = useMemo(() => groupResults(results, scope, counts), [results, scope, counts])
    const question = aiAvailable && looksLikeQuestion(words)

    return (
        <>
            {notes.length > 0 ? (
                <ul data-search-notes="" aria-live="polite" className="mt-2 space-y-0.5 text-meta text-ink-3">
                    {notes.map((n) => (
                        <li key={n}>{n}</li>
                    ))}
                </ul>
            ) : null}

            {shown && (results.length > 0 || isLoading) ? (
                <div className="mt-3">
                    <ScopeChips scopes={chips} counts={counts} value={scope} onChange={setScope} />
                </div>
            ) : null}

            {/* Always there, so the list does not drop when the count arrives. */}
            <div className="mt-3 flex h-6 items-center gap-1 text-ui-sm text-ink-3 tabular-nums" aria-live="polite">
                {!listLoading && results.length > 0 ? (
                    <>
                        <span data-search-count="" className="min-w-0 truncate">
                            {total === 1 ? "1 result" : `${total.toLocaleString("en-GB")} results`}
                            {countWords ? ` for “${countWords}”` : null}
                        </span>
                        <span aria-hidden>·</span>
                        <SortPart sort={sort} onSort={setSort} />
                    </>
                ) : null}
            </div>

            {/* Over a failed search, no answer: the one thing to say is that the search failed. */}
            {!isError && (
                <div className="mt-2">
                    <AnswerPart query={words} selfUUID={selfUUID} resultCount={results.length || undefined} />
                </div>
            )}

            {/* Who knows about the words (DG9, both editions): not inside one conversation. Kept mounted, words or none, so it asks once per settled text. */}
            {/* The words typed, not the text the search sent (fluid-13): its settle is timed from the keys' pause. While typing, the search sends a text at once, one as it grows and one when the keys rest, more than its settle apart, and Who knows asked for each. */}
            {/* Its frame comes in when the keys rest, as LIVE's did, or with the first rows drawn under it (MAIN's final ruling, 5 Dec). */}
            <WhoKnowsSlot words={!isError && !within ? words : ""} typed={inputValue} rowsBelow={!listLoading && results.length > 0} />

            {listLoading ? (
                <div role="status" aria-label="Searching across all records" className="mt-3">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                        <HubRowSkeleton key={i} density="two-line" />
                    ))}
                </div>
            ) : isError ? (
                // In place of the results, never under an earlier query's (QA DSA-04).
                <div data-search-error="">
                    <ErrorState subject={`results for “${shown}”`} onRetry={retry} retrying={isRetrying} />
                </div>
            ) : results.length > 0 ? (
                <div
                    ref={listRef}
                    data-search-results=""
                    aria-busy={isRefreshing || undefined}
                    className={cn("mt-3 transition-opacity duration-150", isRefreshing && "opacity-60")}
                    onKeyDown={(e) => {
                        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
                        e.preventDefault()
                        if (!moveListFocus(e.currentTarget, e.key === "ArrowDown" ? 1 : -1) && e.key === "ArrowUp") inputRef.current?.focus()
                    }}
                >
                    {groups.map((g) => (
                        <section key={g.scope} data-search-group={g.scope} aria-labelledby={`search-group-${g.scope}`} className="mb-4">
                            <h2
                                id={`search-group-${g.scope}`}
                                className="hub-sticky-head sticky top-0 z-[3] flex h-8 items-center gap-2 pl-7 text-meta font-medium text-ink-3"
                            >
                                {g.label}
                                <span className="font-book tabular-nums">{g.total.toLocaleString("en-GB")}</span>
                            </h2>
                            <SearchHitRows rows={g.rows} selfUUID={selfUUID} places={places} onOpen={onOpen} onPreview={onPreview} />
                            {g.more ? (
                                // A way to the kind's own list, so it reads as a link, apart from
                                // Show more under it.
                                <Button
                                    type="button"
                                    variant="link"
                                    size="sm"
                                    data-search-show-all={g.scope}
                                    onClick={() => setScope(g.scope)}
                                    className="ml-7 mt-1 h-auto gap-0.5 p-0 text-meta font-medium"
                                >
                                    {g.more}
                                    <ChevronRight className="size-3.5" />
                                </Button>
                            ) : null}
                        </section>
                    ))}
                    {hasMore ? (
                        <div className="mb-4 pl-7">
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                data-search-show-more=""
                                onClick={() => void loadMore?.()}
                                disabled={isLoadingMore}
                                busy={isLoadingMore}
                            >
                                {isLoadingMore ? "Loading more…" : "Show more"}
                            </Button>
                        </div>
                    ) : null}
                    <p className="hidden pl-7 text-meta text-ink-3 md:flex md:items-center md:gap-1">
                        <kbd className="kbd">↑</kbd>
                        <kbd className="kbd">↓</kbd> to move through them
                    </p>
                </div>
            ) : !shown ? (
                <div data-search-empty="blank" className="mt-12 flex flex-col items-start">
                    <SpotPart className="mb-4" />
                    <h2 className="text-heading font-semibold text-foreground">Search your workspace</h2>
                    <p className="mt-1 max-w-sm text-ui text-ink-2 text-pretty">
                        Find chats, posts, docs and people across everything you have access to.
                    </p>
                    <SavedListPart selfUUID={selfUUID} />
                </div>
            ) : (
                <div data-search-empty="none" className="mt-12 flex flex-col items-start">
                    <SpotPart className="mb-4" />
                    <h2 className="text-heading font-semibold text-foreground">{answerDue ? answerDueLine(inputValue.trim()) : `Nothing matches “${shown}”`}</h2>
                    {answerDue ? null : <p className="mt-1 max-w-sm text-ui text-ink-2 text-pretty">Check the spelling, or try fewer words.</p>}
                    {question ? (
                        <Button variant="secondary" size="sm" className="mt-4" onClick={() => router.push(askAIHref(shown))}>
                            <Sparkles className="size-3.5 text-agent" />
                            Ask OneCamp AI
                        </Button>
                    ) : null}
                </div>
            )}
        </>
    )
})

/**
 * One group's hit rows, drawn deferred (fluid-13): a key's commit draws none,
 * and an answer's rows draw in a render of this alone. Keyed by the hit, not
 * its place: a refined query reorders the list.
 */
const SearchHitRows = memo(function SearchHitRows({
    rows,
    selfUUID,
    places,
    onOpen,
    onPreview,
}: {
    rows: SearchResult[]
    selfUUID: string
    places: Map<string, string>
    onOpen: (result: SearchResult) => void
    onPreview: (result: SearchResult) => void
}) {
    const shown = useDeferredValue(rows)
    return useMemo(() => {
        const keys = searchResultKeys(shown)
        return (
            <ul>
                {shown.map((result, i) => {
                    const href = resultPath(result, selfUUID) ?? undefined
                    const place = result.type === "transcript" ? places.get(result.transcript?.transcript_conv_id ?? "") : undefined
                    return <HitRow key={keys[i]} result={result} onOpen={onOpen} onPreview={onPreview} href={href} place={place} />
                })}
            </ul>
        )
    }, [shown, selfUUID, places, onOpen, onPreview])
})
