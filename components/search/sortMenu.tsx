"use client"

/**
 * The search page's order (best match, newest, oldest), beside its count: a
 * chunk of its own, as it shows only once there are results, so the page's
 * first load carries neither it nor its menu (app/firstLoad.test.ts).
 */
import { ChevronDown } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { QuerySort } from "@/lib/search/queryApi"

const SORT_LABELS: Record<QuerySort, string> = { best: "best match", newest: "newest", oldest: "oldest" }

/** The order the results are in: a key or an answer leaves it as it is. */
export function SortMenu({ sort, onSort }: { sort: QuerySort; onSort: (sort: QuerySort) => void }) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="xs" className="-ml-1 shrink-0 gap-0.5 text-ink-3">
                    sorted by {SORT_LABELS[sort]}
                    <ChevronDown className="size-3" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
                <DropdownMenuRadioGroup value={sort} onValueChange={(v) => onSort(v as QuerySort)}>
                    <DropdownMenuRadioItem value="best">Best match</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="newest">Newest</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value="oldest">Oldest</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
