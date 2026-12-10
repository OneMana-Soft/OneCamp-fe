import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { Reducer, UnknownAction } from "@reduxjs/toolkit"

// The confirmation card's store actions are literals typed against the slices'
// creators, not built by calling them (a run-time import of the slices put the
// AI page and its lazy panel into the key of half the /app layout's slice
// chunk: app/layoutSliceKeys.test.ts). The types hold the literals to the
// creators at compile time; this holds them at run time, through the card
// itself: for each action the server can confirm, the card's dispatches equal
// what the real creators build from the same answer (type AND payload), each
// creator has no prepare step (its payload is the argument itself, nothing
// added), and the real store reaches the state the creators would reach.
const h = vi.hoisted(() => ({ execute: vi.fn(), dispatch: (a: unknown) => a, profile: undefined as unknown }))
vi.mock("@/services/aiService", () => ({ useExecuteAction: () => ({ executeAction: h.execute }) }))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: { data: h.profile } }) }))
vi.mock("react-redux", async (original) => ({ ...(await original<typeof import("react-redux")>()), useDispatch: () => (a: unknown) => h.dispatch(a) }))

import ActionConfirmation, { actionHeadline } from "@/components/ai/ActionConfirmation"
import type { ProposedAction } from "@/services/aiService"
import store, { RESET_STORE_ACTION } from "@/store/store"
import channelSlice, { createPostLocally, updateChannelScrollToBottom } from "@/store/slice/channelSlice"
import chatSlice, { createChat } from "@/store/slice/chatSlice"
import groupChatSlice, { createGroupChat } from "@/store/slice/groupChatSlice"
import {
  createListForTaskInfo,
  taskInfoSlice,
  updateTaskAssigneeInTaskList,
  updateTaskDueDateInTaskList,
  updateTaskStatusInTaskList,
} from "@/store/slice/taskInfoSlice"
import type { TaskInfoInterface } from "@/types/task"
import type { UserProfileDataInterface } from "@/types/user"
import { pinTestClock } from "@/lib/testing/testClock"
import { dynamicImportRe, importRe, resolve, sourceOf } from "../../scripts/fluidity/reach.mjs"

// The answers carry fixed times; the card and the reducers read no clock, but the clock is pinned all the same.
pinTestClock()

const ME: UserProfileDataInterface = { user_uuid: "u-self", user_name: "Asha Rao", user_profile_object_key: "" }
const TASK = { task_uuid: "t-1", task_name: "Draft the launch post", task_status: "todo", task_due_date: "" } as unknown as TaskInfoInterface

/** The slices the card writes, by the state key their action types start with. */
const REDUCERS: Record<string, Reducer> = {
  [channelSlice.name]: channelSlice.reducer,
  [chatSlice.name]: chatSlice.reducer,
  [groupChatSlice.name]: groupChatSlice.reducer,
  [taskInfoSlice.name]: taskInfoSlice.reducer,
}

type State = ReturnType<typeof store.getState>

type Row = {
  name: string
  action: ProposedAction
  data?: Record<string, string>
  /** What the real creators build from the same answer, in order. */
  expected: () => UnknownAction[]
  /** What the screen shows once the store caught up. */
  shows: (state: State) => unknown
}

