import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Provider } from "react-redux"

// A new member lands in their first channel with the message box ready
// (lib/landing.ts, hooks/useComposeOnArrival). The channel's own conversation
// reads it and hands it through the body to its page; a DM and a group never
// focus their box on arrival (they never did). Here the hook says yes for
// every conversation, and each page says what it was given.

vi.mock("@/hooks/useComposeOnArrival", () => ({ useComposeOnArrival: () => true }))
vi.mock("@/hooks/useUnreadOnOpen", () => ({ useUnreadOnOpen: () => 0 }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: () => new Promise(() => {}) } }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/useScheduledMessages", () => ({ useScheduleMessage: () => vi.fn() }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/hooks/useFetch", () => {
  const me = { data: { data: { user_uuid: "me", user_name: "Sam Rivera" } } }
  const none = { data: undefined, mutate: () => {} }
  return { useFetch: () => none, useFetchOnlyOnce: () => me }
})
vi.mock("@/services/channelService", () => ({ markChannelSeen: vi.fn() }))
vi.mock("@/services/unreadCache", () => ({ clearChatUnread: vi.fn() }))

const { given } = vi.hoisted(() => ({ given: {} as Record<string, { focusComposer?: boolean }> }))
const page = (name: string) => (props: { focusComposer?: boolean }) => {
  given[name] = props
  return null
}
vi.mock("@/components/channel/chanelIdDesktop", () => ({ ChannelIdDesktop: page("channel") }))
vi.mock("@/components/channel/channelIdMobile", () => ({ ChannelIdMobile: page("channel") }))
vi.mock("@/components/chat/chatIdDesktop", () => ({ ChatIdDesktop: page("DM") }))
vi.mock("@/components/chat/chatIdMobile", () => ({ ChatIdMobile: page("DM") }))
vi.mock("@/components/groupChat/chatGrpIdDesktop", () => ({ ChatGrpIdDesktop: page("group") }))
vi.mock("@/components/groupChat/grpChatIdMobile", () => ({ GrpChatIdMobile: page("group") }))

const { default: store } = await import("@/store/store")
const { ChannelConversation } = await import("@/components/conversation/ChannelConversation")
const { DmConversation } = await import("@/components/conversation/DmConversation")
const { GroupConversation } = await import("@/components/conversation/GroupConversation")

afterEach(cleanup)

describe("arriving with the message box ready", () => {
  it("focuses a channel's box, and never a DM's or a group's", () => {
    render(
      <Provider store={store}>
        <ChannelConversation channelId="c1" />
        <DmConversation chatId="maya" />
        <GroupConversation grpId="g1" />
      </Provider>,
    )
    expect(given.channel?.focusComposer, "the channel's page was not given the arrival's focus").toBe(true)
    expect(given.DM).toBeDefined()
    expect(given.DM.focusComposer).toBeFalsy()
    expect(given.group).toBeDefined()
    expect(given.group.focusComposer).toBeFalsy()
  })
})
