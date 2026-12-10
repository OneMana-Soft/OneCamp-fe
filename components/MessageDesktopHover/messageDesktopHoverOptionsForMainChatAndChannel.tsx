"use client";

import type { AddOnAction } from "@/lib/addOns/core";
import { memo, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useDispatch } from "react-redux";

import { Button } from "@/components/ui/button";
import { MessageSquareText } from "@/lib/icons";
import { cn } from "@/lib/utils/helpers/cn";
import { ACTION_TIP } from "@/components/MessageDesktopHover/actionTip";

import MessageDesktopDropdown, { primeMoreMenu } from "@/components/MessageDesktopHover/MessageDesktopDropdown";

// The lists that hold these toolbars prime the More menu through here, an import they have already (no new edge).
export { primeMoreMenu };
import { FollowMenuItem } from "@/components/conversation/FollowMenuItem";
import { PinMenuItem, usePinRow } from "@/components/conversation/pins/PinMenuItem";
import type { MarkUnreadMenuItem } from "@/components/conversation/desktopUnread";
import { AddReactionTrigger } from "@/components/reactionPicker/AddReactionTrigger";
import { SaveForLaterButton } from "@/components/later/SaveForLater";
import { THREAD_WORD, type MessageActionId } from "@/lib/conversation/messageActions";
import { messageLink } from "@/lib/utils/later";
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText";
import { makeTaskAction } from "@/lib/task/makeTaskAction";
import { RequestTask } from "@/lib/customers/source";
import { useIsMember } from "@/hooks/useIsMember";
import { noteReaction, quickReactions, readRecentReactions, type QuickReaction } from "@/lib/chat/recentReactions";

