"use client"

// The mail door on screen (linear-21, MAIN 17 Nov): a project's admins connect a mailbox in the triage
// sheet, and each message that arrives in it waits in triage from its sender (business/TriageMail).
// Only the project's admins read or change it (setup.go manages(): NeedManage, never through a
// token); a member is answered 403 with nothing of the box, and reads the server's words here.
// The password (R1): only its own input holds it. It is read from the input as the form is sent and
// the input is emptied at once, sent or refused; it never reaches the form's state, a kept read, a
// URL or storage. The read never carries one; a change with it left blank keeps the saved one.
// The demo's build draws the practice mailbox: no server or password fields at all.
import * as React from "react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Pick } from "@/components/ui/pick"
import { Switch } from "@/components/ui/switch"
import type { ProjectCalls } from "@/hooks/useProjectPolicy"
import { useKeptRead } from "@/lib/lazy/useKeptRead"
import { apiErrorMessage, apiErrorStatus } from "@/lib/utils/apiError"
import { DEMO_BOX_USER, MAIL_SECURITY, checkedWords, mailboxPath, pausedWords, portOf, securityWords, settingsOf, type MailboxSettings, type MailboxView } from "@/lib/work/triageMail"

/** The form the sheet's pinned footer sends. */
export const MAIL_FORM = "triage-mail-form"
/** A finger's 44 px on a phone and under a coarse pointer. */
const TAP = "max-sm:h-11 pointer-coarse:h-11"

/** The form's fields: all but the password, which only its input holds. */
type Draft = { host: string; tls: string; username: string; folder: string; paused: boolean }
type Busy = "" | "save" | "test" | "pause" | "remove"

export function useMailbox(projectId: string, calls: ProjectCalls, open: boolean, demo: boolean) {
  const path = mailboxPath(projectId)
  const [refused, setRefused] = React.useState<{ words: string; status: number } | null>(null)
  const load = React.useCallback(async () => {
    try {
      const r = await calls.http.get<{ data: MailboxView }>(path, calls.quiet)
      setRefused(null)
      return r.data.data
    } catch (e) {
      setRefused({ words: apiErrorMessage(e, "The mailbox couldn't be read. Try again."), status: apiErrorStatus(e) })
      throw e
    }
  }, [calls, path])
  const read = useKeptRead<MailboxView>(open ? path : null, load)
  const view = read.data
  const [draft, setDraft] = React.useState<Draft | null>(null)
  const password = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState<Busy>("")
  const [error, setError] = React.useState("")
  const [tested, setTested] = React.useState("")
  const say = (e = "", t = "") => (setError(e), setTested(t))
  const forget = () => void (password.current && (password.current.value = ""))

  const put = async (body: MailboxSettings, doing: Busy) => {
    setBusy(doing)
    say()
    try {
      const r = await calls.http.put<{ data: MailboxView }>(path, body, calls.quiet)
      read.keep(r.data.data)
      return true
    } catch (e) {
      setError(apiErrorMessage(e, "The mailbox couldn't be saved. Try again."))
      return false
    } finally {
      setBusy("")
    }
  }
  const save = async () => {
    if (!draft || busy) return
    const tls = draft.tls
    const body = { host: draft.host.trim(), port: portOf(tls), tls, username: draft.username.trim(), password: password.current?.value ?? "", folder: draft.folder.trim() || "INBOX", paused: draft.paused }
    forget()
    if (await put(body, "save")) setDraft(null)
  }
  return {
    view,
    read,
    // A failed re-read keeps the box on screen, unless the server now refuses this reader (403): then its words, no box.
    refused: read.failed && (!view || refused?.status === 403) ? refused : null,
    demo,
    draft,
    password,
    busy,
    error,
    tested,
    connect: () => (say(), setDraft({ host: "", tls: "tls", username: "", folder: "", paused: false })),
    change: () => view && (say(), setDraft({ host: view.host ?? "", tls: view.tls || "tls", username: view.connected_as ?? "", folder: view.folder ?? "", paused: view.paused_reason === "admin" })),
    edit: (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d)),
    cancel: () => (forget(), say(), setDraft(null)),
    save,
    connectDemo: () => void put({ host: "", port: 993, tls: "tls", username: DEMO_BOX_USER, password: "", folder: "INBOX", paused: false }, "save"),
    pause: (paused: boolean) => view && void put(settingsOf(view, demo, paused), "pause"),
    test: async () => {
      if (!view || busy) return
      setBusy("test")
      say()
      try {
        const r = await calls.http.post<{ msg?: string }>(`${path}/test`, settingsOf(view, demo, false), calls.quiet)
        setTested(r.data.msg || "Connected.")
      } catch (e) {
        setError(apiErrorMessage(e, "The mailbox couldn't be tested. Try again."))
      } finally {
        setBusy("")
      }
    },
    remove: () =>
      calls.confirm({
        title: "Disconnect the mailbox?",
        description: "Its messages stop arriving in triage, and its password is wiped. What already arrived stays.",
        confirmText: "Disconnect",
        destructive: true,
        onConfirm: async () => {
          setBusy("remove")
          say()
          try {
            await calls.http.delete(path, calls.quiet)
            read.keep({ connected: false })
          } catch (e) {
            setError(apiErrorMessage(e, "The mailbox couldn't be disconnected. Try again."))
          } finally {
            setBusy("")
          }
        },
      }),
  }
}

export type Mailbox = ReturnType<typeof useMailbox>

