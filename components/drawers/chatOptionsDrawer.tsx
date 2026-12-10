"use client"

import { Clapperboard, UserPlus, Video } from "@/lib/icons"
import {
    Drawer,
    DrawerContent,
    DrawerDescription,
    DrawerHeader,
    DrawerTitle,
} from "@/components/ui/drawer"
import { SheetCancel, SheetGroup } from "@/components/ui/sheet-menu"
import { useChatNotification } from "@/hooks/useConversationNotification"
import { GetEndpointUrl } from "@/services/endPoints"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { useRouter } from "next/navigation"
import { app_chat_call } from "@/types/paths"
import { UserProfileInterface } from "@/types/user"
import { DrawerItem } from "@/components/drawers/drawerItem"
import { NotificationChoiceRows } from "@/components/drawers/notificationChoiceRows"
import { FeatureGate } from "@/components/common/withFeature"
import { FEATURE_CALLS } from "@/hooks/useClientConfig"
import { isAgentPeer, mayCallPeer } from "@/lib/botCopy"
import { WorkspaceName } from "@/hooks/useWorkspaceName"
import { useDispatch } from "react-redux"
import { openUI } from "@/store/slice/uiSlice"
import { getGroupingId } from "@/lib/utils/getGroupingId"

interface ChatOptionsDrawerProps {
    drawerOpenState: boolean
    chatId: string
    setOpenState: (state: boolean) => void
}

export function ChatOptionsDrawer({
    drawerOpenState,
    setOpenState,
    chatId,
}: ChatOptionsDrawerProps) {
    const router = useRouter()
    const dispatch = useDispatch()

    const otherUserInfo = useFetchOnlyOnce<UserProfileInterface>(
        `${GetEndpointUrl.SelfProfile}/${chatId}`,
    )
    const selfUUID = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile).data?.data?.user_uuid

    // The header's write: shown at once, a refusal taken back and said, never
    // left unhandled (hooks/useConversationNotification).
    const notification = useChatNotification(chatId, otherUserInfo.data?.data?.notification_type)
    const chatNotification = notification.level

    const closeDrawer = () => setOpenState(false)


    return (
        <Drawer detent="menu" onOpenChange={closeDrawer} open={drawerOpenState}>
            <DrawerContent>
                <DrawerHeader className="sr-only">
                    <DrawerTitle>
                        <WorkspaceName />
                    </DrawerTitle>
                    <DrawerDescription>Chat options</DrawerDescription>
                </DrawerHeader>
                <div className="pb-2">
                    <SheetGroup label="Chat">

                    {/* Calls need a LiveKit server, which the shipped stack does not include.
                        Hidden rather than shown-and-failing when the operator has not run one. */}
                    {mayCallPeer(otherUserInfo.data?.data) && (
                    <FeatureGate feature={FEATURE_CALLS}>
                    <DrawerItem
                        icon={Video}
                        label="Join call"
                        onClick={() => {
                            closeDrawer()
                            router.push(app_chat_call + "/" + chatId)
                        }}
                    />
                    </FeatureGate>
                    )}

                    <DrawerItem
                        icon={Clapperboard}
                        label="Call recordings"
                        onClick={() => {
                            closeDrawer()
                            router.push(`/app/chat/${chatId}/recording`)
                        }}
                    />

                    {/* A group of the two of you and whoever you add (chat A9). */}
                    {selfUUID && !isAgentPeer(otherUserInfo.data?.data) && (
                        <DrawerItem
                            icon={UserPlus}
                            label="Add people"
                            onClick={() => {
                                closeDrawer()
                                dispatch(openUI({ key: "editDmMember", data: { grpId: getGroupingId(selfUUID, chatId), kind: "dm", adding: true } }))
                            }}
                        />
                    )}
                </SheetGroup>
                <NotificationChoiceRows level={chatNotification} busy={notification.busy} onChoose={notification.choose} />
                    <SheetCancel />
                </div>
            </DrawerContent>
        </Drawer>
    )
}

