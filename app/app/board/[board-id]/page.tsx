"use client";

import { displayNameOf } from "@/lib/personName"
import * as React from "react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useMedia } from "@/context/MediaQueryContext";
import { PHONE_FOOTER, SCROLL_BACK, useExcalidrawParts, useExcalidrawPhoneUI } from "@/components/board/excalidrawPart";
import { cn } from "@/lib/utils/helpers/cn";
import { fromFoot, useRootPlaceOf } from "@/components/livekit/rootPlace";
import { useFetch, useFetchOnlyOnce } from "@/hooks/useFetch";
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints";
import { BoardsPost } from "@/services/endpoints/boards";
import { UserProfileInterface } from "@/types/user";
import { BoardInfoResponse } from "@/types/board";
import { useCollaborationProvider } from "@/hooks/useCollaborationProvider";
import { warmCollabToken } from "@/lib/collabToken";
import { focusHandOff } from "@/lib/ui/focusHandOff";
import { usePost } from "@/hooks/usePost";
import { useRecordView } from "@/hooks/useRecordView";
import { useAIAvailable } from "@/hooks/useClientConfig";
import { toast } from "@/hooks/use-toast";
import { authedStreamFetch } from "@/lib/utils/streamFetch";
import { once } from "@/lib/lazy/once";
import type { AiModelClient } from "@/components/ai/AiModelPicker";
import type { BoardAIHands } from "@/components/board/boardUIStudio";
import { generateColorFromUUID } from "@/lib/utils/generateColorFromUUID";
import { Loader2, Share2, Ellipsis, Trash, MessageCircle, History, Eye, WifiOff, Sparkles, LayoutGrid, Search, HelpCircle, Download, Upload, Library, Layers, Plus, LayoutTemplate, Filter, ListTodo, Code, ShieldCheck, Network, Star } from "@/lib/icons";
import { Button } from "@/components/ui/button";
import { LoadFailureState } from "@/components/ui/load-failure-state";
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance";
import { ActiveUsersBar } from "@/components/docEditor/ActiveUsersBar";
import { DocBusContext } from "@/components/docEditor/registry/docBusContext";
import { boardBusOf } from "@/lib/board/hereBus";
import { saveDotCopy } from "@/components/docEditor/SaveDot";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { useDispatch, useSelector } from "react-redux";
import type { RootState } from "@/store/store";
import { appMutate } from "@/lib/swrMutate";
import { recentPlacesKey } from "@/lib/nav/placeRows";
import { updateUserBoardTitle, removeUserBoard } from "@/store/slice/userSlice";
import { openUI } from "@/store/slice/uiSlice";
import { app_board_path } from "@/types/paths";
import BoardCanvas from "@/components/board/boardCanvas";
import { useBoardTheme } from "@/components/board/useBoardTheme";
import { BoardTitleCluster, ChromeCluster, ClusterButton, ClusterDivider, boardSaveState, useDrawingFade } from "@/components/board/boardChrome";
import { BoardCameraItems } from "@/components/board/boardCameraItems";
import { useBoardGrid, useBoardSnap, useBoardStyle } from "@/components/board/boardStyle";
import { setCursorsHidden, useCursorsHidden } from "@/lib/board/cursorsHidden";
import type { BoardCommand } from "@/components/board/boardWorkbench";
import type BoardFacilitationPart from "@/components/board/boardFacilitation";
import { lazyPart } from "@/lib/lazy/lazyPart";
import { lazyPiece } from "@/lib/lazy/lazyPiece";
import { lazyDialog } from "@/lib/lazy/lazyDialog";
import type { BoardAIPanelProps } from "@/components/board/boardAIPanel";
import { apiErrorStatus, refusalReason } from "@/lib/utils/apiError";
import { FacilitationFailed } from "@/components/board/facilitationDock";
import { MemberBoardComments } from "@/components/board/boardCommentWrites";
import { boardRoles } from "@/lib/board/boardRoles";
import { LinkedFromSection } from "@/components/entityLink/LinkedFromSection";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import WithAddWorkReads from "@/components/board/addWorkReads";
import WithFrameNotes from "@/components/board/frameNotesReads";
import { useLabelling } from "@/components/labels/labelData";
import { NoLabelsYet } from "@/components/labels/noLabels";
import { NoBoardCallsYet } from "@/components/board/noBoardCalls";