const ROWS: Row[] = [
  {
    name: "a channel message: createPostLocally, then updateChannelScrollToBottom",
    action: { tool_name: "send_message", params: { channel_name: "launch" }, description: "Post in #launch" },
    data: { tool: "send_message", channel_uuid: "c-1", post_uuid: "p-1", post_text: "Shipping Friday", post_created_at: "2026-12-02T10:00:00Z" },
    expected: () => [
      createPostLocally({ channelId: "c-1", postUUID: "p-1", postText: "Shipping Friday", postCreatedAt: "2026-12-02T10:00:00Z", postBy: ME, attachments: [] }),
      updateChannelScrollToBottom({ channelId: "c-1", scrollToBottom: true }),
    ],
    shows: (s) => [s.channel.channelPosts["c-1"]?.map((p) => p.post_text), s.channel.channelScrollToBottom["c-1"]?.shouldScrollToBottom],
  },
  {
    name: "a direct message: createChat",
    action: { tool_name: "send_dm", params: { recipient: "Ben" }, description: "Message Ben" },
    data: { tool: "send_dm", recipient_uuid: "u-ben", recipient_name: "Ben Okafor", chat_uuid: "m-1", chat_text: "Can you review?", chat_created_at: "2026-12-02T10:01:00Z" },
    expected: () => [
      createChat({
        dmId: "u-ben",
        chatId: "m-1",
        chatText: "Can you review?",
        chatCreatedAt: "2026-12-02T10:01:00Z",
        chatBy: ME,
        chatTo: { user_uuid: "u-ben", user_name: "Ben Okafor", user_profile_object_key: "" },
        attachments: [],
      }),
    ],
    shows: (s) => s.chat.chatMessages["u-ben"]?.map((c) => c.chat_uuid),
  },
  {
    name: "a group message: createGroupChat",
    action: { tool_name: "send_group_chat", params: { group: "Design" }, description: "Message Design" },
    data: { tool: "send_group_chat", grp_id: "g-1", chat_uuid: "m-2", chat_text: "Crit at 4", chat_created_at: "2026-12-02T10:02:00Z" },
    expected: () => [createGroupChat({ grpId: "g-1", chatId: "m-2", chatText: "Crit at 4", chatCreatedAt: "2026-12-02T10:02:00Z", chatBy: ME, attachments: [] })],
    shows: (s) => s.groupChat.chatMessages["g-1"]?.map((c) => c.chat_uuid),
  },
  {
    name: "a new task: createListForTaskInfo",
    action: { tool_name: "create_task", params: { task_name: "Write the FAQ", project_name: "Q4 launch" }, description: "Create Write the FAQ" },
    expected: () => [createListForTaskInfo({ tasksInfo: [] })],
    shows: (s) => s.TaskInfo.taskListVisibleInfo.length,
  },
  {
    name: "a task's status: updateTaskStatusInTaskList",
    action: { tool_name: "update_task_status", params: { task_uuid: "t-1", status: "done" }, description: "Mark done" },
    data: { tool: "update_task_status", task_uuid: "t-1", status: "done" },
    expected: () => [updateTaskStatusInTaskList({ taskId: "t-1", value: "done" })],
    shows: (s) => s.TaskInfo.taskListVisibleInfo[0].task_status,
  },
  {
    name: "a task's due date: updateTaskDueDateInTaskList",
    action: { tool_name: "set_task_due_date", params: { task_uuid: "t-1", due_date: "2026-12-09" }, description: "Due 9 Dec" },
    data: { tool: "set_task_due_date", task_uuid: "t-1", due_date: "2026-12-09" },
    expected: () => [updateTaskDueDateInTaskList({ taskId: "t-1", value: "2026-12-09" })],
    shows: (s) => s.TaskInfo.taskListVisibleInfo[0].task_due_date,
  },
  {
    name: "a task's assignee: updateTaskAssigneeInTaskList",
    action: { tool_name: "assign_task", params: { task_uuid: "t-1", assignee: "Ben" }, description: "Assign to Ben" },
    data: { tool: "assign_task", task_uuid: "t-1", assignee_uuid: "u-ben", assignee_name: "Ben Okafor" },
    expected: () => [updateTaskAssigneeInTaskList({ taskId: "t-1", assignee: { user_uuid: "u-ben", user_name: "Ben Okafor", user_profile_object_key: "" } })],
    shows: (s) => s.TaskInfo.taskListVisibleInfo[0].task_assignee?.user_uuid,
  },
  {
    name: "a reminder: updateTaskDueDateInTaskList from the action's own params",
    action: { tool_name: "set_reminder", params: { task_uuid: "t-1", due_date: "2026-12-10" }, description: "Remind on 10 Dec" },
    expected: () => [updateTaskDueDateInTaskList({ taskId: "t-1", value: "2026-12-10" })],
    shows: (s) => s.TaskInfo.taskListVisibleInfo[0].task_due_date,
  },
]

const SHOWN = [
  [["Shipping Friday"], true],
  ["m-1"],
  ["m-2"],
  0,
  "done",
  "2026-12-09",
  "u-ben",
  "2026-12-10",
]

let seen: UnknownAction[] = []
beforeEach(() => {
  seen = []
  h.profile = ME
  h.dispatch = (a) => {
    seen.push(a as UnknownAction)
    return store.dispatch(a as UnknownAction)
  }
  // A fresh store each time, with a task the task actions can find, as the list would hold it.
  store.dispatch({ type: RESET_STORE_ACTION })
  store.dispatch(createListForTaskInfo({ tasksInfo: [{ ...TASK }] }))
})
afterEach(() => {
  cleanup()
  h.execute.mockReset()
})

