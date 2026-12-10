"use client";

// The boards list past its first page (UX review A28b): loaded the first time
// Show more is pressed, so the list's first screen keeps its one read of the
// first page (app/app/board/page.tsx). The later pages are read through the
// paged list the doc lists use; the page hands in how its boards and its Show
// more are drawn, so this chunk carries none of the page's own code.

import * as React from "react";
import { PagedListFooter, usePagedList, type ListPage } from "@/components/doc/usePagedList";
import type { BoardListItem, BoardListResponse } from "@/types/board";

/** A later page of boards from its answer (page 1 when there is no cursor yet), with the next page's number while the whole count says there are more. Pure. */
export function boardPage(pageSize: number) {
  return (d: BoardListResponse, cursor?: string): ListPage<BoardListItem> => {
    const index = Number(cursor ?? 1);
    const items = d?.data?.boards ?? [];
    const count = d?.data?.count || items.length;
    return { items, count, next: items.length > 0 && (index + 1) * pageSize < count ? String(index + 1) : undefined };
  };
}
const boardId = (b: BoardListItem) => b.board_uuid;

export interface BoardsMoreProps {
  /** A page of the list by its number (the first page, 0, is the page's own read). */
  pageUrl: (index: number) => string;
  pageSize: number;
  /** The boards the first page shows: a later page that repeats one (a board moved while paging) leaves it out. */
  first: BoardListItem[];
  /** The page's cards for the later pages, numbered on from the first page's. */
  cards: (boards: BoardListItem[], from: number) => React.ReactNode;
  /** The page's Show more: pressed for the next page, busy while one is on its way. */
  ShowMore: React.ComponentType<{ onClick?: () => void; busy?: boolean }>;
}

export default function BoardsMore({ pageUrl, pageSize, first, cards, ShowMore }: BoardsMoreProps) {
  const keyOf = React.useCallback((cursor?: string) => pageUrl(Number(cursor ?? 1)), [pageUrl]);
  const read = React.useMemo(() => boardPage(pageSize), [pageSize]);
  const list = usePagedList(keyOf, read, boardId);
  const shown = React.useMemo(() => new Set(first.map(boardId)), [first]);
  const later = React.useMemo(() => list.items.filter((b) => !shown.has(b.board_uuid)), [list.items, shown]);
  // Page 1 is this list's first page: its failure, like a later one's, is said at the foot with Try again.
  const failed = list.isError || list.moreFailed;
  return (
    <>
      {list.loaders}
      {later.length > 0 ? cards(later, first.length) : null}
      {failed ? (
        <PagedListFooter what="boards" failed loading={false} onRetry={list.isError ? list.retry : list.retryMore} />
      ) : list.hasMore || list.isLoading ? (
        <ShowMore onClick={list.loadMore} busy={list.isLoading} />
      ) : null}
    </>
  );
}
