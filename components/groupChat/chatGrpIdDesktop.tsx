import { displayNameOf } from "@/lib/personName"
import { GROUP_COMPOSER_PLACEHOLDER } from "@/lib/utils/composerPlaceholders";
import { Composer } from "@/components/conversation/Composer";
import { PinnedMenuItem } from "@/components/conversation/pins/PinnedMenuItem";
import { searchWithinHref } from "@/lib/search/within";
import { useOpenBeside } from "@/hooks/useOpenBeside";
import { useFetchOnlyOnce} from "@/hooks/useFetch";
import { takeAheadOf } from "@/lib/http/readAhead";
import {NotificationType} from "@/types/channel";
import {GetEndpointUrl} from "@/services/endPoints";
import { HEADER_ICON, HuddleBanner, HuddleButton, NotificationSubmenu } from "@/components/channel/conversationHeaderParts";
import { ChatFace } from "@/components/message/chatFace";
import { WithTooltip } from "@/components/common/withTooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MoreHorizontal, Search } from "@/lib/icons";
import Link from "next/link";
import {cn} from "@/lib/utils/helpers/cn";
import { Users, Clapperboard } from "@/lib/icons";
import {useDispatch, useSelector} from "react-redux";
import {RootState} from "@/store/store";
import { useGroupNotification } from "@/hooks/useConversationNotification";
import { useEffect, useMemo } from "react";
import {
    RawUserDMInterface,

} from "@/types/user";
import { LocallyCreatedGrpInfoInterface } from "@/store/slice/groupChatSlice";
import { ConversationMessages } from "@/components/conversation/ConversationMessages";
import { TabbedBody } from "@/components/conversation/tabs/TabbedBody";
import { groupList } from "@/components/conversation/GroupRows";
import {LoadingStateCircle} from "@/components/loading/loadingStateCircle";
import {Button} from "@/components/ui/button";
import {openUI} from "@/store/slice/uiSlice";
import {addUserToUserChatList} from "@/store/slice/userSlice";
import {AddUserInChatList, updateChatCallStatus} from "@/store/slice/chatSlice";
import {useRouter} from "next/navigation";
import {app_grp_call} from "@/types/paths";
import CatchMeUpBanner from "@/components/ai/CatchMeUpBanner";
import { FeatureGate } from "@/components/common/withFeature"
import { FEATURE_CALLS } from "@/hooks/useClientConfig"

const EMPTY_GRP_INFO: LocallyCreatedGrpInfoInterface = {} as LocallyCreatedGrpInfoInterface

