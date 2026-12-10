"use client"

// A thread's task (docs C5-2; a table row's, gsheets-collab-02): the chip to
// the task it became, or, for someone who may resolve it, "Make a task" (the
// card's own button) and the task dialog, the task linking back to the thread
// (threadLink; none where it can't, a row's thread with no table known).
// Apart from ThreadCard so a first load carries none of it, threadLink too.

import * as React from "react"
import dynamic from "next/dynamic"
import Link from "next/link"

import { ListTodo } from "@/lib/icons"
import { taskDraftFromMessage } from "@/lib/task/messageToTask"
import { userDisplayName } from "@/lib/utils/userDisplayName"
import type { ThreadView } from "@/components/threads/types"
import { threadLink } from "@/components/threads/threadLink"

const CreateTaskDialog = dynamic(() => import("@/components/dialog/createTaskDialog"), { ssr: false })

export function ThreadTaskAction({ thread, tableId, onLinked, children }: { thread: ThreadView; tableId?: string; onLinked(): void; children: (start: () => void) => React.ReactNode }) {
  const [making, setMaking] = React.useState(false)
  if (thread.task_uuid) {
    return (
      <Link
        href={`/app/task/${encodeURIComponent(thread.task_uuid)}`}
        className="mt-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-meta text-ink-2 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
        data-thread-task=""
      >
        <ListTodo aria-hidden="true" className="size-3.5" />
        Task
      </Link>
    )
  }
  // Drawn in a browser alone (ThreadCard loads it with ssr off), so the link has its origin.
  const link = threadLink(window.location.origin, thread, { tableId })
  if (!link) return null
  const first = thread.comments[0]
  const source = {
    threadID: thread.id,
    link,
    authorName: userDisplayName(first?.comment_by) || undefined,
  }
  return (
    <>
      {children(() => setMaking(true))}
      {making ? (
        <CreateTaskDialog
          dialogOpenState={making}
          setOpenState={setMaking}
          fromMessage={{ draft: taskDraftFromMessage(first?.comment_text, source), source }}
          onLinked={onLinked}
        />
      ) : null}
    </>
  )
}
