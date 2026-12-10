"use client"

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import { defaultRangeExtractor, Range, useVirtualizer } from '@tanstack/react-virtual'
import deepEqual from 'fast-deep-equal'

import { useAddFrequentlyUsedReaction, useFrequentlyUsedReactions } from '@/hooks/reactions/useFrequentlyUsedReactions'
import { useReactionsData } from '@/hooks/reactions/useReactionsData'
import { useSearchReactions } from '@/hooks/reactions/useSearchReactions'
import {
  ALL_REACTION_CATEGORIES,
  getReactionCategoryLabel,
  StandardReaction,
  SyncCustomReaction
} from "@/types/reaction";
import {formatReactionData} from "@/lib/utils/reaction/formatReaction";
import {notEmpty} from "@/lib/utils/validation/notEmpty";
import {cn} from "@/lib/utils/helpers/cn";
import {isStandardReaction} from "@/lib/utils/reaction/checker";
import type { Get } from "@/lib/emoji/customEmoji"
import {Input} from "@/components/ui/input";
import Link from "next/link";
import {Plus} from "@/lib/icons";


const COLUMNS = 9
const HEADER_HEIGHT = 36
const REACTION_SIZE = 34
const START_POSITION = { row: 0, column: 0 }
const SEARCH_POSITION = { row: 1, column: 0 } // select the first reaction in the search results

type RowType =
  | {
      type: 'header'
      size: number
      id: string
    }
  | {
      type: 'reactions'
      size: number
      reactions: (StandardReaction | SyncCustomReaction)[]
    }
  // The Custom group's foot, for a reader who may add one (chat B25b): one
  // cell the arrows reach like any other, Enter following its link.
  | {
      type: 'add'
      size: number
    }

function isReactionRow(
  row: RowType
): row is { type: 'reactions'; size: number; reactions: (StandardReaction | SyncCustomReaction)[] } {
  return row.type === 'reactions'
}

function isLeftMove(e: React.KeyboardEvent) {
  return e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey) || (e.ctrlKey && e.key === 'h')
}
function isRightMove(e: React.KeyboardEvent) {
  return e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey) || (e.ctrlKey && e.key === 'l')
}
function isUpMove(e: React.KeyboardEvent) {
  return e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'k')
}
function isDownMove(e: React.KeyboardEvent) {
  return e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'j')
}

interface DesktopReactionPickerProps {
  showCustomReactions?: boolean
  /** Reads the workspace's own emoji for the Custom group (the API's get, from the code that loaded this). */
  customFrom?: Get
  onReactionSelect: (reaction: StandardReaction | SyncCustomReaction) => void
}

