"use client"

import { useEffect, useState } from "react";
import { installAnchorTracking } from "@/lib/hub/lastAnchor";
import { useSelector, useDispatch } from "react-redux";
import { RootState } from "@/store/store";
import { closeUI } from "@/store/slice/uiSlice";
import { appMutate as mutate } from "@/lib/swrMutate";
// Not lazy (fluid-16): drawers/accountSheetOpen.test.tsx
import { UserProfileDrawer } from "@/components/drawers/userProfileDrawer";
import { useReturnFocus } from "@/components/ui/returnFocus";
import { lazyDialog } from "@/lib/lazy/lazyDialog";
import { lazyPart } from "@/lib/lazy/lazyPart";
import { Kept } from "@/components/ui/keptOverlay";
import { whenIdle } from "@/lib/whenIdle";
import axiosInstance from "@/lib/axiosInstance";

// Every overlay is fetched the first time it opens, through lazyDialog: a chunk
// that can't come (offline, or a deploy took the old build's file away) says
// "Couldn't open …" in a toast and closes the overlay, where next/dynamic threw
// to the shell's error boundary and took the whole app to its crash screen
// (lib/lazy/overlayRegistryGuard).
const CreateChannelDialog = lazyDialog(() => import("@/components/dialog/createChannelDialog").then((m) => m.default), "the new channel form");
const CreateProjectDialog = lazyDialog(() => import("@/components/dialog/createProjectDialog").then((m) => m.default), "the new project form");
const CreateTeamDialog = lazyDialog(() => import("@/components/dialog/createTeamDialog").then((m) => m.default), "the new team form");
const CreateTaskDialog = lazyDialog(() => import("@/components/dialog/createTaskDialog").then((m) => m.default), "the new task form");
const CreateDocDialog = lazyDialog(() => import("@/components/dialog/createDocDialog").then((m) => m.default), "the new doc form");
const AskApprovalSheet = lazyDialog(() => import("@/components/work/approvals/AskApprovalSheet").then((m) => m.default), "the approval request");
const EditProfileDialog = lazyDialog(() => import("@/components/dialog/editProfileDailog").then((m) => m.default), "your profile");
const OtherProfileDialog = lazyDialog(() => import("@/components/dialog/otherUserProfileDialog").then((m) => m.default), "the profile");
const UpdateStatusDialog = lazyDialog(() => import("@/components/dialog/updateUserStatusDialog").then((m) => m.default), "your status");
// V-978: "Couldn't open the confirmation" names it whatever it confirms; warmed when idle.
const ConfirmAlertDialog = lazyDialog(() => import("@/components/dialog/confirmAlertDialog").then(mod => mod.ConfirmAlertDialog), "the confirmation");
const DocShareDialog = lazyDialog(() => import("@/components/dialog/docShareDialog").then(mod => mod.DocShareDialog), "the doc's sharing");
const CreateChatMessageDialog = lazyDialog(() => import("@/components/dialog/createChatMessageDialog").then((m) => m.default), "the new message form");
const ChannelDetailsSheet = lazyDialog(() => import("@/components/channel/details/channelDetailsSheet").then((m) => m.default), "the channel's details");
const ChannelCheckInsDialog = lazyDialog(() => import("@/components/dialog/channelCheckInsDialog").then((m) => m.default), "the check-ins");
const ConversationDetailsSheet = lazyDialog(() => import("@/components/conversation/details/conversationDetailsSheet").then((m) => m.default), "the conversation's details");
const MediaLightboxDialog = lazyDialog(() => import("@/components/dialog/attachmentLightboxDialog").then(mod => mod.MediaLightboxDialog), "the preview");
const ForwardMessage = lazyDialog(() => import("@/components/dialog/forwardMessage").then(mod => mod.ForwardMessage), "the forward form");
// "Add as a request" (linear-25): every entry point opens this one dialog, loaded with its first opening.
const AddRequestDialog = lazyDialog(() => import("@/components/customers/AddRequestDialog").then((m) => m.default), "the request form");
const EditTeamNameDialog = lazyDialog(() => import("@/components/dialog/editTeamNameDialog").then((m) => m.default), "the team's name");
const EditProjectMemberDialog = lazyDialog(() => import("@/components/dialog/editProjectMembers").then((m) => m.default), "the project's members");
const EditProjectNameDialog = lazyDialog(() => import("@/components/dialog/editProjectNameDialog").then((m) => m.default), "the project's name");
// It reads its own state from the slice; onClose is for when its code can't come.
const RecordingPlayerDialog = lazyDialog<{ onClose: () => void }>(() => import("@/components/dialog/RecordingPlayerDialog").then(mod => mod.RecordingPlayerDialog), "the recording");
const UpdateDocTitleDialog = lazyDialog(() => import("@/components/dialog/updateDocTitleDialog").then((m) => m.default), "the doc's title");
const AdminTeamMembersDialog = lazyDialog(() => import("@/components/dialog/adminTeamMembersDialog").then((m) => m.default), "the team's members");
const AddInvitationDialog = lazyDialog(() => import("@/components/admin/AddInvitationDialog").then(mod => mod.AddInvitationDialog), "the invitation form");
const CreateCalendarEventDialog = lazyDialog(() => import("@/components/calendar/createCalendarEventDialog").then(mod => mod.CreateCalendarEventDialog), "the new event form");
const BoardVersionHistoryDialog = lazyDialog(() => import("@/components/dialog/boardVersionHistoryDialog").then((m) => m.default), "the board's history");
const BoardShareDialog = lazyDialog(() => import("@/components/dialog/boardShareDialog").then(mod => mod.BoardShareDialog), "the board's sharing");
const BoardViewersDialog = lazyDialog(() => import("@/components/dialog/boardViewersDialog").then((m) => m.default), "the board's viewers");
const DocViewersDialog = lazyDialog(() => import("@/components/dialog/docViewersDialog").then((m) => m.default), "the doc's viewers");
// A hint inside the new task form, not an overlay: a lazy part, which draws nothing when its code can't come.
const TaskNameSuggestion = lazyPart(() => import("@/components/ai/TaskNameSuggestion").then((m) => m.TaskNameSuggestion)).Part;
const ExtractTasksDialog = lazyDialog(() => import("@/components/ai/ExtractTasksDialog").then((m) => m.default), "the task finder");

