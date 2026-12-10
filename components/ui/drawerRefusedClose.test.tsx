import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"

// CR-893 (9 Dec): a sheet whose owner refused a swipe's close (it asks first,
// useUnsavedClose's Keep editing; a save or a move on its way) stayed where the
// finger let go: vaul closes on a swipe by asking the owner, and left the sheet
// and its scrim with the drag's inline transform and opacity. The release sheet
// sat 360px down, its Save off the screen.
// A check of the owners' code missed six one-line ways to refuse
// (CODE-REVIEWER-895), so the house Drawer sees the refusal itself (MAIN CR
// 4964): a close asked for and still open a frame later was refused, however
// the owner wrote it, and the sheet goes back. Each of those six shapes is a
// case here.
// jsdom can't drag vaul, so its release is played as vaul plays it: the drag's
// inline transform and opacity, then the owner asked (onOpenChange(false)).

const { vaul, asked, puts } = vi.hoisted(() => ({
  vaul: { roots: [] as { onOpenChange?: (open: boolean) => void }[] },
  asked: [] as { title: string; onConfirm: () => unknown }[],
  // Each time the put-back's chunk is run, and what happens just after it (before its frame).
  puts: { n: 0, after: null as null | (() => void) },
}))
vi.mock("vaul", async (actual) => {
  const real = await actual<typeof import("vaul")>()
  const Root = (p: React.ComponentProps<typeof real.Drawer.Root>) => {
    vaul.roots.push(p)
    return <real.Drawer.Root {...p} />
  }
  return { ...real, Drawer: { ...real.Drawer, Root } }
})
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: (typeof asked)[number]) => void asked.push(o) }))
// Counted, not replaced: the put-back runs as it does in the app.
vi.mock("@/components/ui/putSheetBack", async (actual) => {
  const real = await actual<typeof import("./putSheetBack")>()
  return {
    putSheetBack: () => {
      puts.n++
      real.putSheetBack()
      puts.after?.()
    },
  }
})

const { Drawer, DrawerContent, DrawerDescription, DrawerTitle } = await import("./drawer")
const { useUnsavedClose } = await import("./unsavedClose")

function Body({ children }: { children?: React.ReactNode }) {
  return (
    <DrawerContent>
      <DrawerTitle>v2.4</DrawerTitle>
      <DrawerDescription>Notes not saved</DrawerDescription>
      <p>notes</p>
      {children}
    </DrawerContent>
  )
}

/** A sheet whose close asks first while its notes aren't saved (the release sheet's way). */
function AskingSheet({ unsaved, children }: { unsaved: boolean; children?: React.ReactNode }) {
  const [open, setOpen] = React.useState(true)
  const guard = useUnsavedClose(unsaved ? "notes" : null)
  return (
    <Drawer open={open} onOpenChange={(o) => !o && guard(() => setOpen(false))}>
      <Body>{children}</Body>
    </Drawer>
  )
}

const sheets = () => [...document.querySelectorAll<HTMLElement>("[data-vaul-drawer]")]
const top = () => sheets().at(-1)!
const scrimOf = (sheet: HTMLElement) => sheet.previousElementSibling as HTMLElement
const openNow = () => document.querySelector("[data-vaul-drawer]")?.getAttribute("data-state") ?? "gone"
/** A swipe down let go of on the top sheet: vaul's inline drag on it and its scrim, then its owner asked. */
const swipe = () => {
  const sheet = top()
  sheet.style.transform = "translate3d(0, 360px, 0)"
  scrimOf(sheet).style.opacity = "0.4"
  act(() => vaul.roots.at(-1)!.onOpenChange!(false))
  return sheet
}
const nextFrame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
/** The Drawer's frame (still open?), the put-back's chunk (components/ui/putSheetBack), then its own frame. */
const putBack = async () => {
  await nextFrame()
  await act(() => vi.dynamicImportSettled())
  await nextFrame()
}
const ZERO = /^translate3d\(0(px)?, ?0(px)?, ?0(px)?\)$/
/** The swiped sheet is back where it was, still open, its scrim with it. */
const expectBack = (sheet: HTMLElement) => {
  expect(sheet.getAttribute("data-state")).toBe("open")
  expect(sheet.style.transform).toMatch(ZERO)
  expect(scrimOf(sheet).style.opacity).toBe("1")
}