// In the cluster, and in a phone's menu.
const TOOLS = [
  ["templates", "Templates", LayoutGrid],
  ["frames", "Frames", Layers],
  ["mindMap", "Mind map", Network],
  ["addWork", "Add from OneCamp", ListTodo],
  ["code", "Code block", Code],
] as const;

// "board:" namespace prefix shared with the collaboration service so a single
// Hocuspocus server routes board vs doc documents to the right backend.
const BOARD_DOC_PREFIX = "board:";

const recentBoards = () => void appMutate(recentPlacesKey("board"));

// The board's tools (templates, the sticky tool, the notes bar, frames), in a
// chunk loaded after the canvas paints: the route's first load stays the
// canvas and its chrome.
const BoardWorkbench = dynamic(() => import("@/components/board/boardWorkbench"), { ssr: false });
// A phone's board draws no save dot: the app's notice says what it would, as a
// doc's does (V-45: V-21's DocSaveNotice), loaded only where it's drawn.
const DocSaveNotice = dynamic(() => import("@/components/docEditor/DocSaveNotice").then((m) => m.DocSaveNotice), { ssr: false });
// Timer, dot voting and follow-the-presenter draw over the canvas, so never before Excalidraw is up: a
// chunk of its own (lib/lazy), fetched as the page opens, and kept out of the route's first load. When it
// can't come, its dock says so (FacilitationFailed: to an editor at once, to a viewer once something is on).
const facilitation = lazyPart<React.ComponentProps<typeof BoardFacilitationPart>>(() => import("@/components/board/boardFacilitation").then((m) => m.default), {
  failed: FacilitationFailed,
});
// React and raise a hand (miro-24), for everyone on the board: the button and its tray in a chunk of their own, in a
// room of the button's size while it comes; what they do comes with the board's tools (components/board/boardSignals).
const BoardReact = lazyPiece(() => import("@/components/board/boardReact"));
const BoardLabel = lazyPiece(() => import("@/components/labels/boardLabel")); // miro-44 L
// The calls that showed the board (miro-27), a chunk of their own.
const BoardCall = lazyPiece(() => import("@/components/board/boardCall"));
// Ask AI's panel (AI generation, edit access only), a chunk of its own (V-1254): fetched from its opener's pointer or
// focus, drawn from its first open on (so what was typed stays), and a toast when its code can't come.
const BoardAIPanel = lazyDialog<BoardAIPanelProps & Required<Pick<BoardAIPanelProps, "open" | "onOpenChange">>>(
  () => import("@/components/board/boardAIPanel").then((m) => m.default),
  "the AI panel",
);

// What Ask AI's panel asks the server with beyond the page's own (V-1254): the panel is a chunk that reaches no shared
// core, so the page hands it its post, the toast and the stream, which its first load holds (the stream keeps
// backendFetch here, where the board's other chunks find it), and the member's model choice, whose client (the AI
// settings' whole service) is fetched with the picker's first read.
const appModels = once(() => import("@/components/ai/aiModelClient").then((m) => m.aiModelClient));
const AI_MODELS: AiModelClient = {
  models: () => appModels().then((c) => c.models()),
  choose: (id) => appModels().then((c) => c.choose(id)),
  failed: (error) => void appModels().then((c) => c.failed(error)),
};

// Ask AI wears the agent's colour, open or not: brand is for actions.
const AI_BUTTON = (open: boolean) =>
  open ? "bg-agent-muted text-agent-ink hover:bg-agent-muted hover:text-agent-ink" : "text-agent hover:text-agent";

// How the AI panel reads a refusal: the app's one reading (its chunk reaches no shared core, so the page hands it).
const AI_REFUSAL = { status: apiErrorStatus, reason: refusalReason };