// Admin card dialogs
const WebhookCreateDialog = lazyDialog(() => import("@/components/admin/WebhookCreateDialog").then((m) => m.default), "the new webhook form");
const WebhookEditDialog = lazyDialog(() => import("@/components/admin/WebhookEditDialog").then((m) => m.default), "the webhook");
const WebhookDeleteDialog = lazyDialog(() => import("@/components/admin/WebhookDeleteDialog").then((m) => m.default), "the webhook's delete confirmation");
const GitHubDisconnectDialog = lazyDialog(() => import("@/components/admin/GitHubDisconnectDialog").then((m) => m.default), "the disconnect confirmation");
const GitHubUnlinkDialog = lazyDialog(() => import("@/components/admin/GitHubUnlinkDialog").then((m) => m.default), "the unlink confirmation");
const ArchiveEditPolicyDialog = lazyDialog(() => import("@/components/admin/ArchiveEditPolicyDialog").then((m) => m.default), "the archive rule");
const ArchiveRunJobDialog = lazyDialog(() => import("@/components/admin/ArchiveRunJobDialog").then((m) => m.default), "the archive run");
const ArchiveRestoreDialog = lazyDialog(() => import("@/components/admin/ArchiveRestoreDialog").then((m) => m.default), "the restore form");
const GitHubIssueSearchDialog = lazyDialog(() => import("@/components/task/GitHubIssueSearchDialog").then((m) => m.default), "the GitHub issue search");
const CreateBranchDialog = lazyDialog(() => import("@/components/task/CreateBranchDialog").then((m) => m.default), "the new branch form");