afterEach(() => {
  cleanup()
  vaul.roots.length = 0
  asked.length = 0
  puts.n = 0
  puts.after = null
})

describe("a sheet whose swipe close is refused", () => {
  it("goes back where it was as useUnsavedClose asks, its scrim with it", async () => {
    render(<AskingSheet unsaved />)
    const sheet = swipe()
    expect(asked.map((a) => a.title)).toEqual(["Discard your unsaved notes?"])
    await putBack()
    expectBack(sheet)
  })

  it("closes once the owner lets it go (Discard)", async () => {
    render(<AskingSheet unsaved />)
    swipe()
    await putBack()
    act(() => void asked[0].onConfirm())
    expect(openNow()).not.toBe("open")
  })

  it("leaves a close that went to vaul's own close, its chunk never asked for", async () => {
    render(<AskingSheet unsaved={false} />)
    const went = swipe()
    expect(asked).toEqual([])
    await putBack()
    expect(openNow()).not.toBe("open")
    expect(went.style.transform).toBe("translate3d(0, 360px, 0)")
    expect(puts.n).toBe(0)
  })

  it("moves nothing on a refused close with no drag on the sheet (Escape, the scrim, a button)", async () => {
    render(<AskingSheet unsaved />)
    act(() => vaul.roots.at(-1)!.onOpenChange!(false))
    await putBack()
    expect(asked).toHaveLength(1)
    expect(top().style.transform).toBe("")
    expect(scrimOf(top()).style.opacity).toBe("")
  })

  it("puts back the top sheet only, the one refusing, not the sheet under it", async () => {
    render(
      <AskingSheet unsaved={false}>
        <AskingSheet unsaved />
      </AskingSheet>,
    )
    const [under, onTop] = sheets()
    under.style.transform = "translate3d(0, 20px, 0)"
    swipe()
    await putBack()
    expect(onTop.style.transform).toMatch(ZERO)
    expect(under.style.transform).toBe("translate3d(0, 20px, 0)")
  })

  it("asks nothing of a sheet that holds its own open (uncontrolled): it always closes", async () => {
    render(
      <Drawer defaultOpen>
        <Body />
      </Drawer>,
    )
    const went = swipe()
    await putBack()
    expect(puts.n).toBe(0)
    expect(went.style.transform).toBe("translate3d(0, 360px, 0)")
  })

  // Its `open` stays its last render's (drawer.tsx says why), so the chunk may
  // come: it finds the sheet gone and moves nothing, the sheet under it neither.
  it("moves nothing for a sheet its owner took away (unmounted): it closed", async () => {
    function Gone() {
      const [shown, setShown] = React.useState(true)
      return shown ? (
        <Drawer open onOpenChange={(o) => !o && setShown(false)}>
          <Body />
        </Drawer>
      ) : null
    }
    render(
      <AskingSheet unsaved={false}>
        <Gone />
      </AskingSheet>,
    )
    const [under] = sheets()
    const went = swipe()
    await putBack()
    expect(went.isConnected).toBe(false)
    expect(sheets()).toEqual([under])
    expect(under.getAttribute("data-state")).toBe("open")
    expect(under.style.transform).toBe("")
    expect(scrimOf(under).style.opacity).toBe("")
  })

  it("lets a close that lands later close: back for the wait, then gone", async () => {
    function Later() {
      const [open, setOpen] = React.useState(true)
      return (
        <Drawer open={open} onOpenChange={(o) => !o && setTimeout(() => setOpen(false), 50)}>
          <Body />
        </Drawer>
      )
    }
    render(<Later />)
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
    await act(() => new Promise((r) => setTimeout(r, 80)))
    expect(openNow()).not.toBe("open")
  })

  // CODE-REVIEWER-895 item 9: planWeek closes itself as its adds finish. A sheet
  // that closes between the put-back's chunk and its frame is left to its close:
  // vaul's exit starts from the sheet's inline transform, and a put-back then
  // would jump it to the top under the exit.
  it("leaves a sheet that closed between the put-back's chunk and its frame", async () => {
    render(<AskingSheet unsaved />)
    const sheet = swipe()
    // vaul keeps a closing sheet in the page through its exit; jsdom runs none, so the close is marked by hand.
    puts.after = () => sheet.setAttribute("data-state", "closed")
    await putBack()
    expect(puts.n).toBe(1)
    expect(sheet.isConnected).toBe(true)
    expect(sheet.style.transform).toBe("translate3d(0, 360px, 0)")
    expect(scrimOf(sheet).style.opacity).toBe("0.4")
  })
})

