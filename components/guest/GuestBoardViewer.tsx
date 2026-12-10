"use client"

/**
 * GuestBoardViewer — a LIVE view of a shared board for someone outside the
 * workspace, bound to the live Yjs document over the collaboration websocket
 * with a short-lived guest collab token:
 *   - a share link's guest only looks;
 *   - a call's guest draws on the board on the call's stage while the call
 *     lets them (canDraw: "Guests can draw") and the collaboration server
 *     agrees (it decides on every connect, and reconnects them whenever the
 *     call changes its mind). Their strokes reach the document through the
 *     binding's one writer, as a member's do. A guest adds no pictures: they
 *     upload nothing.
 *   - a call's guest sees everyone's cursor on the board, and shows the
 *     others their own (by their guest name) only while they may draw,
 *     through the member canvas's own presence (components/board/boardPresence).
 *     A share link's guest neither shows nor sees any.
 *   - a share link's guest is brought and held (miro-21), never a trigger: an
 *     editor presenting takes them along, fitted to their screen, a hold keeps
 *     them there, and a bring moves them once with a way back, through the
 *     member board's own hooks (board/usePresenterFollow, board/useBringReceiver).
 *     An editor presenting a board's frames as slides (miro-28) takes them to
 *     each slide fitted to their screen, and "Slide 2 of 3" opens the outline
 *     to see where they are (board/boardSlides), moving no one.
 *   - a share link's guest reacts and raises a hand (miro-24 W3-B2) with the
 *     board's own React button and signals (board/boardSignalsLater), as
 *     someone who may not edit: they see everyone's reactions rise, and an
 *     editor may lower their hand, but they hear of no one's hand and lower
 *     none. They say who they are only on their first reaction or hand; the
 *     collaboration server names them by their link. A call's guest reacts
 *     in the call (its reactions are the board's set).
 *     A call's guest follows the call's slides instead.
 *   - an embed's viewer (quiet: the board in another site's frame) only
 *     looks: as a share link's guest, with no React button and no hand.
 *   - a whiteboard in a doc (miro-34) is a member's, and only looks too:
 *     the member's own session (no tokenFetcher) and pictures (imageURL).
 *   - a call's recording (UXA6-2 item 26a) only looks, as the call does: it
 *     frames the drawing as a member's canvas first does (fit), and says when
 *     the board doesn't open (onUnavailable), so the recording draws the
 *     people rather than an empty frame.
 *
 * This is a deliberately SLIM, isolated view rather than a reuse of the
 * member BoardCanvas: the member canvas depends on authenticated hooks (client
 * config, the member image pipeline, axios auth interceptors) that don't apply
 * to a guest and could trigger auth redirects. Here we only:
 *   - bind the elements map through BoardCanvas's own lib/board/binding, both ways,
 *   - resolve images through the grant-authorized guest attachment endpoint
 *     (a member's, in a doc's whiteboard, through the address its page gives),
 *   - make no thumbnails.
 */

import { lazyPiece } from "@/lib/lazy/lazyPiece"
// The pieces' loaders ride with the canvas (V-1083).
import "@/components/board/boardLoaders"
import * as React from "react"
import dynamic from "next/dynamic"
import * as Y from "yjs"
import { useCollaborationProvider } from "@/hooks/useCollaborationProvider"
import { LOCAL_ORIGIN, followShared, guardOf, liveCount, storeScene, type BoardElement, type SharedElements } from "@/lib/board/binding"
import { NOTE_AUTHORS, stampNewNotes } from "@/lib/board/authors"
import { sceneSignature } from "@/lib/board/scene"
import { useSceneReady } from "@/hooks/useSceneReady"
import { useBoardPresence } from "@/components/board/boardPresence"
import { BoardCursors } from "@/components/board/boardCursors"
import { setCursorsHidden, useCursorsHidden } from "@/lib/board/cursorsHidden"
import { CanvasPending } from "@/components/guest/canvasPending"
import { useBoardTheme } from "@/components/board/useBoardTheme"
import { useSheetMode } from "@/components/ui/overlayMode"
import { usePresenterFollow } from "@/components/board/usePresenterFollow"
import { SlidesFailed } from "@/components/board/slidesDock"
import { useBringReceiver } from "@/components/board/useBringReceiver"
import { useBoardSignalsLater } from "@/components/board/boardSignalsLater"
import { FollowFrame } from "@/components/docEditor/presence/FollowFrame"
import { setPresenceControl, type PresenceControl } from "@/components/docEditor/presence/control"
import { onEscape } from "@/lib/keys/onEscape"
import "@excalidraw/excalidraw/index.css"
// Before Excalidraw loads: its faces come from this server, never esm.sh (V-94).
import "@/lib/board/excalidrawAssets"
import "@/components/board/excalidrawTheme.css"
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import type { DrawnApi } from "@/components/board/boardExcalidraw"
import type { HocuspocusProvider } from "@hocuspocus/provider"
// What the drawing shares with a parent, held here as by the other canvas: the drawing is cut once (V-1167).
import "@/components/board/drawingShared"
import { moveToContent } from "@/lib/board/cameraJump"
import { frameDrawing } from "@/lib/board/camera"