function MailForm({ mail, connected }: { mail: Mailbox; connected: boolean }) {
  const d = mail.draft!
  return (
    <form id={MAIL_FORM} className="grid min-w-0 gap-3 sm:grid-cols-2" autoComplete="off" onSubmit={(e) => (e.preventDefault(), void mail.save())}>
      <Field label="Mail server" className="sm:col-span-2">
        <Input value={d.host} onChange={(e) => mail.edit({ host: e.target.value })} placeholder="imap.example.com" autoComplete="off" spellCheck={false} />
      </Field>
      <div className="grid min-w-0 gap-2">
        <span className="text-sm font-medium" aria-hidden="true">Security</span>
        <Pick label="Security" value={d.tls} onChange={(v) => mail.edit({ tls: v })} options={MAIL_SECURITY} />
      </div>
      <Field label="Folder">
        <Input value={d.folder} onChange={(e) => mail.edit({ folder: e.target.value })} placeholder="INBOX" autoComplete="off" spellCheck={false} />
      </Field>
      <Field label="Username">
        <Input value={d.username} onChange={(e) => mail.edit({ username: e.target.value })} autoComplete="off" spellCheck={false} />
      </Field>
      {/* new-password: a browser fills a saved login into "current-password" and ignores "off" on a password. */}
      <Field label="Password" help={connected ? "Leave it blank to keep the saved password." : undefined}>
        <Input ref={mail.password} type="password" name="mailbox-secret" autoComplete="new-password" spellCheck={false} />
      </Field>
      {!connected && (
        <label className="flex items-center justify-between gap-3 text-sm sm:col-span-2">
          Start paused
          <Switch aria-label="Start paused" checked={d.paused} onCheckedChange={(v) => mail.edit({ paused: v === true })} />
        </label>
      )}
    </form>
  )
}

/** The Mail section of the triage sheet: connect a mailbox, then what it reads as, and its tools. */
export function MailSection({ mail, offline }: { mail: Mailbox; offline: boolean }) {
  const { view, draft, busy, demo } = mail
  const connected = !!view?.connected
  const off = offline || !!busy
  return (
    <section data-testid="triage-mail" aria-labelledby="triage-mail-title" className="min-w-0 space-y-3 border-t border-line pt-4">
      <div className="space-y-1">
        <h3 id="triage-mail-title" className="text-sm font-medium">Mail</h3>
        <p className="text-xs text-ink-2">Connect a mailbox and each message that arrives in it waits here as a request, from its sender.</p>
      </div>
      {mail.refused ? (
        <p className="text-sm text-ink-2" role={mail.refused.status === 403 ? undefined : "alert"}>
          {mail.refused.words}{" "}
          {mail.refused.status !== 403 && (
            <Button size="sm" variant="ghost" className={TAP} onClick={() => void mail.read.again()}>Try again</Button>
          )}
        </p>
      ) : !view ? (
        <p className="text-sm text-ink-3" aria-busy="true">Reading the mailbox…</p>
      ) : draft ? (
        <MailForm mail={mail} connected={connected} />
      ) : connected ? (
        <>
          <div className="min-w-0 space-y-1 rounded-md border border-line px-3 py-2.5">
            <p className="break-words text-sm font-medium">{view.connected_as ? `Connected as ${view.connected_as}` : `Connected to ${view.host ?? "the mail server"}`}</p>
            <p className="break-all text-xs text-ink-2">{[view.host, securityWords(view.tls), view.folder].filter(Boolean).join(" · ")}</p>
            <p className="text-xs text-ink-3">{checkedWords(view.last_polled_at)}</p>
          </div>
          {view.paused_reason && (
            <p data-testid="triage-mail-paused" className="rounded-md bg-warning/10 px-3 py-2 text-xs text-warning-ink">{pausedWords(view.paused_reason)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className={TAP} aria-label="Test the mailbox" onClick={() => void mail.test()} busy={busy === "test"} disabled={off}>Test</Button>
            <Button size="sm" variant="outline" className={TAP} onClick={() => mail.pause(!view.paused_reason)} busy={busy === "pause"} disabled={off}>{view.paused_reason ? "Resume" : "Pause"}</Button>
            {!demo && <Button size="sm" variant="outline" className={TAP} onClick={mail.change} disabled={off}>Change</Button>}
            <Button size="sm" variant="ghost" className={`${TAP} text-danger-ink`} onClick={mail.remove} busy={busy === "remove"} disabled={off}>Disconnect</Button>
          </div>
        </>
      ) : demo ? (
        <div className="space-y-2">
          <p className="text-xs text-ink-2">The demo connects a practice mailbox with three sample messages. No real mail is read, and no password is asked for.</p>
          <Button size="sm" variant="outline" className={TAP} onClick={mail.connectDemo} busy={busy === "save"} disabled={off}>Connect the practice mailbox</Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" className={TAP} onClick={mail.connect} disabled={offline}>Connect a mailbox</Button>
      )}
      {mail.tested && <p role="status" className="text-xs text-success-ink">{mail.tested}</p>}
      {mail.error && <p role="alert" className="text-xs text-danger-ink">{mail.error}</p>}
      {offline && view && !mail.refused && <p className="text-xs text-ink-3">You&apos;re offline: the mailbox waits for the network.</p>}
    </section>
  )
}

/** The form's actions, in the sheet's pinned footer (a drawer's on a phone). */
export function MailActions({ mail, offline }: { mail: Mailbox; offline: boolean }) {
  if (!mail.draft) return null
  return (
    <>
      <Button type="button" variant="ghost" aria-label="Cancel the mailbox" onClick={mail.cancel} disabled={mail.busy === "save"}>Cancel</Button>
      <Button type="submit" form={MAIL_FORM} busy={mail.busy === "save"} disabled={offline}>{mail.view?.connected ? "Save mailbox" : "Connect mailbox"}</Button>
    </>
  )
}