// Drawers
const OrgDrawer = lazyDialog(() => import("@/components/drawers/orgDrawer").then(mod => mod.OrgDrawer), "the workspace menu");
const TaskDrawer = lazyDialog(() => import("@/components/drawers/taskDrawer").then(mod => mod.TaskDrawer), "the task's options");
const ChannelOptionsDrawer = lazyDialog(() => import("@/components/drawers/channelOptionsDrawer").then(mod => mod.ChannelOptionsDrawer), "the channel's options");
const ChatOptionsDrawer = lazyDialog(() => import("@/components/drawers/chatOptionsDrawer").then(mod => mod.ChatOptionsDrawer), "the chat's options");
const GroupChatOptionsDrawer = lazyDialog(() => import("@/components/drawers/groupChatOptionsDrawer").then(mod => mod.GroupChatOptionsDrawer), "the group's options");
const DocOptionsDrawer = lazyDialog(() => import("@/components/drawers/docOptionsDrawer").then(mod => mod.DocOptionsDrawer), "the doc's options");
const EmojiPickerDrawer = lazyDialog(() => import("@/components/drawers/emojiPickerDrawer").then(mod => mod.EmojiPickerDrawer), "the emoji picker");
const TaskFilterDrawer = lazyDialog(() => import("@/components/drawers/taskFilterDrawer").then(mod => mod.TaskFilterDrawer), "the task filters");
const ProjectTaskFilterDrawer = lazyDialog(() => import("@/components/drawers/projectTaskFilterDrawer").then(mod => mod.ProjectTaskFilterDrawer), "the project's filters");
const TeamOptionsDrawer = lazyDialog(() => import("@/components/drawers/teamOptionsDrawer").then(mod => mod.TeamOptionsDrawer), "the team's options");
const MyTaskOptionsDrawer = lazyDialog(() => import("@/components/drawers/myTaskOptionsDrawer").then(mod => mod.MyTaskOptionsDrawer), "your tasks' options");
const CalendarOptionsDrawer = lazyDialog(() => import("@/components/drawers/calendarOptionsDrawer").then(mod => mod.CalendarOptionsDrawer), "the calendar's options");


// Mobile Long Press Drawers
const ChannelMessageLongPressDrawer = lazyDialog(() => import("@/components/drawers/channelMessageLongPressDrawer").then(mod => mod.ChannelMessageLongPressDrawer), "the message's actions");
const ChatMessageLongPressDrawer = lazyDialog(() => import("@/components/drawers/chatMessageLongPressDrawer").then(mod => mod.ChatMessageLongPressDrawer), "the message's actions");
const GroupChatMessageLongPressDrawer = lazyDialog(() => import("@/components/drawers/groupChatMessageLongPressDrawer").then(mod => mod.GroupChatMessageLongPressDrawer), "the message's actions");
const PostMessageLongPressDrawer = lazyDialog(() => import("@/components/drawers/postMessageLongPressDrawer").then(mod => mod.PostMessageLongPressDrawer), "the post's actions");
const DmChatMessageLongPressDrawer = lazyDialog(() => import("@/components/drawers/dmChatMessageLongPressDrawer").then(mod => mod.DmChatMessageLongPressDrawer), "the message's actions");
const DmGroupChatMessageLongPressDrawer = lazyDialog(() => import("@/components/drawers/dmGroupChatMessageLongPressDrawer").then(mod => mod.DmGroupChatMessageLongPressDrawer), "the message's actions");
const PostCommentLongPressDrawer = lazyDialog(() => import("@/components/drawers/postCommentMessageLongPressDrawer").then(mod => mod.PostCommentMessageLongPressDrawer), "the comment's actions");
const DmChatCommentLongPressDrawer = lazyDialog(() => import("@/components/drawers/dmChatCommentMessageLongPressDrawer").then(mod => mod.DmChatCommentMessageLongPressDrawer), "the comment's actions");
const DocCommentLongPressDrawer = lazyDialog(() => import("@/components/drawers/docCommentMessageLongPressDrawer").then(mod => mod.DocCommentMessageLongPressDrawer), "the comment's actions");
const ProjectLongPressDrawer = lazyDialog(() => import("@/components/drawers/projectLongPressDrawer").then(mod => mod.ProjectLongPressDrawer), "the project's actions");

