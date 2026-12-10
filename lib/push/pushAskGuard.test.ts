import { readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

/**
 * PUSH IS ASKED FOR ONLY FROM A PRESS (UX review 7 Dec, A14).
 *
 * The app asked for notifications on every load and every return to the tab
 * (lib/firebase's getFCMToken, from components/fcm/FCMHandler). Safari and
 * Firefox refuse a prompt that no press asked for, and Chrome quiets one, so
 * an iPhone never got push. Two rules:
 *   1. Notification.requestPermission is called only in lib/push/askPush.ts
 *      (and in lib/desktopNotices' askDesktopNotices, loaded only in the
 *      desktop app, whose notification plugin answers for the system with no
 *      browser prompt);
 *   2. askPush is called only inside a press's handler (a JSX onClick,
 *      onSelect or onCheckedChange), never in an effect, on load or on a
 *      timer.
 * The baseline is none, and stays so.
 */

const DIRS = ["app", "components", "hooks", "lib"]
/** Where the browser is asked: web push from a press, and the desktop app's plugin as it starts. */
const HOMES = ["lib/push/askPush.ts", "lib/desktopNotices.ts"]
const PRESSES = new Set(["onClick", "onSelect", "onCheckedChange"])

function calls(file: string, text: string): { asks: string[]; offPress: string[] } {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const asks: string[] = []
  const offPress: string[] = []
  const at = (n: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`
  const inPress = (n: ts.Node): boolean => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isJsxAttribute(p)) return PRESSES.has(p.name.getText(sf))
      if (ts.isSourceFile(p)) return false
    }
    return false
  }
  const visit = (n: ts.Node) => {
    if (ts.isPropertyAccessExpression(n) && n.name.text === "requestPermission") asks.push(at(n))
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "askPush" && !inPress(n)) offPress.push(at(n))
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return { asks, offPress }
}

describe("push's permission", () => {
  const files = () => sourceFiles(DIRS, /\.tsx?$/).filter((f) => !/\.test\.tsx?$/.test(f) && !HOMES.includes(f))

  it("is asked of the browser only in lib/push/askPush.ts", () => {
    const found = files().flatMap((f) => calls(f, readFileSync(f, "utf8")).asks)
    expect(found, "a prompt no press asked for is refused (Safari, Firefox): ask through lib/push/askPush").toEqual([])
  })

  it("is asked for only in a press's handler", () => {
    const found = files().flatMap((f) => calls(f, readFileSync(f, "utf8")).offPress)
    expect(found, "askPush outside onClick, onSelect or onCheckedChange asks with no press").toEqual([])
  })

  it("tells a press from an effect", () => {
    const c = (text: string) => calls("x.tsx", text)
    expect(c(`const a = () => <Button onClick={() => void askPush().then(said)} />`).offPress).toEqual([])
    expect(c(`useEffect(() => { void askPush() }, [])`).offPress).toEqual(["x.tsx:1"])
    expect(c(`const b = <div onLoad={() => askPush()} />`).offPress).toEqual(["x.tsx:1"])
    expect(c(`void Notification.requestPermission()`).asks).toEqual(["x.tsx:1"])
    expect(c(`const r = window.Notification.requestPermission`).asks).toEqual(["x.tsx:1"])
  })
})
