import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface RecentItem {
  id: string
  type: "task" | "channel" | "doc" | "project" | "team" | "chat" | "user"
  title: string
  path: string
  timestamp: number
  /**
   * A task's status (its category, task_status), as the reader's own store
   * held it when they were last there, and as they change it after. Without
   * it every recent task drew the to-do ring, done and cancelled ones too
   * (UX review 7 Dec, A17). None known: the mark says nothing of a status.
   */
  status?: string
}

/** The status changes this tab makes (taskInfo's panel, the project and my-task lists): a recent task follows them. */
const STATUS_CHANGES: Record<string, (p: Record<string, string>) => { id?: string; status?: string }> = {
  "TaskInfo/updateTaskStatusInTaskList": (p) => ({ id: p.taskId, status: p.value }),
  "taskFilter/updateProjectTaskListTaskStatus": (p) => ({ id: p.taskUUID, status: p.status }),
  "taskFilter/updateMyTaskListTaskStatus": (p) => ({ id: p.taskUUID, status: p.status }),
}

interface RecentItemsState {
  items: RecentItem[]
}

const MAX_RECENT = 10

const initialState: RecentItemsState = {
  items: []
}

export const recentItemsSlice = createSlice({
  name: "recentItems",
  initialState,
  reducers: {
    addRecentItem: (state, action: PayloadAction<Omit<RecentItem, "timestamp">>) => {
      const item = action.payload
      // A visit that doesn't know the status (the palette's) keeps the one known.
      const status = item.status ?? state.items.find((r) => r.id === item.id && r.type === item.type)?.status
      // Remove existing entry with same id+type
      state.items = state.items.filter(
        (r) => !(r.id === item.id && r.type === item.type)
      )
      // Add new entry at front
      state.items.unshift({ ...item, ...(status ? { status } : {}), timestamp: Date.now() })
      // Trim to max
      if (state.items.length > MAX_RECENT) {
        state.items = state.items.slice(0, MAX_RECENT)
      }
    }
  },
  extraReducers: (builder) => {
    builder.addMatcher(
      (action): action is PayloadAction<Record<string, string>> => action.type in STATUS_CHANGES,
      (state, action) => {
        const { id, status } = STATUS_CHANGES[action.type](action.payload ?? {})
        if (!id || !status) return
        for (const item of state.items) if (item.type === "task" && item.id === id) item.status = status
      },
    )
  },
})

export const { addRecentItem } = recentItemsSlice.actions