export function UnifiedUIManager() {
  const dispatch = useDispatch();
  const ui = useSelector((state: RootState) => state.ui);
  // The profile card anchors to whatever was pressed to open it (lib/hub/lastAnchor).
  useEffect(() => installAnchorTracking(), []);
  useEffect(() => whenIdle(ConfirmAlertDialog.warm), []);
  // The details sheets' own Radix Content is lazy: their close focus is held here.
  const channelBack = useReturnFocus();
  const chatBack = useReturnFocus();
  const [ghDisconnectSubmitting, setGhDisconnectSubmitting] = useState(false);
  const [ghUnlinkSubmitting, setGhUnlinkSubmitting] = useState(false);

  return (
    <>
      {/* Dialogs. Each one that takes an open prop is Kept: drawn through its exit, then gone (UX review 7 Dec, A33). */}
      <Kept slot={ui.createChannel}>{(slot) => (
        <CreateChannelDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('createChannel'))}
        />
      )}</Kept>
      
      <Kept slot={ui.createProject}>{(slot) => (
        <CreateProjectDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('createProject'))}
          initialTemplateId={slot.data?.templateId}
        />
      )}</Kept>

      <Kept slot={ui.createTeam}>{(slot) => (
        <CreateTeamDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('createTeam'))}
        />
      )}</Kept>

      <Kept slot={ui.createTask}>{(slot) => (
        <CreateTaskDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('createTask'))}
          fromMessage={slot.data?.draft && slot.data.source ? { draft: slot.data.draft, source: slot.data.source } : undefined}
          assignToMe={!!slot.data?.assignToMe}
          projectId={slot.data?.projectId}
          address={slot.data?.address}
          renderNameHint={
            slot.data?.draft?.text
              ? (current, use) => <TaskNameSuggestion text={slot.data!.draft!.text} current={current} onUse={use} />
              : undefined
          }
        />
      )}</Kept>

      <Kept slot={ui.createDoc}>{(slot) => (
        <CreateDocDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('createDoc'))}
        />
      )}</Kept>

      <Kept slot={ui.selfUserProfile}>{(slot) => (
        <EditProfileDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('selfUserProfile'))}
        />
      )}</Kept>

      <Kept slot={ui.otherUserProfile}>{(slot) => (
        <OtherProfileDialog
          key={slot.data.userUUID}
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('otherUserProfile'))}
          userUUID={slot.data.userUUID}
        />
      )}</Kept>

      <Kept slot={ui.userStatusUpdate}>{(slot) => (
        <UpdateStatusDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('userStatusUpdate'))}
          userUUID={slot.data.userUUID}
        />
      )}</Kept>

      <Kept slot={ui.confirmAlert}>{(slot) => (
        <ConfirmAlertDialog
          title={slot.data.title}
          description={slot.data.description}
          confirmText={slot.data.confirmText}
          cancelText={slot.data.cancelText}
          // useConfirm({ destructive: true }) puts this on the data; it was
          // dropped here, so every "Delete…" confirm drew an orange button.
          destructive={slot.data.destructive === true}
          icon={slot.data.icon}
          requireText={slot.data.requireText}
          onConfirm={slot.data.onConfirm}
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('confirmAlert'))}
        />
      )}</Kept>

      <Kept slot={ui.docShare}>{(slot) => (
        <DocShareDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('docShare'))}
          docId={slot.docId}
        />
      )}</Kept>

      <Kept slot={ui.createChatMessage}>{(slot) => (
        <CreateChatMessageDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('createChatMessage'))}
        />
      )}</Kept>


      <Kept slot={ui.channelDetails}>{(slot) => (
        <ChannelDetailsSheet
          {...channelBack}
          channelId={slot.data.channelUUID}
          open={slot.isOpen}
          onOpenChange={(open) => { if (!open) dispatch(closeUI('channelDetails')) }}
        />
      )}</Kept>

      <Kept slot={ui.channelCheckIns}>{(slot) => (
        <ChannelCheckInsDialog
          channelId={slot.data.channelUUID}
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('channelCheckIns'))}
        />
      )}</Kept>

      {/* A DM's or group's details and Add people (chat A9): data names it by
          its grouping id, a DM's with kind "dm". */}
      <Kept slot={ui.editDmMember}>{(slot) => (
          <ConversationDetailsSheet
              {...chatBack}
              place={{ kind: slot.data.kind === "dm" ? "dm" : "group", id: slot.data.grpId }}
              adding={!!slot.data.adding}
              open={slot.isOpen}
              onOpenChange={(open) => { if (!open) dispatch(closeUI('editDmMember')) }}
          />
      )}</Kept>

      <Kept slot={ui.editProjectMember}>{(slot) => (
        <EditProjectMemberDialog
          projectId={slot.data.projectUUID}
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('editProjectMember'))}
        />
      )}</Kept>

      <Kept slot={ui.attachmentLightbox}>{(slot) => (
        <MediaLightboxDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('attachmentLightbox'))}
          media={slot.data.media}
          allMedia={slot.data.allMedia}
          mediaGetUrl={slot.data.mediaGetUrl}
          source={slot.data.source}
        />
      )}</Kept>

      {ui.customerRequest.isOpen && ui.customerRequest.data && (
        <AddRequestDialog data={ui.customerRequest.data} onClose={() => dispatch(closeUI('customerRequest'))} />
      )}
      {/* Only with a message named, by its kind (lib/chat/forwardSource). */}
      <Kept slot={ui.forwardMessage}>{(slot) => slot.data && (
        <ForwardMessage
          source={slot.data}
          onOpenChange={() => dispatch(closeUI('forwardMessage'))}
          open={slot.isOpen}
        />
      )}</Kept>

      <Kept slot={ui.editTeamName}>{(slot) => (
        <EditTeamNameDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('editTeamName'))}
          teamId={slot.data.teamUUID}
        />
      )}</Kept>

      <Kept slot={ui.editProjectName}>{(slot) => (
        <EditProjectNameDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('editProjectName'))}
          projectId={slot.data.projectUUID}
        />
      )}</Kept>

      {ui.recordingPlayer.isOpen && (
        <RecordingPlayerDialog onClose={() => dispatch(closeUI('recordingPlayer'))} />
      )}

      <Kept slot={ui.docUpdateTitle}>{(slot) => (
          <UpdateDocTitleDialog
              dialogOpenState={slot.isOpen}
              setOpenState={() => dispatch(closeUI('docUpdateTitle'))}
              docId={slot.data.docId}
              currentDocTitle={slot.data.title}
          />
      )}</Kept>

      <Kept slot={ui.teamMembers}>{(slot) => (
        <AdminTeamMembersDialog
          isOpen={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('teamMembers'))}
          teamId={slot.data.teamUUID}
          teamName={slot.data.teamName}
        />
      )}</Kept>

      <Kept slot={ui.addInvitation}>{(slot) => (
        <AddInvitationDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('addInvitation'))}
          onSuccess={() => {
            dispatch(closeUI('addInvitation'));
          }}
        />
      )}</Kept>

      <Kept slot={ui.createCalendarEvent}>{(slot) => (
        <CreateCalendarEventDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('createCalendarEvent'))}
        />
      )}</Kept>

      <Kept slot={ui.boardVersionHistory}>{(slot) => (
        <BoardVersionHistoryDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('boardVersionHistory'))}
          boardId={slot.data.boardId}
        />
      )}</Kept>

      <Kept slot={ui.boardShare}>{(slot) => (
        <BoardShareDialog
          dialogOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('boardShare'))}
          boardId={slot.data.boardId}
        />
      )}</Kept>

      <Kept slot={ui.boardViewers}>{(slot) => (
        <BoardViewersDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('boardViewers'))}
          boardId={slot.data.boardId}
        />
      )}</Kept>

      <Kept slot={ui.docViewers}>{(slot) => (
        <DocViewersDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('docViewers'))}
          docId={slot.data.docId}
        />
      )}</Kept>

      <Kept slot={ui.extractTasks}>{(slot) => (
        <ExtractTasksDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('extractTasks'))}
          {...slot.data}
        />
      )}</Kept>

      {/* Admin card dialogs */}
      <Kept slot={ui.webhookCreate}>{(slot) => (
        <WebhookCreateDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('webhookCreate'))}
          onSuccess={() => mutate((key) => typeof key === "string" && key.includes("/admin/webhooks"))}
        />
      )}</Kept>

      <Kept slot={ui.webhookEdit}>{(slot) => (
        <WebhookEditDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('webhookEdit'))}
          onSuccess={() => mutate((key) => typeof key === "string" && key.includes("/admin/webhooks"))}
          webhook={slot.data}
        />
      )}</Kept>

      <Kept slot={ui.webhookDelete}>{(slot) => (
        <WebhookDeleteDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('webhookDelete'))}
          onConfirm={async () => {
            const axios = (await import("@/lib/axiosInstance")).default;
            const { PostEndpointUrl } = await import("@/services/endPoints");
            try {
              await axios.delete(`${PostEndpointUrl.DeleteWebhook}/${slot.data.id}`);
              dispatch(closeUI('webhookDelete'));
              mutate((key) => typeof key === "string" && key.includes("/admin/webhooks"));
            } catch {
              dispatch(closeUI('webhookDelete'));
            }
          }}
          webhook={slot.data}
        />
      )}</Kept>

      <Kept slot={ui.githubDisconnect}>{(slot) => (
        <GitHubDisconnectDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('githubDisconnect'))}
          onConfirm={async () => {
            setGhDisconnectSubmitting(true);
            const axios = (await import("@/lib/axiosInstance")).default;
            const { PostEndpointUrl } = await import("@/services/endPoints");
            try {
              await axios.post(PostEndpointUrl.GitHubDisconnect, {});
              dispatch(closeUI('githubDisconnect'));
              mutate((key) => typeof key === "string" && key.includes("/admin/github"));
            } catch {
              // Error already toasted by axios interceptor
            } finally {
              setGhDisconnectSubmitting(false);
            }
          }}
          repoCount={slot.data?.repoCount || 0}
          isSubmitting={ghDisconnectSubmitting}
        />
      )}</Kept>

      <Kept slot={ui.githubUnlink}>{(slot) => (
        <GitHubUnlinkDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('githubUnlink'))}
          onConfirm={async () => {
            setGhUnlinkSubmitting(true);
            const axios = (await import("@/lib/axiosInstance")).default;
            const { PostEndpointUrl } = await import("@/services/endPoints");
            try {
              await axios.delete(`${PostEndpointUrl.GitHubUnlinkRepo}/${slot.data.id}`);
              dispatch(closeUI('githubUnlink'));
              mutate((key) => typeof key === "string" && key.includes("/admin/github"));
            } catch {
              // Error already toasted by axios interceptor
            } finally {
              setGhUnlinkSubmitting(false);
            }
          }}
          link={slot.data}
          isSubmitting={ghUnlinkSubmitting}
        />
      )}</Kept>

      <Kept slot={ui.archiveEditPolicy}>{(slot) => (
        <ArchiveEditPolicyDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('archiveEditPolicy'))}
          onSuccess={() => mutate((key) => typeof key === "string" && key.includes("/admin/archive/policies"))}
          policy={slot.data}
        />
      )}</Kept>

      <Kept slot={ui.archiveRunJob}>{(slot) => (
        <ArchiveRunJobDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('archiveRunJob'))}
          onConfirm={async () => {
            const { default: axios, OWN_ERRORS } = await import("@/lib/axiosInstance");
            const { PostEndpointUrl } = await import("@/services/endPoints");
            const entityType = slot.data.entityType;
            // The dialog says a refusal in place, so the global toast stays quiet.
            await axios.post(`${PostEndpointUrl.RunArchiveJob}/${entityType}`, undefined, OWN_ERRORS);
            dispatch(closeUI('archiveRunJob'));
            mutate((key) => typeof key === "string" && key.includes("/admin/archive/jobs"));
          }}
          entityLabel={slot.data.entityLabel}
          entityType={slot.data.entityType}
        />
      )}</Kept>

      <Kept slot={ui.archiveRestore}>{(slot) => (
        <ArchiveRestoreDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('archiveRestore'))}
          onSuccess={() => {
            mutate((key) => typeof key === "string" && key.includes("/admin/archive/policies"));
            mutate((key) => typeof key === "string" && key.includes("/admin/archive/jobs"));
          }}
        />
      )}</Kept>

      {ui.askApproval.isOpen && (
        <AskApprovalSheet taskUUID={ui.askApproval.data.taskId} onClose={() => dispatch(closeUI('askApproval'))} />
      )}

      <Kept slot={ui.githubLinkTask}>{(slot) => (
        <GitHubIssueSearchDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('githubLinkTask'))}
          onSuccess={() => {
            dispatch(closeUI('githubLinkTask'))
            mutate((key) => typeof key === "string" && key.includes("/task/info/"))
            mutate((key) => typeof key === "string" && key.includes("/task/github-activity/"))
          }}
          taskId={slot.data.taskId}
        />
      )}</Kept>

      <Kept slot={ui.githubBulkLinkTask}>{(slot) => (
        <GitHubIssueSearchDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('githubBulkLinkTask'))}
          onSuccess={() => {
            dispatch(closeUI('githubBulkLinkTask'))
            mutate((key) => typeof key === "string" && (
              key.includes("/task/info/") ||
              key.includes("/task/github-activity/") ||
              key.includes("/project/taskList")
            ))
          }}
          taskIds={slot.data.taskIds}
        />
      )}</Kept>

      <Kept slot={ui.createBranch}>{(slot) => (
        <CreateBranchDialog
          open={slot.isOpen}
          onOpenChange={() => dispatch(closeUI('createBranch'))}
          onSuccess={() => {
            dispatch(closeUI('createBranch'))
            mutate((key) => typeof key === "string" && key.includes("/task/info/"))
            mutate((key) => typeof key === "string" && key.includes("/task/github-activity/"))
          }}
          taskId={slot.data.taskId}
          taskName={slot.data.taskName}
        />
      )}</Kept>

      {/* Drawers */}

      <Kept slot={ui.orgProfileDrawer}>{(slot) => (
        <OrgDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('orgProfileDrawer'))}
        />
      )}</Kept>

      <Kept slot={ui.taskOptionDrawer}>{(slot) => (
        <TaskDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('taskOptionDrawer'))}
          taskId={slot.data.taskId}
        />
      )}</Kept>

      <Kept slot={ui.userProfileDrawer}>{(slot) => (
        <UserProfileDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('userProfileDrawer'))}
        />
      )}</Kept>

      <Kept slot={ui.channelOptionsDrawer}>{(slot) => (
        <ChannelOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('channelOptionsDrawer'))}
          channelId={slot.data.channelUUID}
        />
      )}</Kept>

      <Kept slot={ui.chatOptionsDrawer}>{(slot) => (
        <ChatOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('chatOptionsDrawer'))}
          chatId={slot.data.chatUUID}
        />
      )}</Kept>

      <Kept slot={ui.groupChatOptionsDrawer}>{(slot) => (
        <GroupChatOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('groupChatOptionsDrawer'))}
          grpId={slot.data.grpId}
        />
      )}</Kept>

      <Kept slot={ui.docOptionsDrawer}>{(slot) => (
        <DocOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('docOptionsDrawer'))}
          docId={slot.data.docId}
          isOwner={slot.data.isOwner}
        />
      )}</Kept>

      <Kept slot={ui.reactionPickerDrawer}>{(slot) => (
        <EmojiPickerDrawer
          reactionDrawerOpenState={slot.isOpen}
          setReactionDrawerOpenState={() => dispatch(closeUI('reactionPickerDrawer'))}
          showCustomReactions={slot.data.showCustomReactions}
          customFrom={axiosInstance.get}
          onReactionSelect={slot.data.onReactionSelect}
        />
      )}</Kept>

      <Kept slot={ui.taskFilterDrawer}>{(slot) => (
        <TaskFilterDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('taskFilterDrawer'))}
        />
      )}</Kept>

      <Kept slot={ui.projectTaskFilterDrawer}>{(slot) => (
        <ProjectTaskFilterDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('projectTaskFilterDrawer'))}
          projectId={slot.data.projectUUID}
        />
      )}</Kept>

      <Kept slot={ui.teamOptionDrawer}>{(slot) => (
        <TeamOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('teamOptionDrawer'))}
          teamId={slot.data.teamId}
          teamName={slot.data.teamName}
        />
      )}</Kept>

      <Kept slot={ui.myTaskOptionsDrawer}>{(slot) => (
        <MyTaskOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('myTaskOptionsDrawer'))}
        />
      )}</Kept>

      <Kept slot={ui.calendarOptionsDrawer}>{(slot) => (
        <CalendarOptionsDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('calendarOptionsDrawer'))}
        />
      )}</Kept>

      {/* Long Press Drawers */}
      <Kept slot={ui.channelMessageLongPress}>{(slot) => (
        <ChannelMessageLongPressDrawer
          drawerOpenState={slot.isOpen}
          preview={slot.data.preview}
          setOpenState={() => dispatch(closeUI('channelMessageLongPress'))}
          makeTask={slot.data.makeTask}
          onAddEmoji={slot.data.onAddReaction}
          channelUUID={slot.data.channelUUID}
          postUUID={slot.data.postUUID}
          editMessage={slot.data.editMessage}
          deleteMessage={slot.data.deleteMessage}
          isAdmin={slot.data.isAdmin}
          isOwner={slot.data.isOwner}
          handleEmojiClick={slot.data.handleEmojiClick}
          onReply={slot.data.onReply}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          messageText={slot.data.messageText}
        />
      )}</Kept>

      <Kept slot={ui.chatMessageLongPress}>{(slot) => (
        <ChatMessageLongPressDrawer
          drawerOpenState={slot.isOpen}
          preview={slot.data.preview}
          setOpenState={() => dispatch(closeUI('chatMessageLongPress'))}
          makeTask={slot.data.makeTask}
          onAddEmoji={slot.data.onAddReaction}
          otherUserUUID={slot.data.otherUserUUID}
          chatUUID={slot.data.chatUUID}
          editMessage={slot.data.editMessage}
          deleteMessage={slot.data.deleteMessage}
          isAdmin={slot.data.isAdmin}
          isOwner={slot.data.isOwner}
          handleEmojiClick={slot.data.handleEmojiClick}
          onReply={slot.data.onReply}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          messageText={slot.data.messageText}
        />
      )}</Kept>

      <Kept slot={ui.groupChatMessageLongPress}>{(slot) => (
        <GroupChatMessageLongPressDrawer
          drawerOpenState={slot.isOpen}
          preview={slot.data.preview}
          setOpenState={() => dispatch(closeUI('groupChatMessageLongPress'))}
          makeTask={slot.data.makeTask}
          onAddEmoji={slot.data.onAddReaction}
          grpId={slot.data.grpId}
          chatUUID={slot.data.chatUUID}
          editMessage={slot.data.editMessage}
          deleteMessage={slot.data.deleteMessage}
          isAdmin={slot.data.isAdmin}
          isOwner={slot.data.isOwner}
          handleEmojiClick={slot.data.handleEmojiClick}
          onReply={slot.data.onReply}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          messageText={slot.data.messageText}
        />
      )}</Kept>

      <Kept slot={ui.postMessageLongPress}>{(slot) => (
        <PostMessageLongPressDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('postMessageLongPress'))}
          makeTask={slot.data.makeTask}
          onAddEmoji={slot.data.onAddReaction}
          channelUUID={slot.data.channelUUID}
          postUUID={slot.data.postUUID}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          deleteMessage={slot.data.deleteMessage}
          editMessage={slot.data.editMessage}
          handleEmojiClick={slot.data.handleEmojiClick}
          isOwner={slot.data.isOwner}
          isAdmin={slot.data.isAdmin}
        />
      )}</Kept>

      <Kept slot={ui.dmChatMessageLongPress}>{(slot) => (
        <DmChatMessageLongPressDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('dmChatMessageLongPress'))}
          makeTask={slot.data.makeTask}
          onAddEmoji={slot.data.onAddReaction}
          otherUserUUID={slot.data.chatUUID}
          chatUUID={slot.data.chatMessageUUID}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          deleteMessage={slot.data.deleteMessage}
          editMessage={slot.data.editMessage}
          handleEmojiClick={slot.data.handleEmojiClick}
          isOwner={slot.data.isOwner}
          isAdmin={slot.data.isAdmin}
        />
      )}</Kept>

      <Kept slot={ui.dmGroupChatMessageLongPress}>{(slot) => (
        <DmGroupChatMessageLongPressDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('dmGroupChatMessageLongPress'))}
          makeTask={slot.data.makeTask}
          onAddEmoji={slot.data.onAddReaction}
          grpId={slot.data.grpId}
          chatUUID={slot.data.chatMessageUUID}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          deleteMessage={slot.data.deleteMessage}
          editMessage={slot.data.editMessage}
          handleEmojiClick={slot.data.handleEmojiClick}
          isOwner={slot.data.isOwner}
          isAdmin={slot.data.isAdmin}
        />
      )}</Kept>

      <Kept slot={ui.postCommentLongPress}>{(slot) => (
        <PostCommentLongPressDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('postCommentLongPress'))}
          onAddEmoji={slot.data.onAddReaction}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          editMessage={slot.data.editMessage}
          deleteMessage={slot.data.deleteMessage}
          handleEmojiClick={slot.data.handleEmojiClick}
          isOwner={slot.data.isOwner}
          isAdmin={slot.data.isAdmin}
        />
      )}</Kept>

      <Kept slot={ui.dmChatCommentLongPress}>{(slot) => (
        <DmChatCommentLongPressDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('dmChatCommentLongPress'))}
          onAddEmoji={slot.data.onAddReaction}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          deleteMessage={slot.data.deleteMessage}
          editMessage={slot.data.editMessage}
          handleEmojiClick={slot.data.handleEmojiClick}
        />
      )}</Kept>

      <Kept slot={ui.docCommentLongPress}>{(slot) => (
        <DocCommentLongPressDrawer
          drawerOpenState={slot.isOpen}
          setOpenState={() => dispatch(closeUI('docCommentLongPress'))}
          onAddEmoji={slot.data.onAddReaction}
          copyTextToClipboard={slot.data.copyTextToClipboard}
          deleteMessage={slot.data.deleteMessage}
          editMessage={slot.data.editMessage}
          handleEmojiClick={slot.data.handleEmojiClick}
          isOwner={slot.data.isOwner}
        />
      )}</Kept>

      <Kept slot={ui.projectLongPress}>{(slot) => (
          <ProjectLongPressDrawer
              drawerOpenState={slot.isOpen}
              setOpenState={() => dispatch(closeUI('projectLongPress'))}
              isAdmin={slot.data.isAdmin}
              isDeleted={slot.data.isDeleted}
              projectId={slot.data.projectId}
              teamId={slot.data.teamId}
              isMember={slot.data.isMember}
          />
      )}</Kept>

    </>
  );
}
