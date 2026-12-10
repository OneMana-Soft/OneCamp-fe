"use client"

import { SearchField } from "@/components/search/searchField"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useFetch, useFetchOnlyOnce } from "@/hooks/useFetch"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"

import {
    UserDMInterface,
    UserDMSearchTextInterface,
    UserProfileDataInterface,
    UserProfileInterface,
} from "@/types/user"
import { debounceUtil } from "@/lib/utils/helpers/debounce"
import { usePost } from "@/hooks/usePost"
import ChatUserListUser from "@/components/chat/chatUserListUser"
import { useSectionsCode } from "@/components/navigationBar/sections/sectionsCore"
import { app_chat_path, app_grp_chat_path } from "@/types/paths"
import Link from "next/link"
import { RootState } from "@/store/store"
import { useDispatch, useSelector } from "react-redux"
import { CreateUserChatList } from "@/store/slice/chatSlice"
import { sortChatList } from "@/lib/utils/sortChatList"
import { useHeldOrder } from "@/lib/nav/heldOrder"
import { getOtherUserId } from "@/lib/utils/getOtherUserId"
import { isExternalUser } from "@/lib/utils/isExternalUser"
import { LocalizedErrorBoundary } from "@/components/error/LocalizedErrorBoundary"
import { ListSkeleton } from "@/components/ui/ListSkeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { SpotSearch, SpotWelcome } from "@/components/ui/graphics/spots"
import { ErrorState } from "@/components/ui/error-state"
import { userDisplayName } from "@/lib/utils/userDisplayName"
import { isSystemLine } from "@/lib/conversation/systemKind"
import { withOpenRead } from "@/lib/chat/conversation"
import { dataToSeed } from "@/lib/swrMutate"

const NO_DMS: UserDMInterface[] = []
const dmKey = (dm: UserDMInterface) => dm.dm_grouping_id

