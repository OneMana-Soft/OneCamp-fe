// The chat area's recordings slice: a deleted recording back, for its Undo (append /{egressId}), whoever may delete it
// there (UX review A20). The channel, DM and group recording tabs send it beside their delete (ChatPost); a slice of
// its own (services/endpoints/<area>.<slice>.ts, V-305) because ChatPost ships in two dozen chunks.
export enum ChatRecordingPost {
    RestoreChannelRecording = "/ch/restoreRecording",
    RestoreChatRecording = "/dm/restoreRecording",
    RestoreGroupChatRecording = "/groupChat/restoreRecording",
}