// A guest's cards stay shut and read nothing; other sites are framed as for members (boardEmbeds).
const GuestEmbedView = lazyPiece(() => import("@/components/board/boardEmbeds"))
// A share link's guest's React button (components/guest/guestReact), a chunk of its own.
const GuestReact = lazyPiece(() => import("@/components/guest/guestReact"))
// Fit board, Fit selection and Back (miro-01 2, 3): the board's own keys, in the guest's zoom cluster or its phone chrome.
const BoardCamera = lazyPiece(() => import("@/components/board/boardCamera"))
// Where an editor presenting a board's frames as slides is, and the outline to see it in (miro-28), a chunk of its own.
const GuestSlides = lazyPiece(() => import("@/components/board/boardSlides"), { failed: SlidesFailed })

// Excalidraw as every board draws it (boardExcalidraw).
const Excalidraw = dynamic(async () => (await import("@/components/board/boardExcalidraw")).default, {
  ssr: false,
  loading: () => <CanvasPending />,
})

interface GuestBoardViewerProps {
  /** Hocuspocus document name ("board:<id>"). */
  documentName: string
  /** Raw board uuid, for resolving image attachment URLs. */
  boardId: string
  /** What authorizes guest image fetches: a share link's token, or a call's board token ("" until it comes). */
  token: string
  /**
   * Where this reader reads a picture, when they read the board as a member
   * (a whiteboard in a doc, miro-34: the board's own route, by their access).
   * Unset, pictures come through the guest's grant, by token. Keep it stable:
   * a new one reads the pictures again.
   */
  imageURL?: (objectUuid: string) => string
  /**
   * Returns a fresh short-lived guest collab JWT on every (re)connect. Unset,
   * the reader is a member (a whiteboard in a doc, miro-34): the tab's own
   * session for the board, with the member's token, as the board's page has.
   */
  tokenFetcher?: () => Promise<string>
  /** The call lets this guest draw now; the collaboration server has the last word. */
  canDraw?: boolean
  /**
   * The canvas's theme. A share link's page gives none, so the canvas follows
   * the viewer's theme as a member's board does (it was forced light, inside
   * a dark page's chrome); a call's stage gives "dark".
   */
  theme?: "light" | "dark"
  /** Who the guest is to the board's people: a call's guest's identity, and their name as a guest's. A share link's guest has none. */
  user?: { id: string; name: string }
  /** A frame the board opens at, which its caller puts the camera on (a call's slide): no first framing of the whole drawing over it. */
  opensAt?: string
  /** Excalidraw's API and the board's document, once both are there (a call's stage reads the frames' order). */
  onApiReady?: (api: ExcalidrawImperativeAPI, doc: Y.Doc) => void
  /**
   * Looks and nothing more (an embed, in another site's frame; a doc's whiteboard): no React button
   * and no hand, so nothing of this viewer's reaches the board's people. They
   * still see everyone's reactions rise and follow an editor presenting.
   */
  quiet?: boolean
  /**
   * A board link's guest (miro-33): its role (view looks; comment comments through the server;
   * edit draws and comments), its password's unlock (?k= on the board's reads), and what the
   * link's page puts on the board once it is up (its comments, for comment and edit). Who they
   * are is `user`, as the server's token names them.
   */
  link?: { role: "view" | "comment" | "edit"; unlock?: string; side?: (board: GuestBoardSide) => React.ReactNode }
  /**
   * How the drawing is first framed: "drawing" as a member's canvas frames it (lib/board/camera frameDrawing, the
   * whole drawing to the view's edges), for a call's recording, which shows the board as the call does. Unset, a
   * guest's: room round it, never past 100%, so a phone's narrow stage never cuts it.
   */
  fit?: "drawing"
  /**
   * Said when the board doesn't open: the server refused it (at any sign-in, a recheck's too), or it hasn't synced
   * UNOPENED_MS after the viewer mounted. A call's recording draws the people instead of an empty frame. Unset, the
   * viewer listens for neither.
   */
  onUnavailable?: () => void
}