import { openUI } from "@/store/slice/uiSlice";
import { openRightPanel } from "@/store/slice/desktopRightPanelSlice";
import { useAIAvailable } from "@/hooks/useClientConfig";
import { removeHtmlTags } from "@/lib/utils/removeHtmlTags";
import { DropdownMenuItem, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import { Spark } from "@/components/ui/graphics/motifs";
import { lazyPiece } from "@/lib/lazy/lazyPiece";
import type { ForwardSource } from "@/lib/chat/forwardSource";

// Only Save to memory's kinds are a chunk; its row draws with More (memoryRowPlace.test).
const loadKinds = () => import("@/components/ai/saveToMemoryKinds");
const SaveToMemoryKinds = lazyPiece(loadKinds);

/** No Mark unread row: the rule where the list hands none. */
const noRow = () => null;

interface MessageDesktopHoverOptionProps {
    setIsDropdownOpen: (open: boolean) => void;
    chatUUID?: string;
    groupUUID?: string;
    chatGrpID?: string;
    chatMessageID?: string;
    channelUUID?: string;
    postUUID?: string;
    /** A reply in a thread: what Save to memory records. */
    commentUUID?: string;
    /** Mark unread's row, where its host offers it (desktopUnread); task and doc comments have none. */
    unreadItem?: typeof MarkUnreadMenuItem;
    messageText?: string;
    /** Who wrote it, shown beside the message in Later. */
    authorName?: string;
    /** Arms the composer to reply to this message, quoting it. */
    onReply?: () => void;
    // What an edition adds to the message's More menu (lib/addOns).
    addOns?: AddOnAction[];
    setEmojiPopupState?: (open: boolean) => void;
    editMessage: () => void;
    deleteMessage: () => void;
    isAdmin?: boolean;
    isOwner: boolean;
    onReactionSelect: (id: string) => void;
    /** Whether the reader may react here (the server says); the reactions give way when not. */
    canReact?: boolean;
    /**
     * A reply inside a thread: there is no thread to open from it, and Reply
     * in thread gives way. The same toolbar otherwise, list and panel alike.
     */
    inThread?: boolean;
}

/** The toolbar's quick reactions until you have used three of your own (lib/chat/recentReactions). */
const QUICK_REACTIONS: ReadonlyArray<QuickReaction> = [
    { id: "white_check_mark", native: "✅", label: "Mark as done" },
    { id: "eyes", native: "👀", label: "Take a look" },
    { id: "raised_hands", native: "🙌", label: "Nice work" },
];

/** The toolbar's buttons (design v3 chat, C19): 26px at r7, icons 16px in ink-3. */
export const TOOL_BUTTON =
    "size-[26px] rounded-[7px] p-0 text-ink-3 hover:bg-press hover:text-ink data-[state=open]:bg-press data-[state=open]:text-ink [&_svg]:size-4 [&_svg]:text-current focus-visible:outline-offset-[-2px]";

// A toolbar that appears as the pointer moves from one message to the next
// does not play its entrance again: one that blinks at every row while the
// eye scans down the conversation is noise (Campfire waits 150 ms for the
// same reason). It enters once, when the pointer arrives from outside.
let toolbarsShown = 0;
let lastToolbarHidden = -Infinity;
const RESHOW_MS = 300;

interface HoverIconButtonProps {
    label: string;
    onClick: () => void;
    children: ReactNode;
    /** The registered action it is, for the message keys. */
    action?: MessageActionId;
}

// Labelled by a CSS tip (actionTip.ts), not a Radix tooltip: the toolbar is
// built on every hover, and the tooltips were most of what that cost.
const HoverIconButton = ({ action, label, onClick, children }: HoverIconButtonProps) => (
    <Button type="button" variant="ghost" size="icon" data-action={action} aria-label={label} data-tip={label} onClick={onClick} className={cn(TOOL_BUTTON, ACTION_TIP)}>
        {children}
    </Button>
);

const MessageDesktopHoverOptionsForMainChatAndChannelComponent = ({
    groupUUID,
    chatGrpID,
    isOwner,
    isAdmin,
    setEmojiPopupState,
    setIsDropdownOpen,
    channelUUID,
    chatUUID,
    postUUID,
    messageText,
    authorName,
    deleteMessage,
    editMessage,
    onReply,
    addOns,
    onReactionSelect,
    chatMessageID,
    commentUUID,
    unreadItem: UnreadItem,
    inThread = false,
    canReact = true,
}: MessageDesktopHoverOptionProps) => {
    const dispatch = useDispatch();
    // Decided once, as it mounts: arriving from outside, or from the row above.
    const [enters] = useState(
        () => toolbarsShown === 0 && (typeof performance === "undefined" || performance.now() - lastToolbarHidden > RESHOW_MS),
    );
    // Your three most recent reactions, read as the toolbar appears (MC-77).
    const [quick] = useState(() => quickReactions(readRecentReactions(), QUICK_REACTIONS, 3));
    const react = useCallback(
        (reaction: QuickReaction) => {
            noteReaction(reaction);
            onReactionSelect(reaction.id);
        },
        [onReactionSelect],
    );
    useEffect(() => {
        toolbarsShown += 1;
        return () => {
            toolbarsShown -= 1;
            lastToolbarHidden = performance.now();
        };
    }, []);

    const handleOpenThread = useCallback(() => {
        dispatch(
            openRightPanel({
                taskUUID: "",
                docUUID: "",
                chatMessageUUID: chatMessageID ?? "",
                postUUID: postUUID ?? "",
                channelUUID: channelUUID ?? "",
                chatUUID: chatUUID ?? "",
                groupUUID: groupUUID ?? "",
            }),
        );
    }, [dispatch, chatMessageID, postUUID, channelUUID, chatUUID, groupUUID]);

    // The message Forward carries, by its kind (lib/chat/forwardSource): a
    // channel's post, a group's message or a direct message's. None, no row.
    const forwardSource = useMemo<ForwardSource | null>(() =>
        channelUUID && postUUID ? { kind: "channel", channelUUID, postUUID }
        : chatMessageID ? { kind: groupUUID ? "group" : "dm", messageId: chatMessageID }
        : null, [channelUUID, postUUID, chatMessageID, groupUUID]);
    const handleForward = useCallback(() => {
        if (forwardSource) dispatch(openUI({ key: "forwardMessage", data: forwardSource }));
    }, [dispatch, forwardSource]);

    // Save for later opens the message in its thread, where it is shown in full.
    const laterLink = messageLink({ channelUUID, postUUID, chatUUID, groupUUID, chatMessageID });

    // Make a task: the form opens drafted from this message, the task links
    // back to it, and a reply under it links to the task.
    const handleMakeTask = useCallback(() => {
        const action = makeTaskAction(
            { html: messageText, authorName, channelUUID, postUUID, chatUUID, groupUUID, chatMessageID },
            window.location.origin,
        );
        if (action) dispatch(action);
    }, [dispatch, messageText, authorName, channelUUID, postUUID, chatUUID, groupUUID, chatMessageID]);
    const onMakeTask = laterLink ? handleMakeTask : undefined;

    // Add as a request (linear-25): a member quotes what a customer asked, from a message or a comment, onto a
    // task (the task a comment is on, inside its panel). Guests never see the row; the server refuses them anyway.
    const member = useIsMember();
    const onTask = useContext(RequestTask);
    // The dialog quotes the text and makes the source of the ids (lib/customers/requests), in its own chunk.
    const handleAddRequest = useCallback(() => {
        dispatch(openUI({ key: "customerRequest", data: { html: messageText, message: { postUUID, chatMessageID, commentUUID, link: laterLink }, task: onTask } }));
    }, [dispatch, postUUID, chatMessageID, commentUUID, laterLink, messageText, onTask]);
    const onAddRequest = member && (commentUUID || postUUID || chatMessageID) ? handleAddRequest : undefined;

    const laterID = postUUID || chatMessageID;
    // Pin and Mark unread are handed to More only where their rows draw (the rows' own rules), so their keys,
    // P and U, open nothing where the menu has no row (slack-11 H4). Mark unread's rule comes with the row its
    // list hands (a list's own for its life, so the same hook every render); task and doc comments hand none.
    const unreadID = laterID || commentUUID;
    const canPin = !!usePinRow(laterID);
    const useUnreadRow: (messageId?: string) => unknown = UnreadItem?.useRow ?? noRow;
    const canUnread = !!useUnreadRow(unreadID);
    const laterTarget = laterLink && laterID
        ? {
            itemType: (postUUID ? "post" : "chat") as "post" | "chat",
            itemId: laterID,
            link: laterLink,
            title: htmlToPreviewText(messageText) || "A message",
            context: authorName ? `From ${authorName}` : undefined,
        }
        : null;

    // Save to memory: channel posts, group chats and DMs, for a message with words.
    const ai = useAIAvailable();
    const memorySource = !ai || !removeHtmlTags(messageText).trim() ? null
        : channelUUID && commentUUID ? { channelUUID, sourceType: "comment", sourceUUID: commentUUID }
        : channelUUID && postUUID ? { channelUUID, sourceType: "post", sourceUUID: postUUID }
        : (groupUUID || chatGrpID) && chatMessageID ? { chatGrpID: groupUUID || chatGrpID, sourceType: "chat", sourceUUID: chatMessageID }
        : null;
    const memorySlot = memorySource ? (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger onPointerEnter={() => void loadKinds()} onFocus={() => void loadKinds()}>
                <Spark size={14} className="text-agent" /> Save to memory
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="pop-surface w-60 p-1">
                <Suspense fallback={<DropdownMenuItem disabled>Loading…</DropdownMenuItem>}>
                    <SaveToMemoryKinds messageText={messageText} {...memorySource} />
                </Suspense>
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    ) : null;

    return (
        // A floating toolbar on the pop surface (design v3 chat, C19): r10 at
        // e3 with 3px of padding, six slots. It overlaps the row's top edge.
        // It fades in (120 ms) when the pointer arrives from outside, not
        // row to row, and never moves: a click lands where it rests.
        <div
            role="toolbar"
            aria-label="Message actions"
            data-message-toolbar=""
            className={cn("pop-surface flex items-center gap-px rounded-[10px] p-[3px]", enters && "animate-toolbar-in")}
        >
            {canReact && quick.map((reaction) => (
                <Button
                    key={reaction.id}
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`React with ${reaction.label}`}
                    data-tip={reaction.label}
                    onClick={() => react(reaction)}
                    className={cn(TOOL_BUTTON, "group/emoji text-base leading-none", ACTION_TIP)}
                >
                    <span aria-hidden="true" className="inline-block text-base transition-transform duration-[140ms] ease-out group-hover/emoji:scale-[1.15]">{reaction.native}</span>
                </Button>
            ))}

            {canReact && <>
            <span aria-hidden="true" className="mx-[3px] h-4 w-px bg-line" />

            <span data-action="react" className="contents">
                <AddReactionTrigger
                    onReactionSelect={onReactionSelect}
                    showCustomReactions
                    setPopupState={setEmojiPopupState}
                    className={TOOL_BUTTON}
                />
            </span>
            </>}

            {!inThread && (
                <HoverIconButton action="thread" label={THREAD_WORD} onClick={handleOpenThread}>
                    <MessageSquareText aria-hidden="true" />
                </HoverIconButton>
            )}

            {laterTarget && (
                <span data-action="save" className="contents">
                    <SaveForLaterButton target={laterTarget} onOpenChange={setIsDropdownOpen} className={TOOL_BUTTON} />
                </span>
            )}

            <MessageDesktopDropdown
                isAdmin={isAdmin}
                isOwner={isOwner}
                setIsDropdownOpen={setIsDropdownOpen}
                deleteMessage={deleteMessage}
                editMessage={editMessage}
                followSlot={laterID ? <FollowMenuItem root={laterID} /> : undefined}
                onMakeTask={onMakeTask}
                onAddRequest={onAddRequest}
                onReply={onReply}
                onForward={forwardSource ? handleForward : undefined}
                addOns={addOns}
                link={laterLink || undefined}
                laterTarget={laterTarget}
                messageText={messageText}
                memorySlot={memorySlot}
                pinSlot={canPin ? <PinMenuItem messageId={laterID} /> : undefined}
                unreadSlot={UnreadItem && canUnread ? <UnreadItem messageId={unreadID} /> : undefined}
                triggerClassName={TOOL_BUTTON}
            />
        </div>
    );
};

export const MessageDesktopHoverOptionsForMainChatAndChannel = memo(
    MessageDesktopHoverOptionsForMainChatAndChannelComponent,
);