export const ChatUserList = ({ chatId }: { chatId: string }) => {
    const dispatch = useDispatch()

    const latestChats = useFetch<UserProfileInterface>(GetEndpointUrl.GetUserLatestChatList)
    const [dmSearchText, setDmSearchText] = useState("")

    const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)

    const post = usePost()

    const [searchDmList, setSearchDmList] = useState<UserDMInterface[] | null>(null)

    const userChatListState = useSelector(
        (state: RootState) => state.chat.latestChatList || [],
    )
    const chatCallStatus = useSelector((state: RootState) => state.chat.chatCallStatus)

    const selfUserUuid = selfProfile.data?.data.user_uuid

    useEffect(() => {
        if (!selfUserUuid) return
        // Once per answer: the list is kept current by live updates since.
        const dms = dataToSeed(GetEndpointUrl.GetUserLatestChatList, latestChats.data)?.data.user_dms
        if (!dms) return
        // The conversation on screen is read, whatever this answer predates.
        dispatch(CreateUserChatList({ userDmList: withOpenRead(dms, window.location.pathname, selfUserUuid) }))
    }, [latestChats.data, selfUserUuid, dispatch])

    const debouncedSearch = useMemo(
        () =>
            debounceUtil((dmName: string) => {
                if (dmName.length === 0) return
                post.makeRequest<UserDMSearchTextInterface, UserProfileDataInterface>({
                    apiEndpoint: PostEndpointUrl.SearchChatWithUser,
                    payload: { search_text: dmName },
                }).then((resp) => {
                    setSearchDmList(resp?.user_dms || [])
                })
            }, 500),
        [post],
    )

    useEffect(() => debouncedSearch.cancel, [debouncedSearch])

    const renderDmList = useMemo(() => {
        return dmSearchText ? searchDmList : userChatListState
    }, [dmSearchText, searchDmList, userChatListState])

    const sortedDmList = useMemo(() => {
        if (!renderDmList || renderDmList.length === 0) return null
        return sortChatList(renderDmList)
    }, [renderDmList])
    // A row never moves under the pointer, as in the sidebar: one that moved
    // waits until the pointer leaves or rests (F-17).
    const { rows: shownDms, handlers: holdOrder } = useHeldOrder(sortedDmList ?? NO_DMS, dmKey)

    useEffect(() => {
        if (dmSearchText === "") {
            setSearchDmList(null)
        }
    }, [dmSearchText])

    const handleDmSearchOnChange = useCallback(
        (dmName: string) => {
            setDmSearchText(dmName)
            if (dmName !== "") {
                debouncedSearch(dmName)
            }
        },
        [debouncedSearch],
    )

    const getDmHref = useCallback(
        (dmId: string, participantCount: number) => {
            if (participantCount > 2) {
                return app_grp_chat_path + "/" + dmId
            }
            const u = getOtherUserId(dmId, selfProfile.data?.data.user_uuid || "")
            return app_chat_path + "/" + u
        },
        [selfProfile.data?.data.user_uuid],
    )

    const showSearchEmpty = dmSearchText && searchDmList && searchDmList.length === 0

    // A held finger (or a right click) on a row files its DM into a sidebar
    // section (slack-02 B1): the sections' chunk holds the list's rows
    // (HeldRows, in the list's frame), each marked with its conversation.
    const sections = useSectionsCode()

    return (
        <div className="flex flex-col h-full overflow-hidden">
            <div className="border-b border-border/60">
                <SearchField
                    onChange={handleDmSearchOnChange}
                    value={dmSearchText}
                    // It finds a conversation by who is in it, not a message.
                    placeholder="Find a conversation…"
                />
            </div>

            {/* The channel list's frame (px-2 py-2): a DM row starts where a
                channel row does, 8px in, its face at 20. It was 4px in. */}
            <div data-list-frame="" className="flex-1 overflow-y-auto px-2 py-2" {...holdOrder}>
                <LocalizedErrorBoundary
                    fallbackTitle="Your conversations didn't load"
                    fallbackDescription="The rest of OneCamp still works. Try again."
                >
                    {latestChats.isLoading && !sortedDmList && <ListSkeleton rows={10} />}
                    {/* LocalizedErrorBoundary above catches render errors, not fetch
                        failures — so without this a failed request left this panel
                        silently blank, with no message and no way to retry. */}
                    {latestChats.isError && (
                        <ErrorState
                            subject="your conversations"
                            onRetry={() => void latestChats.mutate()}
                        />
                    )}

                    {shownDms.map((dmData, index) => {
                        const filteredUser = dmData.dm_participants.filter(
                            (t) => t.user_uuid !== selfUserUuid,
                        )

                        // External users can't be DMed. Skip 1:1 DM
                        // entries whose only other participant is
                        // external so they never surface as a clickable
                        // DM in the mobile chat list.
                        if (filteredUser.length === 1 && isExternalUser(filteredUser[0])) {
                            return null
                        }

                        const lastChat = dmData.dm_chats?.[0]
                        const lastMessageTime = lastChat?.chat_created_at || ""
                        const lastUserMessage = lastChat?.chat_body_text || ""
                        // A system line is the server's, never a person's
                        // words: no author, as the conversation draws it.
                        const lastUsername = isSystemLine(lastChat?.chat_kind) ? "" : userDisplayName(lastChat?.chat_from)
                        const attachmentCount = lastChat?.chat_attachments?.length || 0
                        const lastAttachments = lastChat?.chat_attachments
                        const isSelected =
                            dmData.dm_participants.length > 2
                                ? chatId === dmData.dm_grouping_id
                                : chatId ===
                                  getOtherUserId(
                                      dmData.dm_grouping_id,
                                      selfProfile.data?.data.user_uuid || "",
                                  )

                        return (
                            <Link
                                key={dmData.dm_grouping_id || index}
                                // What a hold files.
                                data-conv={`dm:${dmData.dm_grouping_id}`}
                                data-conv-title={dmData.dm_name || filteredUser.map((u) => userDisplayName(u)).join(", ")}
                                href={getDmHref(
                                    dmData.dm_grouping_id,
                                    dmData.dm_participants.length,
                                )}
                                // As the channel list: page and code are ready
                                // before the tap, so only messages are awaited.
                                prefetch
                                className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
                            >
                                <ChatUserListUser
                                    lastMessageTime={lastMessageTime}
                                    lastUserMessage={lastUserMessage}
                                    lastUsername={lastUsername}
                                    unseenMessageCount={dmData.dm_unread || 0}
                                    dmParticipants={filteredUser}
                                    groupName={dmData.dm_name}
                                    userSelected={isSelected}
                                    attachmentCount={attachmentCount}
                                    lastAttachments={lastAttachments}
                                    selfProfile={
                                        selfProfile.data?.data as UserProfileDataInterface
                                    }
                                    isCallActive={
                                        chatCallStatus[dmData.dm_grouping_id]?.active || false
                                    }
                                />
                            </Link>
                        )
                    })}
                </LocalizedErrorBoundary>

                {showSearchEmpty && (
                    <EmptyState
                        illustration={<SpotSearch />}
                        title={`No conversations with “${dmSearchText}”`}
                        description="Try part of a name, or start a new conversation."
                    />
                )}
                {/* No DMs at all said nothing: an empty column under the search. */}
                {!dmSearchText && latestChats.data && (latestChats.data.data?.user_dms?.length ?? 0) === 0 && userChatListState.length === 0 && (
                    <EmptyState
                        illustration={<SpotWelcome />}
                        title="No direct messages yet"
                        description="Message anyone in the workspace with New message."
                    />
                )}
                {sections && <sections.HeldRows />}
            </div>
        </div>
    )
}