/** How long a viewer that says so waits for its board's first sync before saying it didn't open. */
const UNOPENED_MS = 10_000

/**
 * The board as a link's page sees it once it is up. The page draws its own
 * pieces on it (a comment link's comments), so they load with that page alone:
 * every other place that shows a board (a doc's embed, a call's stage) loads
 * this viewer, and none of them carries a link's comments.
 */
export type GuestBoardSide = { provider: HocuspocusProvider; api: ExcalidrawImperativeAPI; user: { id: string; name: string }; editable: boolean }

/** A share link's guest: no one to the board's people, so no cursor either way. */
const NO_ONE = { id: "", name: "" }

export function GuestBoardViewer({ documentName, token, imageURL, tokenFetcher, canDraw = false, user, theme: given, opensAt, onApiReady, quiet = false, link, fit, onUnavailable }: GuestBoardViewerProps) {
  const followed = useBoardTheme()
  const theme = given ?? followed
  const sheetMode = useSheetMode()
  const { provider, synced, readOnly, openError } = useCollaborationProvider({
    enabled: true,
    documentId: documentName,
    tokenFetcher,
    username: user?.name ?? "Guest",
    userId: user?.id ?? "guest",
  })
  // A board that doesn't open, for a viewer that says so (a call's recording): the server's refusal, heard from the
  // board's connection, or a board that couldn't be read; or no first sync UNOPENED_MS after this board was mounted.
  const unavailable = React.useRef(onUnavailable)
  React.useEffect(() => {
    unavailable.current = onUnavailable
  }, [onUnavailable])
  const telling = onUnavailable !== undefined
  const opened = React.useRef("")
  React.useEffect(() => {
    if (synced) opened.current = documentName
  }, [synced, documentName])
  React.useEffect(() => {
    if (!telling) return
    const timer = setTimeout(() => {
      if (opened.current !== documentName) unavailable.current?.()
    }, UNOPENED_MS)
    return () => clearTimeout(timer)
  }, [telling, documentName])
  React.useEffect(() => {
    if (!telling || !provider) return
    const refused = () => unavailable.current?.()
    provider.on("authenticationFailed", refused)
    return () => {
      provider.off("authenticationFailed", refused)
    }
  }, [telling, provider])
  React.useEffect(() => {
    if (telling && openError) unavailable.current?.()
  }, [telling, openError])
  const drawing = (canDraw || link?.role === "edit") && !readOnly

  const [api, setApi] = React.useState<DrawnApi | null>(null)
  // Cursors: a call's guest (one with a `user`) sees everyone's, and publishes
  // their own name and pointer only while drawing (main, 27 Oct).
  // An edit link's guest (miro-33) shows theirs, as "Guest: <name>", and sees everyone's while drawing too.
  const inCall = user !== undefined && !link
  const seesCursors = inCall || (!!link && drawing)
  // Who sees them may hide them (miro-20 1): Alt+P on a computer, Board view's menu on a phone.
  const cursorsHidden = useCursorsHidden()
  const onPointerUpdate = useBoardPresence({
    awareness: seesCursors ? provider?.awareness : null,
    user: user ?? NO_ONE,
    publish: seesCursors && drawing,
  })
  // A share link's guest follows an editor presenting and is brought by a bring; a call's guest follows the call's
  // slides (its stage's opensAt), so a presenter on the board never pulls the stage away.
  const linkGuest = !inCall
  const live = linkGuest ? provider?.awareness : null
  const { presenter, held, stopFollowing, slideFailed, retrySlide } = usePresenterFollow(linkGuest ? api : null, live)
  useBringReceiver(live, linkGuest ? api : null, synced)
  // A share link's guest's reactions and hand (miro-24 W3-B2): the board's own signals, as someone who may not edit.
  const { react, hand, layer: rising } = useBoardSignalsLater(live, false, synced)
  const hereKey = `guest:${documentName}`
  const control = React.useMemo<PresenceControl | null>(() => {
    if (!live || quiet) return null
    // They say who they are on their first act; the collaboration server names them by their link.
    const sayWho = () => {
      if (!live.getLocalState()?.user) live.setLocalStateField("user", { id: "guest", name: "Guest" })
    }
    return {
      jump: () => false,
      follow: () => {},
      following: null,
      react: (emoji) => {
        sayWho()
        react(emoji)
      },
      hand: {
        up: hand.up,
        set: (up) => {
          sayWho()
          hand.set(up)
        },
      },
    }
  }, [live, quiet, react, hand])
  React.useEffect(() => {
    if (!control) return
    setPresenceControl(hereKey, control)
    return () => setPresenceControl(hereKey, null)
  }, [hereKey, control])
  // Esc stops following, while there is someone to stop following (not again on each of their moves).
  const followingSomeone = presenter !== null
  React.useEffect(() => (followingSomeone && !held ? onEscape("page", stopFollowing) : undefined), [followingSomeone, held, stopFollowing])
  const who = presenter?.name || "them"
  const followSaid = presenter ? (held ? `Following ${who}, held on their view` : `Following ${who}. Press Esc to stop.`) : ""
  // Following a presenter on a slide: "Slide 2 of 3", and the outline, which closes when they leave the slides.
  const followedSlide = presenter?.slide ?? ""
  const [outline, setOutline] = React.useState(false)
  React.useEffect(() => {
    if (!followedSlide) setOutline(false)
  }, [followedSlide])
  const seenFilesRef = React.useRef<Set<string>>(new Set())
  // How many elements the guest sees, on the canvas's wrapper, as the member's canvas says it (data-board-elements).
  const wrapRef = React.useRef<HTMLDivElement>(null)
  // The board's element itself, for the React button to find Excalidraw's zoom cluster in (components/guest/guestReact).
  const [wrap, setWrap] = React.useState<HTMLDivElement | null>(null)
  const wrapTo = React.useCallback((el: HTMLDivElement | null) => {
    wrapRef.current = el
    setWrap(el)
  }, [])

  const backendBase = (process.env.NEXT_PUBLIC_BACKEND_URL || "").replace(/\/+$/, "")
  // A picture's address: the reader's own (a member's), or the guest's grant by token; none while a call's guest waits for theirs.
  const pictureURL = React.useMemo(
    () =>
      imageURL ??
      (token ? (objectUuid: string) => `${backendBase}/guest/board-attachment/${encodeURIComponent(token)}/${encodeURIComponent(objectUuid)}${link?.unlock ? `?k=${encodeURIComponent(link.unlock)}` : ""}` : null),
    [imageURL, backendBase, token, link?.unlock],
  )

  // As on the member's canvas, nothing goes on before Excalidraw's own scene,
  // which would wipe it (useSceneReady).
  const sceneReady = useSceneReady(api)

  // Bind the live Yjs document into the read-only Excalidraw scene. Mirrors the
  // member canvas: attach observers first, then hydrate, so content that streams
  // in just after the initial sync is always painted.
  React.useEffect(() => {
    if (!api || !provider || !sceneReady) return
    const yDoc = provider.document
    const yElements = yDoc.getMap<Record<string, unknown>>("elements")
    const yFiles = yDoc.getMap<Record<string, unknown>>("files")

    const resolveFileEntries = (entries: Record<string, unknown>[]) => {
      // A call's guest's pictures wait for the board's token; the files are read again once it comes.
      if (!pictureURL) return
      const toAdd: { id: string; dataURL: string; mimeType: string; created: number }[] = []
      for (const meta of entries) {
        const m = meta as { id?: string; objectUuid?: string; mimeType?: string }
        if (!m.id || !m.objectUuid || seenFilesRef.current.has(m.id)) continue
        seenFilesRef.current.add(m.id)
        toAdd.push({
          id: m.id,
          dataURL: pictureURL(m.objectUuid),
          mimeType: m.mimeType || "image/png",
          created: Date.now(),
        })
      }
      if (toAdd.length > 0) api.addFiles(toAdd as never[])
    }

    const onFiles = (event: Y.YMapEvent<Record<string, unknown>>) => {
      const entries: Record<string, unknown>[] = []
      event.keysChanged.forEach((k) => {
        const f = yFiles.get(k)
        if (f) entries.push(f as Record<string, unknown>)
      })
      resolveFileEntries(entries)
    }
    yFiles.observe(onFiles)
    resolveFileEntries(Array.from(yFiles.values()) as Record<string, unknown>[])

    // The member canvas's one binding (lib/board/binding followShared): all
    // of the drawing now, then each change by the keys it touched.
    const mark = () => {
      if (wrapRef.current) wrapRef.current.dataset.boardElements = String(liveCount(api.getSceneElements() as never))
    }
    const follow = followShared(api, yElements as unknown as SharedElements, { onMerged: mark })
    mark()

    return () => {
      follow.stop()
      yFiles.unobserve(onFiles)
    }
  }, [api, provider, sceneReady, pictureURL])

  // A guest who may draw writes what they changed to the document, as a
  // member's canvas does; a pan or a zoom changes no element, so it writes
  // nothing (sceneSignature).
  const lastSignature = React.useRef(sceneSignature([]))
  const onChange = React.useCallback(() => {
    if (!api || !provider) return
    const scene = api.getSceneElementsIncludingDeleted() as readonly BoardElement[]
    const signature = sceneSignature(scene)
    if (signature === lastSignature.current) return
    lastSignature.current = signature
    const doc = provider.document
    // The document's map holds Excalidraw's elements as plain records.
    // A note new to the shared board goes with its maker: this guest, by their name as a guest.
    doc.transact(() => {
      const shared = doc.getMap<Record<string, unknown>>("elements")
      stampNewNotes(doc.getMap<unknown>(NOTE_AUTHORS), scene as never, shared, { id: user?.id ?? "", name: user?.name ?? "Guest" })
      storeScene(shared as never, scene, guardOf(api))
    }, LOCAL_ORIGIN)
  }, [api, provider, user?.id, user?.name])

  React.useEffect(() => {
    if (api && provider) onApiReady?.(api, provider.document)
  }, [api, provider, onApiReady])

  // Frame the content once synced so the guest doesn't land on empty canvas.
  React.useEffect(() => {
    if (!api || !synced || !sceneReady || opensAt) return
    let attempts = 0
    let timer: ReturnType<typeof setTimeout> | null = null
    const tryFit = () => {
      const els = api.getSceneElements()
      if (els.length > 0) {
        // A call's recording: as a member's canvas frames it, so the recording shows the board as the call did.
        if (fit === "drawing") frameDrawing(api)
        // Fitted with room round it (a twentieth of the view each side) and never past 100%: fitted edge to
        // edge, a phone's narrow stage cut the drawing at its sides.
        else moveToContent(api, els, { fitToViewport: true, viewportZoomFactor: 0.9, maxZoom: 1, animate: false })
      } else if (attempts++ < 12) {
        timer = setTimeout(tryFit, 200)
      }
    }
    tryFit()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [api, synced, sceneReady, opensAt, fit])

  if (!provider) return <CanvasPending />

  return (
    <div ref={wrapTo} className="relative h-full w-full" data-guest-board="">
      <Excalidraw
        guest
        doc={provider?.document}
        sheetMode={sheetMode}
        embedView={GuestEmbedView}
        excalidrawAPI={(a: DrawnApi) => setApi(a)}
        viewModeEnabled={!drawing}
        zenModeEnabled={!drawing}
        theme={theme}
        onChange={drawing ? onChange : undefined}
        onPointerUpdate={drawing ? (onPointerUpdate as never) : undefined}
        UIOptions={{ canvasActions: { export: false, saveToActiveFile: false, loadScene: false, toggleTheme: false }, tools: { image: false } }}
      />
      {/* A share link's guest sees everyone's laser, and no one's cursor or name. */}
      <BoardCursors api={api} awareness={provider.awareness} dark={theme === "dark"} cursors={seesCursors} publish={seesCursors && drawing} />
      <FollowFrame leader={presenter ? { id: presenter.userId, name: presenter.name } : null} said={followSaid} onStop={stopFollowing} held={held} />
      {api &&
        followedSlide &&
        (slideFailed ? (
          <SlidesFailed retry={retrySlide} />
        ) : (
          <React.Suspense fallback={null}>
            <GuestSlides api={api} doc={provider.document} slide={followedSlide} outline={outline} onOutline={setOutline} polls={token ? { token, k: link?.unlock } : undefined} />
          </React.Suspense>
        ))}
      {control && (
        <React.Suspense fallback={null}>
          <GuestReact hereKey={hereKey} host={wrap} />
        </React.Suspense>
      )}
      {api && (
        <React.Suspense fallback={null}>
          <BoardCamera api={api} host={wrap} guest cursors={seesCursors ? { hidden: cursorsHidden, hide: setCursorsHidden } : undefined} />
        </React.Suspense>
      )}
      {api && link?.side ? <React.Suspense fallback={null}>{link.side({ provider, api, user: user ?? NO_ONE, editable: drawing })}</React.Suspense> : null}
      {rising}
    </div>
  )
}