export const ChatGrpIdDesktop = ({grpId, handleSend}: {grpId: string, handleSend: (latestContent?: string)=>boolean | void}) => {
    const list = useMemo(() => groupList(grpId), [grpId])
    const dispatch = useDispatch()
    const grpChatCreatedLocally = useSelector((state: RootState) => state.groupChat.locallyCreatedGrpInfo[grpId] || EMPTY_GRP_INFO);

    // The first of the group's readers to ask: it takes the answer read before the open, if any (lib/conversation/warmNext).
    const peopleKey = `${GetEndpointUrl.GetDmGroupParticipants}/${grpId}`
    const dmParticipantsInfo  = useFetchOnlyOnce<RawUserDMInterface>(peopleKey, undefined, undefined, takeAheadOf(peopleKey))
    // A group's level: one write for its header and a phone's sheet (hooks/useConversationNotification).
    const notification = useGroupNotification(grpId, dmParticipantsInfo.data?.data?.dm_notification_type)

    const chatCallActive = useSelector((state: RootState) => state.chat.chatCallStatus[grpId]?.active || false);

    const router = useRouter();

    useEffect(() => {

        if(dmParticipantsInfo.data?.data) {
            dispatch(updateChatCallStatus({grpId: grpId, callStatus: !!dmParticipantsInfo.data?.data?.dm_call_active}))

        }

    }, [dmParticipantsInfo.data?.data, grpId, dispatch])

    useEffect(() => {

        if(grpChatCreatedLocally.grpId || dmParticipantsInfo.data?.data?.dm_grouping_id) {

            let d =  dmParticipantsInfo.data?.data

            if(!d) {
                 d = {
                     dm_unread: 0,
                     dm_grouping_id: grpChatCreatedLocally.grpId,
                     dm_participants: grpChatCreatedLocally.participants,
                     dm_notification_type: NotificationType.NotificationAll,
                     dm_recording: [],
                 }
            }

            dispatch(addUserToUserChatList({ chatUserDm: d }));
            dispatch(AddUserInChatList({ usersDm: d }));
        }

    }, [grpChatCreatedLocally, dmParticipantsInfo.data, dispatch]);

    // A call opens beside the group, so the conversation stays in view.
    // Above the early returns: a hook runs on every render or none.
    // Where views can't sit side by side (a phone, a tablet) it opens the call's page.
    const openBeside = useOpenBeside();

    if(dmParticipantsInfo.isLoading && !grpChatCreatedLocally.participants) return <LoadingStateCircle />

    // A group that isn't there is said once, for a computer and a phone, by
    // GroupConversation (useConversationMissing), before this is drawn.

    const participants = grpChatCreatedLocally.participants || dmParticipantsInfo.data?.data?.dm_participants || []

    return (
        <div data-conversation={`group:${grpId}`} className='flex flex-col h-full relative'>
            {/* A group's header (design v3 chat, C02): 52px on the sheet, a
                28px two-face stack (the second 4px lower), the names at 15/590
                truncating to "Maya, Jonas +2", then Huddle, members, search and
                More. Every icon has a tooltip. */}
            <header className='sticky top-0 z-[var(--z-sticky)] flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line bg-sheet pl-5 pr-3'>
                <span aria-hidden='true' className='relative flex h-8 w-[38px] shrink-0'>
                    {participants.slice(0, 2).map((u, i) => (
                        <span key={u.user_uuid} className={cn('absolute rounded-full ring-2 ring-sheet', i === 0 ? 'left-0 top-0' : 'left-[16px] top-1')}>
                            <ChatFace name={displayNameOf(u)} profileKey={u.user_profile_object_key} userUUID={u.user_uuid} isBot={!!u.is_bot} size={22} />
                        </span>
                    ))}
                </span>
                <span data-header-title='' className='truncate text-heading text-ink' title={participants.map((u) => displayNameOf(u)).join(', ')}>
                    {dmParticipantsInfo.data?.data?.dm_name || groupTitle(participants.map((u) => displayNameOf(u)))}
                </span>
                <div className='min-w-0 flex-1' />
                <div className='flex shrink-0 items-center gap-1'>
                    {/* Calls need a LiveKit server, which the shipped stack does not include.
                        Hidden rather than shown-and-failing when the operator has not run one. */}
                    <FeatureGate feature={FEATURE_CALLS}>
                        <HuddleButton href={app_grp_call + "/" + grpId} live={chatCallActive} onOpen={(e) => { if (openBeside({ kind: "call-group", id: grpId }, e)) return }} />
                    </FeatureGate>
                    <WithTooltip label="People and details">
                        <Button aria-label="People and details" size='icon' variant='ghost' className={HEADER_ICON} onClick={()=>{dispatch(openUI({ key: 'editDmMember', data: {grpId: grpId} }))}}><Users aria-hidden='true' /></Button>
                    </WithTooltip>
                    {/* Search in this group (QA F-15). */}
                    <WithTooltip label="Search in this group">
                        <Button asChild size='icon' variant='ghost' className={HEADER_ICON}>
                            <Link href={searchWithinHref({ kind: "group", id: grpId })} aria-label="Search in this group"><Search aria-hidden='true' /></Link>
                        </Button>
                    </WithTooltip>
                    <DropdownMenu modal={false}>
                        <WithTooltip label="More conversation actions">
                            <DropdownMenuTrigger asChild>
                                <Button size='icon' variant='ghost' aria-label="More conversation actions" className={HEADER_ICON}><MoreHorizontal aria-hidden='true' /></Button>
                            </DropdownMenuTrigger>
                        </WithTooltip>
                        <DropdownMenuContent align="end" className="pop-surface w-64 p-1">
                            {dmParticipantsInfo.data?.data && (
                                <NotificationSubmenu value={notification.level} onChange={notification.choose} busy={notification.busy} />
                            )}
                            <PinnedMenuItem conversation={{ kind: "group", id: grpId }} onOpen={() => dispatch(openUI({ key: 'editDmMember', data: { grpId, kind: 'group' } }))} />
                            <DropdownMenuItem onClick={() => router.push(`/app/chat/group/${grpId}/recording`)}>
                                <Clapperboard className="text-ink-3" aria-hidden="true" /> Recordings
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </header>
            {/* Its tabs (chat B16): the strip, and an open tab in place of the messages, which stay mounted. */}
            <TabbedBody />
            {chatCallActive && (
                <FeatureGate feature={FEATURE_CALLS}>
                    <HuddleBanner href={app_grp_call + "/" + grpId} onOpen={(e) => { openBeside({ kind: "call-group", id: grpId }, e) }} />
                </FeatureGate>
            )}
            <div className="flex-1 overflow-y-auto">
                <CatchMeUpBanner
                    channelUUID={grpId}
                    channelName={participants.slice(0, 3).map(u => displayNameOf(u)).join(', ') + (participants.length > 3 ? '…' : '')}
                    isChannel={false}
                    type="group"
                />
                <ConversationMessages list={list} />
            </div>

            <div className="sticky bottom-0 left-0 right-0 z-[var(--z-fixed)] bg-sheet px-5 pb-[18px]">
                <div className="w-full max-w-[800px]">
                    <Composer handleSend={handleSend} placeholder={GROUP_COMPOSER_PLACEHOLDER} />
                </div>
            </div>

        </div>
    )
}

/** "Maya, Jonas and Priya", or "Maya, Jonas +2" when there are more (C02). */
function groupTitle(names: string[]): string {
    const first = names.map((n) => n.split(" ")[0])
    if (first.length <= 3) return first.length < 2 ? first.join("") : `${first.slice(0, -1).join(", ")} and ${first[first.length - 1]}`
    return `${first.slice(0, 2).join(", ")} +${first.length - 2}`
}