export default function BoardPage() {
  const params = useParams();
  const boardId = params?.["board-id"] as string;
  const dispatch = useDispatch();
  const router = useRouter();
  const { isMobile } = useMedia();
  const canvasTheme = useBoardTheme();

  const userProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile);
  // The board's own bus for its presence stack: Here now's Jump to and Follow (components/board/boardHereNow).
  const hereBus = React.useMemo(() => boardBusOf(boardId), [boardId]);
  // Who's here, as the facilitation bar and the notes bar's Vote name them.
  const me = React.useMemo(() => {
    const p = userProfile.data?.data;
    return p ? { id: p.user_uuid, name: displayNameOf(p) || "Someone" } : undefined;
  }, [userProfile.data]);
  // The page says what went wrong itself (gone, or Try again), so no toast.
  const { data: boardInfoHelper, isLoading: isBoardLoading, isError: boardError, mutate: reloadBoard } = useFetch<BoardInfoResponse>(
    boardId ? `${GetEndpointUrl.GetBoardInfo}/${boardId}` : "",
    undefined,
    undefined,
    OWN_ERRORS,
  );
  const boardInfo = boardInfoHelper?.data;
  const { makeRequest: updateBoard } = usePost();
  const { makeRequest: deleteBoardRequest } = usePost();
  const aiPost = usePost();
  // Draft tasks opens the shared approve list (ExtractTasksDialog, mounted by UnifiedUIManager) on the themes' words.
  const aiHands = React.useMemo<BoardAIHands>(
    () => ({
      post: aiPost,
      toast,
      stream: authedStreamFetch,
      models: AI_MODELS,
      draftTasks: (text: string) => dispatch(openUI({ key: "extractTasks", data: { sourceType: "board", sourceId: boardId, text, owners: true } })),
      refusal: AI_REFUSAL,
    }),
    [aiPost, dispatch, boardId],
  );

  // Its owner deletes it; editors draw; a commenter comments (miro-32).
  const { owner: isOwner, edit: hasEditAccess, comment: canComment } = boardRoles(boardInfo, userProfile.data?.data?.user_uuid);

  // Anyone who can open the board joins the live session; viewers are read-only.
  const collaborationConfig = React.useMemo(() => {
    if (!boardId || !userProfile.data?.data) return undefined;
    return {
      enabled: true,
      documentId: `${BOARD_DOC_PREFIX}${boardId}`,
      username:
        displayNameOf(userProfile.data.data) || "Anonymous",
      userId: userProfile.data.data.user_uuid,
      color: generateColorFromUUID(userProfile.data?.data?.user_uuid || "default"),
      profileKey: userProfile.data.data.user_profile_object_key,
    };
  }, [boardId, userProfile.data?.data]);

  // Ask for the collaboration token while the board's details load, so the
  // websocket finds it ready instead of waiting another round trip.
  React.useEffect(() => { warmCollabToken() }, []);
  React.useEffect(() => { void facilitation.warm() }, []);
  const { provider, status: collabStatus, synced, awarenessUsers } =
    useCollaborationProvider(collaborationConfig);

  // Excalidraw imperative API, lifted so the AI panel can append generated
  // elements to the live scene.
  const [excalApi, setExcalApi] = React.useState<ExcalidrawImperativeAPI | null>(null);
  const [commentMode, setCommentMode] = React.useState(false);
  const [aiOpen, setAiOpen] = React.useState(false);
  // One opener for both clusters: isMobile picks the cluster (the layout); BoardAIPanel's
  // useSheetMode alone decides whether the composer is a sheet.
  const toggleAi = React.useCallback(() => setAiOpen((o) => !o), []);
  // Ask AI's openers show where AI is on (V-1341): the model picker's own gate (withAI), so no click can only fail.
  const aiOn = useAIAvailable();
  // The grid is the board's, for everyone (miro-02 1); those who can edit set it.
  const [gridOn, setGrid] = useBoardGrid(excalApi, provider ?? null, synced, hasEditAccess);
  // Snapping to shapes and equal gaps is each person's, on until they turn it off (miro-02 3).
  const [snapOn, setSnap] = useBoardSnap(excalApi);
  const [showResolved, setShowResolved] = React.useState(false);
  // Everyone else's cursor, on this screen only (miro-20 1); Alt+P too, on a computer (components/board/boardLive).
  const cursorsHidden = useCursorsHidden();
  // The wrapper as state, not a ref: the page draws its loading state first,
  // so the wrapper comes after the first render, and what watches it (the
  // footer's place, the drawing fade) starts once it's there.
  const [wrap, setWrap] = React.useState<HTMLDivElement | null>(null);
  // On a phone the board's foot is a stack: Excalidraw's footer (undo, redo,
  // the style palette, delete) and its "Scroll back to content", the board's
  // own buttons, the facilitation bar, and a selection's bar
  // (components/board/phoneDock), each marked data-phone-foot. The highest top
  // among them is published as a composer's is (--mobile-drawer-h, app/phone.css
  // C9), so the save notice, the offline pill and every board toast sit above
  // the stack instead of over its controls: a brought viewer's toast covered
  // Scroll back to content (design review, 1 Nov).
  const foot = useExcalidrawParts(wrap, `${PHONE_FOOTER}, ${SCROLL_BACK}, [data-phone-foot]`, isMobile);
  useRootPlaceOf("--mobile-drawer-h", foot, fromFoot);
  useDrawingFade(wrap, excalApi);
  // Excalidraw draws its phone UI on its own box (under 730 wide, or under 500
  // tall and 1000 wide): a 700 window, a tablet held upright, 960 with the
  // sidebar expanded. Its tool row then runs along the canvas's top, so on a
  // computer the board's two clusters dock in a band above the canvas instead
  // of floating over the row's ends (V-75). A phone has the app's own title
  // bar and the board's cluster at the top.
  const docked = useExcalidrawPhoneUI(wrap) && !isMobile;

  // A press in the chrome for one of the board's tools (lazy, the workbench).
  const [command, setCommand] = React.useState<BoardCommand | null>(null);
  const run = (kind: BoardCommand["kind"]) => setCommand({ kind, at: Date.now() });
  // A code block's Edit button on the canvas (miro-17): the workbench opens its dialog.
  const editCode = React.useCallback((id: string) => setCommand({ kind: "code", id, at: Date.now() }), []);
  // Board options' hand-off of the focus as it closes (lib/ui/focusHandOff): a pick that opens one of our panels or
  // dialogs leaves the focus to it. The menu warms the panels' code as it opens, so Find's field took the focus before
  // the menu had faded, and the menu then gave it back to More: what was typed went to the button (V-195).
  const [handOff] = React.useState(focusHandOff);
  const [boardStyle, setBoardStyle] = useBoardStyle(provider ?? null, synced);
  // miro-44 L: the label is read and written here; the lazy chip and picker draw once there's one or it's asked for.
  const [labelOpen, setLabelOpen] = React.useState(false);
  const labelling = useLabelling("board", boardId, labelOpen);
  // Starred, as the sidebar has it (miro-46): a star is the person's own, so anyone who can open the board gives one.
  const starred = useSelector((s: RootState) => !!s.users?.userSidebar?.userStarred?.some((p) => p.resource_uuid === boardId));
  // It takes the page's client and player: its chunk has no shared core.
  const callButton = (phone?: boolean) =>
    me && (
      <React.Suspense fallback={<span aria-hidden="true" className={phone ? "size-9 shrink-0" : "size-8 shrink-0"} />}>
        <BoardCall board={boardId} selfUUID={me.id} http={axiosInstance} onPlay={(data) => dispatch(openUI({ key: "recordingPlayer", data }))} empty={<NoBoardCallsYet />} hasEditAccess={hasEditAccess} />
      </React.Suspense>
    );
  const labelChip = (phone?: boolean) => (labelling.label || labelOpen) && <React.Suspense><BoardLabel phone={phone} labelling={labelling} edit={hasEditAccess} open={labelOpen} onOpen={setLabelOpen} empty={<NoLabelsYet />} /></React.Suspense>;

  // The board's name, renamed in place in the top-left cluster.
  const [title, setTitle] = React.useState("");
  React.useEffect(() => {
    if (boardInfo?.board_title) setTitle(boardInfo.board_title);
  }, [boardInfo?.board_title]);

  useRecordView(BoardsPost.RecordBoardView, "board_uuid", boardId, !!boardInfo, recentBoards);

  const saveTitle = React.useCallback(
    (newTitle: string) => {
      const finalTitle = newTitle.trim() || "Untitled board";
      if (!boardId || !boardInfo || finalTitle === boardInfo.board_title) return;
      updateBoard({
        apiEndpoint: BoardsPost.UpdateBoard,
        payload: { board_uuid: boardId, board_title: finalTitle },
      });
      dispatch(updateUserBoardTitle({ board_uuid: boardId, board_title: finalTitle }));
    },
    [boardId, boardInfo, updateBoard, dispatch],
  );


  const performDelete = React.useCallback(() => {
    if (!boardId) return;
    deleteBoardRequest({
      apiEndpoint: PostEndpointUrl.DeleteBoard,
      payload: { board_uuid: boardId },
      showToast: true,
    }).then(() => {
      dispatch(removeUserBoard({ board_uuid: boardId }));
      router.push(app_board_path);
    });
  }, [boardId, deleteBoardRequest, dispatch, router]);

  const confirmDelete = React.useCallback(() => {
    dispatch(
      openUI({
        key: "confirmAlert",
        data: {
          title: "Delete this board?",
          description: "It's removed for everyone, with everything drawn on it. This can't be undone.",
          confirmText: "Delete board",
          destructive: true,
          onConfirm: performDelete,
        },
      }),
    );
  }, [dispatch, performDelete]);

  if (!boardId) return null;

  // Opening (content.md B11): the dot-grid canvas with a quiet line, the
  // same ground the board then draws on, not a lone spinner.
  if (isBoardLoading || userProfile.isLoading) {
    return (
      <div className="dot-ground flex h-full w-full items-center justify-center" data-board-opening="">
        <div className="flex items-center gap-2 text-ui-sm text-ink-3" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          <span>Opening the board…</span>
        </div>
      </div>
    );
  }

  // Not yours, gone, or not loaded, said as every screen says it
  // (LoadFailureState): a way back, and Try again only for a failed load.
  if (!boardInfo) {
    return (
      <LoadFailureState
        error={boardError}
        noun="board"
        onRetry={() => void reloadBoard()}
        back={{ label: "Back to boards", href: app_board_path }}
        className="pt-20"
      />
    );
  }

  const offline = collabStatus === "disconnected" || collabStatus === "offline";
  const saveState = boardSaveState(collabStatus, synced);

  // The board's "More" menu: Excalidraw's own menu items, reached from the
  // board's cluster (Excalidraw's hamburger and Library button are hidden),
  // then the board's: who viewed it, its history, linked tasks, delete.
  const menu = (trigger: React.ReactElement, align: "start" | "end" = "start") => (
    <DropdownMenu onOpenChange={(open) => open && run("warm")}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} sideOffset={8} className="w-60" onCloseAutoFocus={handOff.onCloseAutoFocus}>
        {/* A computer has these at the top; a phone's cluster has no room. */}
        {isMobile && hasEditAccess && (
          <>
            {TOOLS.map(([kind, label, Icon]) => (
              <DropdownMenuItem key={kind} onClick={handOff.to(() => run(kind))}>
                <Icon className="mr-2 size-4" />
                {label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        )}
        {/* Star and unstar go through the workbench (lib/places/starring), off the route's first load. */}
        <DropdownMenuItem onClick={() => run(starred ? "unstar" : "star")}>
          <Star className={cn("mr-2 size-4", starred && "fill-camp-sun text-camp-sun")} aria-hidden="true" />
          {starred ? "Unstar board" : "Star board"}
        </DropdownMenuItem>
        {excalApi && (
          <>
            {/* Fit board, Fit selection, Back (miro-01 2, 3): a computer has them in the zoom cluster, which Excalidraw
                doesn't draw on a phone or a docked board. */}
            {(isMobile || docked) && (
              <>
                <DropdownMenuSeparator />
                <BoardCameraItems api={excalApi} host={wrap} />
              </>
            )}
            <DropdownMenuSeparator />
            {/* PDF of the frames, the notes as CSV, a board file or a picture (miro-36). */}
            <DropdownMenuItem onClick={handOff.to(() => run("export"))}>
              <Download className="mr-2 size-4" />
              Export…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => excalApi.toggleSidebar({ name: "default", tab: "library" })}>
              <Library className="mr-2 size-4" />
              Library
            </DropdownMenuItem>
            {/* Ours (miro-05): Find and replace, lit on the canvas; Excalidraw's own can't replace or be told what to find. */}
            <DropdownMenuItem onClick={handOff.to(() => run("find"))}>
              <Search className="mr-2 size-4" />
              {hasEditAccess ? "Find and replace" : "Find on board"}
            </DropdownMenuItem>
            {/* Named layers that show, hide, lock and reorder, for everyone on the board (miro-03). */}
            <DropdownMenuItem onClick={handOff.to(() => run("layers"))}>
              <Layers className="mr-2 size-4" />
              Layers
            </DropdownMenuItem>
            {/* Notes without the tags picked fade back, on this screen only (miro-07 5). */}
            <DropdownMenuItem onClick={handOff.to(() => run("tagFilter"))}>
              <Filter className="mr-2 size-4" />
              Filter by tag
            </DropdownMenuItem>
            <DropdownMenuCheckboxItem checked={gridOn === true} disabled={!hasEditAccess || gridOn === null} onCheckedChange={setGrid}>
              Show grid
            </DropdownMenuCheckboxItem>
            {hasEditAccess ? (
              <DropdownMenuCheckboxItem checked={snapOn} onCheckedChange={setSnap}>
                Snap to shapes
              </DropdownMenuCheckboxItem>
            ) : null}
            <DropdownMenuCheckboxItem checked={showResolved} onCheckedChange={setShowResolved}>
              Show resolved comments
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={cursorsHidden} onCheckedChange={setCursorsHidden} aria-keyshortcuts={isMobile ? undefined : "Alt+P"}>
              Hide cursors
            </DropdownMenuCheckboxItem>
            {hasEditAccess && boardStyle ? (
              <DropdownMenuCheckboxItem checked={boardStyle === "sketch"} onCheckedChange={(on) => setBoardStyle(on ? "sketch" : "clean")}>
                Hand-drawn style
              </DropdownMenuCheckboxItem>
            ) : null}
            {/* A phone has no keys to learn. */}
            {!isMobile ? (
              <DropdownMenuItem onClick={() => excalApi.updateScene({ appState: { openDialog: { name: "help" } } as never })}>
                <HelpCircle className="mr-2 size-4" />
                Keyboard shortcuts
              </DropdownMenuItem>
            ) : null}
          </>
        )}
        {hasEditAccess && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handOff.to(() => dispatch(openUI({ key: "boardViewers", data: { boardId } })))}>
              <Eye className="mr-2 size-4" />
              Viewed by
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handOff.to(() => dispatch(openUI({ key: "boardVersionHistory", data: { boardId } })))}>
              <History className="mr-2 size-4" />
              Version history
            </DropdownMenuItem>
            <DropdownMenuItem onClick={handOff.to(() => setLabelOpen(true))}>
              <ShieldCheck className="mr-2 size-4" />
              Label…
            </DropdownMenuItem>
            {/* For anyone in the workspace to start a board from (miro-19 3). */}
            <DropdownMenuItem onClick={handOff.to(() => run("saveTemplate"))} disabled={!excalApi}>
              <LayoutTemplate className="mr-2 size-4" />
              Save as template
            </DropdownMenuItem>
            {/* An .excalidraw file's drawing, laid where you're looking. */}
            <DropdownMenuItem onClick={() => run("openFile")} disabled={!excalApi}>
              <Upload className="mr-2 size-4" />
              Open a board file…
            </DropdownMenuItem>
          </>
        )}
        {/* Tasks and projects that link this board; nothing when none. */}
        <LinkedFromSection refType="board" refUUID={boardId} className="mt-1 border-t border-line px-2 pb-1 pt-2" />
        {isOwner && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handOff.to(confirmDelete)} className="text-danger-ink focus:text-danger-ink">
              <Trash className="mr-2 size-4" />
              Delete board
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    // No top bar row (content.md B03): the canvas runs the sheet's full
    // height, and the board's controls float over it at the top corners;
    // docked, they sit in a band of their own and the canvas starts under it.
    <div ref={setWrap} className="relative h-full overflow-hidden" data-board-page="" data-work-surface="" data-board-docked={docked ? "" : undefined}>
      {docked && <div aria-hidden className="absolute inset-x-0 top-0 h-16 border-b border-line bg-sheet" />}
      {/* Canvas */}
      <div className={cn("absolute inset-x-0 bottom-0", docked ? "top-16" : "top-0")}>
        {provider ? (
          <BoardCanvas
            provider={provider}
            boardId={boardId}
            synced={synced}
            editable={hasEditAccess}
            user={{
              id: userProfile.data!.data!.user_uuid,
              name:
                displayNameOf(userProfile.data!.data!) || "Anonymous",
              profileKey: userProfile.data!.data!.user_profile_object_key,
            }}
            theme={canvasTheme}
            onApiReady={setExcalApi}
            onEditCode={editCode}
          />
        ) : (
          <div className="dot-ground flex h-full w-full items-center justify-center">
            <div className="flex items-center gap-2 text-ui-sm text-ink-3">
              <Loader2 className="size-4 animate-spin" />
              <span>Joining the board…</span>
            </div>
          </div>
        )}

        {/* AI generation (edit access only), opened from the cluster. */}
        <BoardAIPanel boardId={boardId} api={excalApi} disabled={!hasEditAccess} open={aiOpen} onOpenChange={setAiOpen} hands={aiHands} presence={provider?.awareness} />

        {/* The board's tools: templates, the sticky tool, the notes and frame bars, frames. */}
        {provider && (
          <BoardWorkbench api={excalApi} provider={provider} boardId={boardId} editable={hasEditAccess} synced={synced} quiet={aiOpen} command={command} style={boardStyle} title={title} user={me} host={wrap} addWorkReads={WithAddWorkReads} frameNotes={WithFrameNotes} dispatch={dispatch} />
        )}

        {/* Timer, dot voting and follow-the-presenter */}
        {provider && excalApi && me && (
          <facilitation.Part provider={provider} api={excalApi} editable={hasEditAccess} user={me} hereKey={hereBus.key} board={boardId} frameNotes={WithFrameNotes} http={axiosInstance} topic={boardInfo.board_mqtt_topic} exportDeck={{ open: () => run("deck"), icon: Download }} />
        )}

        {/* Pinned comments (everyone with access sees them; editors can add) */}
        {provider && excalApi && (
          <MemberBoardComments
            provider={provider}
            api={excalApi}
            boardId={boardId}
            editable={hasEditAccess}
            commenter={canComment && !hasEditAccess}
            commentMode={commentMode}
            onCommentModeChange={setCommentMode}
            showResolved={showResolved}
            user={{
              id: userProfile.data!.data!.user_uuid,
              name:
                displayNameOf(userProfile.data!.data!) || "Anonymous",
            }}
          />
        )}
      </div>

      {/* The top row: back, name, save dot and More on the left; who is here,
          templates, AI, comments and Share on the right. The name gives way
          first, so the two never meet on a narrow board. */}
      {!isMobile && (
        // Marked as a bar at the board's top: a slide is fitted clear of it (canvasRoom's BOARD_BARS).
        <div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-start justify-between gap-2" data-board-top="">
          <div className={cn("flex min-w-0 gap-2", docked ? "items-center" : "flex-col items-start")}>
            <BoardTitleCluster
              backHref={app_board_path}
              title={title}
              editable={hasEditAccess}
              commenter={canComment}
              onRename={(t) => {
                setTitle(t);
                saveTitle(t);
              }}
              saveState={saveState}
              menu={(trigger) => menu(trigger, "start")}
              label={labelChip()}
            />
            {offline && (
              <div
                role="status"
                className="content-float pointer-events-auto flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-pop px-2.5 text-meta text-ink-2 shadow-e3"
              >
                {collabStatus === "offline" ? (
                  <>
                    <WifiOff className="size-3.5 text-camp-sun-ink" />
                    <span>{saveDotCopy("offline")}</span>
                  </>
                ) : (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Reconnecting…</span>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="shrink-0">
            <ChromeCluster label="Board tools">
              {awarenessUsers.length > 0 && (
                <>
                  {/* Here now's Jump to and Follow, for a board (miro-04 4): the workbench answers on this bus. */}
                  <DocBusContext.Provider value={hereBus}>
                    <ActiveUsersBar users={awarenessUsers} maxShown={4} className="px-1" />
                  </DocBusContext.Provider>
                  <ClusterDivider />
                </>
              )}
              <React.Suspense fallback={<span aria-hidden="true" className="size-8 shrink-0" />}>
                <BoardReact hereKey={hereBus.key} />
              </React.Suspense>
              {callButton()}
              {hasEditAccess && (
                <>
                  {TOOLS.map(([kind, label, Icon]) => (
                    <ClusterButton key={kind} label={label} onClick={() => run(kind)}>
                      <Icon />
                    </ClusterButton>
                  ))}
                  {aiOn && (
                    <ClusterButton label="Ask AI" active={aiOpen} onClick={toggleAi} onPointerEnter={BoardAIPanel.warm} onFocus={BoardAIPanel.warm} className={AI_BUTTON(aiOpen)}>
                      <Sparkles />
                    </ClusterButton>
                  )}
                </>
              )}
              {canComment && (
                <ClusterButton label={commentMode ? "Click the board to place a comment" : "Comment"} active={commentMode} onClick={() => setCommentMode((m) => !m)}>
                  <MessageCircle />
                </ClusterButton>
              )}
              {hasEditAccess && (
                <>
                  <ClusterDivider />
                  <Button size="sm" className="h-8 gap-1.5 px-3" onClick={() => dispatch(openUI({ key: "boardShare", data: { boardId } }))}>
                    <Share2 className="size-3.5" />
                    Share
                  </Button>
                </>
              )}
            </ChromeCluster>
          </div>
        </div>
      )}

      {/* Phone: changes that wait while offline, said in the app's notice (an editor's). */}
      {isMobile && hasEditAccess && provider && (
        <DocSaveNotice source={{ provider, live: true, collabStatus, synced, everSynced: synced }} thing="board" />
      )}

      {/* Phone: one cluster at the top, clear of the foot bar's tools and Undo
          (design-22 4) and of the board's middle. Each button takes a 44 px
          finger; the chip leads it, dropping under it where both don't fit
          (V-933). */}
      {isMobile && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-wrap-reverse items-center justify-end gap-2" data-board-phone-actions="" data-board-top="">
          {labelChip(true)}
          <ChromeCluster label="Board tools" className="h-12 gap-0 rounded-[14px] p-0.5 [&_button]:size-11">
            {hasEditAccess && (
              <>
                <ClusterButton label="Add a note" onClick={() => run("note")}>
                  <Plus />
                </ClusterButton>
                {aiOn && (
                  <ClusterButton label="Ask AI" active={aiOpen} onClick={toggleAi} onPointerEnter={BoardAIPanel.warm} onFocus={BoardAIPanel.warm} className={AI_BUTTON(aiOpen)}>
                    <Sparkles />
                  </ClusterButton>
                )}
              </>
            )}
            {canComment && (
              <ClusterButton label="Add a comment" active={commentMode} onClick={() => setCommentMode((m) => !m)}>
                <MessageCircle />
              </ClusterButton>
            )}
            {hasEditAccess && (
              <>
                <ClusterButton label="Share board" onClick={() => dispatch(openUI({ key: "boardShare", data: { boardId } }))}>
                  <Share2 />
                </ClusterButton>
              </>
            )}
            <React.Suspense fallback={<span aria-hidden="true" className="size-11 shrink-0" />}>
              <BoardReact hereKey={hereBus.key} />
            </React.Suspense>
            {callButton(true)}
            {menu(
              <ClusterButton label="Board options">
                <Ellipsis />
              </ClusterButton>,
              "end",
            )}
          </ChromeCluster>
        </div>
      )}
    </div>
  );
}
