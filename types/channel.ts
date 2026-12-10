import {UserProfileDataInterface} from "@/types/user";
import {PostsRes} from "@/types/post";
import {RecordingInfoInterface} from "@/types/recording";

export interface ChannelInfoInterface {
    ch_uuid: string,
    id?: string,
    ch_name: string,
    ch_icon: string,
    ch_private: boolean,
    ch_post_policy?: string,
    ch_is_user_fav: boolean,
    ch_about: string,
    ch_call_active: boolean,
    unread_post_count : number
    unread_mention_count?: number
    ch_created_at: string
    ch_is_admin? : boolean
    ch_is_member?: boolean
    ch_posts: PostsRes[]
    ch_created_by: UserProfileDataInterface,
    ch_member_count: number,
    ch_members ?: UserProfileDataInterface[],
    ch_moderators ?: UserProfileDataInterface[],
    ch_deleted_at ?: string
    notification_type ?: string
    ch_recording: RecordingInfoInterface[]
    /**
     * People outside the workspace can read it through a live guest link. Sent
     * on the channel's info and the channel lists, left out when false, and
     * never in live updates: missing is false.
     */
    has_guest_access?: boolean
    /** Someone from outside the workspace is in it (an external member or a live guest link): sent on the sidebar read while the person has the External section on. */
    has_external?: boolean

}

export interface ChannelInfoInterfaceResp {
    channel_info: ChannelInfoInterface,
    msg: string,
}

export interface ChannelInfoListInterfaceResp {
    channels_list: ChannelInfoInterface[],
    msg: string,
}

export interface ChannelNameExistsInterface {
    exists: boolean;
}

export interface ChannelNotificationInterface {
    notification_type: string,
    channel_id: string
}

export interface ChannelJoinInterface {
    channel_uuid: string
}

export enum NotificationType {
    NotificationAll = "all",
    NotificationMention = "mention",
    NotificationBlock = "block",
}

export interface ChannelMemberUpdateInterface {
    channel_id: string,
    user_id: string
}
