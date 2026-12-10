"use client"

import { usePost } from "@/hooks/usePost"
import { useStableCallback } from "@/hooks/useStableCallback"
import { useTaskUpdate } from "@/hooks/useTaskUpdate"
import { optimistic } from "@/lib/optimistic"
import { PostEndpointUrl } from "@/services/endPoints"
import type { CreateTaskInterface } from "@/types/task"

/**
 * A list's status tick (a project's task list, My tasks): the row shows the
 * new status at once, the write is sent, and a refusal puts the row back.
 * Writes to one task go in turn (lib/optimistic inTurn), so a tick and then
 * an untick reach the server in that order, and a second tick while the
 * first is saving is sent after it. Each list guarded its writes with the
 * one `post.isSubmitting`, so the second tick was dropped after its done
 * animation had played: the row looked done and quietly wasn't (UX review
 * 7 Dec, A6). `show` puts a status on the list's own row.
 */
export function useStatusTick(show: (taskUUID: string, status: string) => void) {
  const post = usePost()
  const { optimisticUpdateTask, revalidateTaskKeys } = useTaskUpdate()
  return useStableCallback((taskUUID: string, before: string, status: string, projectUUID: string) => {
    if (!status || !taskUUID || !projectUUID) return
    void optimistic({
      key: `task:${taskUUID}:status`,
      inTurn: true,
      apply: () => show(taskUUID, status),
      revert: () => show(taskUUID, before),
      commit: () =>
        post.makeRequest<CreateTaskInterface>({
          apiEndpoint: PostEndpointUrl.UpdateTaskStatus,
          payload: { task_status: status, task_uuid: taskUUID, task_project_uuid: projectUUID },
        }),
    }).then((r) => {
      if (!r.ok) return
      optimisticUpdateTask({ task_uuid: taskUUID, task_status: status }, projectUUID)
      revalidateTaskKeys(projectUUID)
    })
  })
}