async function confirm(row: Row) {
  h.execute.mockResolvedValue({ success: true, message: "ok", action_data: row.data })
  render(<ActionConfirmation actions={[row.action]} />)
  const label = actionHeadline([row.action]).label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${label}`) }))
  })
}

describe("the confirmation card's store actions", () => {
  it("covers the eight creators it types against", () => {
    const creators = new Set(ROWS.flatMap((r) => r.expected().map((a) => a.type)))
    expect([...creators].sort()).toEqual([
      "TaskInfo/createListForTaskInfo",
      "TaskInfo/updateTaskAssigneeInTaskList",
      "TaskInfo/updateTaskDueDateInTaskList",
      "TaskInfo/updateTaskStatusInTaskList",
      "channel/createPostLocally",
      "channel/updateChannelScrollToBottom",
      "chat/createChat",
      "groupChat/createGroupChat",
    ])
  })

  // Without a prepare step a creator's action is exactly { type, payload } with the argument itself as the payload,
  // which is what the card's literals write out. A prepare step added later (an id, a time) fails here.
  const SAMPLES = [
    [createPostLocally, { channelId: "c", postUUID: "p", postText: "", postCreatedAt: "", postBy: ME, attachments: [] }],
    [updateChannelScrollToBottom, { channelId: "c", scrollToBottom: true }],
    [createChat, { dmId: "d", chatId: "m", chatText: "", chatCreatedAt: "", chatBy: ME, chatTo: ME, attachments: [] }],
    [createGroupChat, { grpId: "g", chatId: "m", chatText: "", chatCreatedAt: "", chatBy: ME, attachments: [] }],
    [createListForTaskInfo, { tasksInfo: [] }],
    [updateTaskStatusInTaskList, { taskId: "t-1", value: "done" }],
    [updateTaskDueDateInTaskList, { taskId: "t-1", value: "2026-12-09" }],
    [updateTaskAssigneeInTaskList, { taskId: "t-1", assignee: ME }],
  ] as const
  it.each(SAMPLES.map(([creator, payload]) => [creator.type, creator, payload] as const))("%s has no prepare step", (type, creator, payload) => {
    const a = (creator as (p: unknown) => UnknownAction)(payload)
    expect(a).toStrictEqual({ type, payload })
    expect(a.payload).toBe(payload)
  })

  // The card itself, read as source (scripts/fluidity/reach.mjs, comments out): it imports the slices for their types
  // only, since one run-time import of a slice (static or import()) brings the slice back into the card's chunk, the
  // edge the layout's split came from (app/layoutSliceKeys.test.ts); and the creators it types against are exactly
  // the SAMPLES above, so a creator the card starts dispatching later gets its "has no prepare step" row.
  it("imports the slices for their types only, and types against exactly the SAMPLES creators", () => {
    const CARD = "components/ai/ActionConfirmation.tsx"
    const source = sourceOf(CARD) as string
    const toSlice = (spec: string) => (resolve(spec, CARD) ?? "").startsWith("store/slice/")
    const runTime = [...source.matchAll(importRe), ...source.matchAll(dynamicImportRe)].map((m) => m[1] as string)
    expect(runTime.filter(toSlice)).toEqual([])
    const typed = [...source.matchAll(/^\s*import\s+type\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/gm)]
      .filter((m) => toSlice(m[2] as string))
      .flatMap((m) => (m[1] as string).split(",").map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean))
    expect(typed.sort()).toEqual(SAMPLES.map(([creator]) => creator.type.split("/")[1]).sort())
  })

  it.each(ROWS.map((r, i) => [r.name, i] as const))("%s: dispatches what the creators build", async (_name, i) => {
    await confirm(ROWS[i])
    expect(seen).toStrictEqual(ROWS[i].expected())
  })

  it.each(ROWS.map((r, i) => [r.name, i] as const))("%s: the real store reaches the creators' state", async (_name, i) => {
    const row = ROWS[i]
    const before = store.getState() as unknown as Record<string, unknown>
    await confirm(row)
    const after = store.getState() as unknown as State & Record<string, unknown>
    const expected: Record<string, unknown> = {}
    for (const a of row.expected()) {
      const key = a.type.split("/")[0]
      expected[key] = REDUCERS[key](key in expected ? expected[key] : before[key], a)
    }
    for (const key of Object.keys(expected)) expect(after[key], `${key} after ${row.name}`).toStrictEqual(expected[key])
    expect(row.shows(after)).toStrictEqual(SHOWN[i])
  })

  it("dispatches nothing for a message before the profile has loaded, as before", async () => {
    h.profile = undefined
    await confirm(ROWS[0])
    expect(seen).toEqual([])
  })
})