// The six one-line ways to refuse that a check of the owners' code missed
// (CODE-REVIEWER-895 items 2-7, its mutants cr895-11, -3, -9, -7, -14, -5):
// each keeps the sheet open, and each puts it back.
describe("every way an owner refuses puts the sheet back", () => {
  it("a refusal written beside a helper that asks (`underWay || guard(close)`)", async () => {
    function Release() {
      const [open, setOpen] = React.useState(true)
      const guard = useUnsavedClose(null)
      const underWay = true
      return (
        <Drawer open={open} onOpenChange={(o) => !o && void (underWay || guard(() => setOpen(false)))}>
          <Body />
        </Drawer>
      )
    }
    render(<Release />)
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
  })

  it("a ternary close (`busy ? () => {} : close`)", async () => {
    function Versions({ busy }: { busy: boolean }) {
      const [open, setOpen] = React.useState(true)
      const close = busy ? () => {} : setOpen
      return (
        <Drawer open={open} onOpenChange={close}>
          <Body />
        </Drawer>
      )
    }
    render(<Versions busy />)
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
  })

  it("an `open` prop that holds the sheet (`open || moving`)", async () => {
    function Options() {
      const [open, setOpen] = React.useState(true)
      const moving = true
      return (
        <Drawer open={open || moving} onOpenChange={(o) => !o && setOpen(false)}>
          <Body />
        </Drawer>
      )
    }
    render(<Options />)
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
  })

  it("a handler a hook returns (useMemo)", async () => {
    function Versions() {
      const [open, setOpen] = React.useState(true)
      const sending = React.useRef(true)
      const close = React.useMemo(() => () => void (sending.current || setOpen(false)), [])
      return (
        <Drawer open={open} onOpenChange={(o) => !o && close()}>
          <Body />
        </Drawer>
      )
    }
    render(<Versions />)
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
  })

  it("a sheet in a lazily rendered part, its refusal in the caller (`<m.OpenCard onClose>`)", async () => {
    function OpenCard({ onClose }: { onClose: () => void }) {
      return (
        <Drawer open onOpenChange={(o) => !o && onClose()}>
          <Body />
        </Drawer>
      )
    }
    const parts = Promise.resolve({ OpenCard })
    const Part = React.lazy(() => parts.then((m) => ({ default: (p: { onClose: () => void }) => <m.OpenCard {...p} /> })))
    function Calendar() {
      const [selected, setSelected] = React.useState<string | null>("standup")
      const tellPrompt = true
      return selected ? (
        <React.Suspense fallback={null}>
          <Part onClose={() => void (tellPrompt || setSelected(null))} />
        </React.Suspense>
      ) : null
    }
    render(<Calendar />)
    await screen.findByText("notes")
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
  })

  it("a call before the refusal (`setFailed(null); if (sending) return`)", async () => {
    function Versions() {
      const [open, setOpen] = React.useState(true)
      const [failed, setFailed] = React.useState<string | null>("Couldn't save")
      const sending = React.useRef(true)
      const close = () => {
        setFailed(null)
        if (sending.current) return
        setOpen(false)
      }
      return (
        <Drawer open={open} onOpenChange={(o) => !o && close()}>
          <Body>{failed}</Body>
        </Drawer>
      )
    }
    render(<Versions />)
    const sheet = swipe()
    await putBack()
    expectBack(sheet)
  })
})