export function DesktopReactionPicker({ showCustomReactions, customFrom, onReactionSelect }: DesktopReactionPickerProps) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const activeStickyRowIndexRef = useRef<number>(0)
  const reactionsData = useReactionsData(showCustomReactions ? customFrom : undefined)
  const mayAddCustom = !!showCustomReactions && !!reactionsData?.mayAddCustom
  const { addReactionIdToFrequents } = useAddFrequentlyUsedReaction()
  const { frequentlyUsedReactions } = useFrequentlyUsedReactions({ hideCustomReactions: !showCustomReactions })
  const activePositionRef = useRef(START_POSITION)
  const { reactionSearchResults } = useSearchReactions(query, {
    maxResults: 90,
    hideCustomReactions: !showCustomReactions
  })

  const handleReactionSelect = (reaction: Parameters<DesktopReactionPickerProps['onReactionSelect']>[number]) => {
    addReactionIdToFrequents(reaction)
    onReactionSelect(reaction)
  }

  const { rows, stickyRowIndexes } = useMemo(() => {
    const categories = ALL_REACTION_CATEGORIES.map((categoryId) => {
      // If we are searching, only show the `search` category
      if (query) return categoryId === 'frequent' ? { id: 'search', reactions: reactionSearchResults } : undefined
      if (categoryId === 'frequent') return { id: 'frequent', reactions: frequentlyUsedReactions }
      if (categoryId === 'custom' && !showCustomReactions) return undefined

      const reactions = reactionsData?.categories
        .find((category) => category.id === categoryId)
        ?.reactionIds?.map<StandardReaction | SyncCustomReaction | undefined>((reactionId) => {
          const reactionData = reactionsData?.reactions[reactionId]

          if (!reactionData) return undefined
          return formatReactionData(reactionData)
        })
        .filter(notEmpty)

      if (!reactions) return

      return { id: categoryId, reactions }
    })
      .filter(notEmpty)
      // A search that finds nothing has no heading either: it says so instead (SD-BUG-4).
      // The Custom group stays for a reader who may add one, for its way to.
      .filter(({ id, reactions }) => reactions.length > 0 || (id === 'custom' && mayAddCustom))

    const rows = categories.reduce<RowType[]>((acc, { id, reactions }) => {
      acc.push({ type: 'header', id, size: HEADER_HEIGHT })
      for (let i = 0; i < reactions.length; i += COLUMNS) {
        acc.push({ type: 'reactions', reactions: reactions.slice(i, i + COLUMNS), size: REACTION_SIZE })
      }
      if (id === 'custom' && mayAddCustom) acc.push({ type: 'add', size: REACTION_SIZE })

      return acc
    }, [])

    const stickyRowIndexes = rows.reduce<number[]>((acc, row, i) => {
      if (row.type === 'header') acc.push(i)
      return acc
    }, [])

    return { categories, rows, stickyRowIndexes }
  }, [
    query,
    showCustomReactions,
    reactionSearchResults,
    frequentlyUsedReactions,
    reactionsData?.categories,
    reactionsData?.reactions,
    mayAddCustom
  ])

  useEffect(() => {
    if(scrollAreaRef.current) {
      const scrollDiv = scrollAreaRef.current;
      const handleWheel = (e: WheelEvent) => {
        e.preventDefault();
        scrollDiv.scrollTop += e.deltaY; // Adjust scroll position
      };
      scrollDiv.addEventListener('wheel', handleWheel);
      return () => scrollDiv.removeEventListener('wheel', handleWheel);
    }

  }, []);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollAreaRef.current,
    estimateSize: (i) => rows[i].size,
    scrollPaddingStart: 6,
    scrollPaddingEnd: 6,
    paddingEnd: 10,
    overscan: 8,
    // @see https://tanstack.com/virtual/latest/docs/framework/react/examples/sticky
    rangeExtractor: useCallback(
      (range: Range) => {
        const activeStickyRowIndex = [...stickyRowIndexes].reverse().find((index) => range.startIndex >= index)

        if (!activeStickyRowIndex) return defaultRangeExtractor(range)

        activeStickyRowIndexRef.current = activeStickyRowIndex
        const next = new Set([activeStickyRowIndexRef.current, ...defaultRangeExtractor(range)])

        return Array.from(next).sort((a, b) => a - b)
      },
      [stickyRowIndexes]
    )
  })

  /**
   * Instead of using `useState` and trashing ui state by triggering re-renders,
   * we can simply use a ref that holds the state and the mutate the DOM directly.
   */
  const setActivePosition = ({ row, column }: { row: number; column: number }) => {
    const element = scrollAreaRef.current

    if (!element) return

    element.style.removeProperty(
      `--active-position-${activePositionRef.current.row}-${activePositionRef.current.column}`
    )
    element.style.setProperty(`--active-position-${row}-${column}`, 'var(--press)')
    activePositionRef.current = { row, column }
    virtualizer.scrollToIndex(row)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()

      const row = rows[activePositionRef.current.row]

      // Nothing to pick: a search that found nothing has no rows.
      if (!row || row.type === 'header') return
      if (row.type === 'add') {
        scrollAreaRef.current?.querySelector<HTMLElement>('[data-add-emoji]')?.click()
        return
      }

      handleReactionSelect(row.reactions[activePositionRef.current.column])
      return
    }

    const currentPosition = activePositionRef.current
    const inputSelectionStart = inputRef.current?.selectionStart ?? 0

    /**
     * noop if no moves were recognized
     */
    if (!isUpMove(e) && !isDownMove(e) && !isLeftMove(e) && !isRightMove(e)) return
    /**
     * If we are at start position, allow left/right moves that are
     * contained within the input selection.
     */
    if (deepEqual(currentPosition, START_POSITION) && isLeftMove(e)) return
    if (deepEqual(currentPosition, START_POSITION) && isRightMove(e) && inputSelectionStart !== query.length) return

    e.preventDefault()

    function handleArrowUp({ column }: { column: number }) {
      if (currentPosition.row === 0) return

      if (currentPosition.row === 1) {
        setActivePosition(START_POSITION)
        return
      }

      const nextRowIndex =
        rows[currentPosition.row - 1]?.type === 'header' ? currentPosition.row - 2 : currentPosition.row - 1
      const nextRow = rows[nextRowIndex]

      if (!nextRow) return

      const maxColumns = isReactionRow(nextRow) ? nextRow.reactions.length - 1 : 0

      setActivePosition({ row: nextRowIndex, column: Math.min(column, maxColumns) })
    }

    function handleArrowDown({ column }: { column: number }) {
      if (currentPosition.row === rows.length - 1) return

      const nextRowIndex =
        rows[currentPosition.row + 1]?.type === 'header' ? currentPosition.row + 2 : currentPosition.row + 1
      const nextRow = rows[nextRowIndex]

      if (!nextRow) return

      const maxColumns = isReactionRow(nextRow) ? nextRow.reactions.length - 1 : 0

      setActivePosition({ row: nextRowIndex, column: Math.min(column, maxColumns) })
    }

    if (isUpMove(e)) {
      handleArrowUp({ column: currentPosition.column })
    } else if (isDownMove(e)) {
      handleArrowDown({ column: currentPosition.column })
    } else if (isLeftMove(e)) {
      if (currentPosition.column === 0) {
        handleArrowUp({ column: COLUMNS - 1 })
      } else {
        setActivePosition({ row: currentPosition.row, column: currentPosition.column - 1 })
      }
    } else if (isRightMove(e)) {
      const currentRow = rows[currentPosition.row]

      if (deepEqual(currentPosition, START_POSITION)) {
        handleArrowDown({ column: 0 })
      } else if (currentPosition.column === COLUMNS - 1) {
        handleArrowDown({ column: 0 })
      } else if (isReactionRow(currentRow) && currentRow.reactions.length <= currentPosition.column + 1) {
        handleArrowDown({ column: 0 })
      } else {
        setActivePosition({ row: currentPosition.row, column: currentPosition.column + 1 })
      }
    }
  }




  return (
    <div className='relative isolate flex h-full flex-col overflow-hidden focus:outline-0'>
      <div className=' px-2 pt-2'>
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            const value = e.target.value
            setQuery(value)
            if (value.trim()) setActivePosition(SEARCH_POSITION)
            else setActivePosition(START_POSITION)
          }}
          placeholder='Search emoji'
          aria-label='Search emoji'
          className='h-8 w-full'
          onKeyDown={handleKeyDown}
        />
      </div>

      <div ref={scrollAreaRef} className='flex-1 overflow-y-auto px-2 focus:outline-0' >
        {query.trim() && rows.length === 0 && (
          <p role='status' className='px-1.5 pt-6 text-center text-ui text-ink-2'>No emoji called “{query.trim()}”</p>
        )}
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: `${COLUMNS * REACTION_SIZE}px`,
            position: 'relative'
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            const rowData = rows[virtualRow.index]

            if (rowData.type === 'header') {
              return (
                <h2
                  key={virtualRow.index}
                  className='w-full whitespace-nowrap px-1.5 pb-1 pt-4 text-meta font-medium text-ink-3'
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                    height: `${virtualRow.size}px`
                  }}
                >
                  {getReactionCategoryLabel(rowData.id)}
                </h2>
              )
            }

            if (rowData.type === 'reactions') {
              return (
                <div
                  key={virtualRow.index}
                  className='grid w-full grid-flow-col grid-rows-1 place-content-start items-center'
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`
                  }}
                >
                  {rowData.reactions.map((reaction: StandardReaction | SyncCustomReaction, columnIndex) => (
                    <button
                      title={reaction.name}
                      data-row={virtualRow.index}
                      data-column={columnIndex}
                      tabIndex={-1}
                      key={reaction.id}
                      className={cn(
                        'group/cell flex aspect-square shrink-0 items-center justify-center rounded-md font-[emoji] text-[1.375rem] leading-none hover:!bg-press'
                      )}
                      style={{
                        width: REACTION_SIZE,
                        height: REACTION_SIZE,
                        backgroundColor: `var(--active-position-${virtualRow.index}-${columnIndex})`
                      }}
                      onClick={() => handleReactionSelect(reaction)}
                    >
                      {isStandardReaction(reaction) ? (
                        <span className='mt-1 inline-block transition-transform duration-[140ms] ease-out group-hover/cell:scale-110'>{reaction.native}</span>
                      ) : (
                        (() => {
                          const custom = reaction as SyncCustomReaction
                          // A workspace's own emoji (chat B25b): its picture comes from this workspace's
                          // server behind the member's session, which the image optimiser doesn't have.
                          return (
                            // eslint-disable-next-line @next/next/no-img-element -- served by this workspace's server, behind its session
                            <img className='h-5 w-5 object-contain' src={custom.file_url} alt={custom.name} width={20} height={20} loading='lazy' />
                          )
                        })()
                      )}
                    </button>
                  ))}
                </div>
              )
            }

            if (rowData.type === 'add') {
              return (
                <Link
                  key={virtualRow.index}
                  href='/app/settings/emoji'
                  data-add-emoji=''
                  data-row={virtualRow.index}
                  data-column={0}
                  tabIndex={-1}
                  className='flex items-center gap-2 rounded-md px-1.5 text-ui text-ink-2 hover:bg-press hover:text-ink'
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                    backgroundColor: `var(--active-position-${virtualRow.index}-0)`
                  }}
                >
                  <Plus className='size-4 text-ink-3' aria-hidden='true' />
                  Add emoji
                </Link>
              )
            }

            return null
          })}
        </div>
      </div>
    </div>
  )
}
