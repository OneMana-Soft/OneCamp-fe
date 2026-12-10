"use client"

import * as React from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils/helpers/cn'
import { typedLinkHref } from '@/lib/links/typedLinkHref'
import { lazyPiece } from '@/lib/lazy/lazyPiece'
import { OverlayUnavailable } from '@/lib/lazy/overlayUnavailable'

interface LinkEditorProps extends React.HTMLAttributes<HTMLDivElement> {
  defaultUrl?: string
  defaultText?: string
  onSave: (url: string, text?: string) => void
  /** Leaves the form with nothing changed (Cancel, Escape). */
  onCancel?: () => void
  /** On a phone (components/ui/overlayMode): the form is the house sheet, not a card under the link. */
  sheet?: boolean
}

// Phone overlays are drawers (UXA2-2, review issue 1): on a phone the form is
// the house sheet (components/ui/responsive-sheet), its code coming with the
// first one opened there, as SuggestComposer's does. When it can't come (no
// network), it says so, as every lazy overlay does, and the form closes.
function SheetUnavailable({ onClose }: { onClose: () => void }) {
  return <OverlayUnavailable title="Couldn't open the link form" onClose={onClose} />
}
const ResponsiveSheet = lazyPiece(() => import('@/components/ui/responsive-sheet'), { failed: SheetUnavailable })

/**
 * The link's form: where it goes and what it says, Save and Cancel (N48).
 * There is no "open in a new tab" switch (D25): a link to another site always
 * opens in a new tab, and the app's own links in the app.
 *
 * The address is taken as people type it (typedLinkHref): "onecamp.dev" gains
 * https://, the app's own "/app/…" stays. What isn't a link is said under the
 * field in the app's words, never the browser's bubble: type="url" refused
 * both of those, in the browser's own US copy. The field and its words are
 * written out as components/ui/field draws them, not imported: the form loads
 * with the link bar, and Field is a chunk of its own on the pages the bar
 * loads in (8 more copies of it).
 *
 * On a phone (`sheet`) the form is the house sheet: its title says what it
 * does, Cancel and Save are in its pinned footer (Save sends the form by its
 * id), and its fields are a finger's height, at 16px, so iOS doesn't zoom in
 * on the address. The sheet's own close (its grabber, the scrim, Escape) is
 * Cancel.
 */
export const LinkEditBlock = React.forwardRef<HTMLDivElement, LinkEditorProps>(({ onSave, onCancel, defaultUrl, defaultText, className, sheet }, ref) => {
  const formRef = React.useRef<HTMLFormElement>(null)
  const urlRef = React.useRef<HTMLInputElement>(null)
  const [url, setUrl] = React.useState(defaultUrl || '')
  const [text, setText] = React.useState(defaultText || '')
  const id = React.useId()

  React.useEffect(() => {
    urlRef.current?.focus()
    urlRef.current?.select()
  }, [])

  const [error, setError] = React.useState<string | null>(null)

  const handleSave = React.useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      const href = typedLinkHref(url)
      if (!href) {
        setError(url.trim() ? "That isn't a web, email or phone link." : 'Add a link first.')
        urlRef.current?.focus()
        return
      }
      onSave(href, text)
    },
    [onSave, url, text],
  )

  React.useImperativeHandle(ref, () => formRef.current as unknown as HTMLDivElement)

  const actions = (
    <>
      {onCancel ? (
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      ) : null}
      <Button type="submit" form={`${id}-form`} size="sm">
        Save
      </Button>
    </>
  )

  const form = (
    <form
      id={`${id}-form`}
      ref={formRef}
      noValidate
      onSubmit={handleSave}
      data-escape-own=""
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onCancel?.()
        }
      }}
      className={cn('space-y-3', className)}
    >
      <div className="space-y-1">
        <Label htmlFor={`${id}-url`} className="text-meta font-medium text-ink-2">
          Link
        </Label>
        <Input
          id={`${id}-url`}
          ref={urlRef}
          type="text"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://"
          dense={!sheet}
          value={url}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-url-error` : undefined}
          onChange={(e) => {
            setError(null)
            setUrl(e.target.value)
          }}
        />
        <p id={`${id}-url-error`} aria-live="polite" className={cn('text-xs font-medium text-danger-ink text-pretty', !error && 'hidden')}>
          {error}
        </p>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${id}-text`} className="text-meta font-medium text-ink-2">
          Text
        </Label>
        <Input id={`${id}-text`} dense={!sheet} type="text" placeholder="What the link says" value={text} onChange={(e) => setText(e.target.value)} />
      </div>

      {sheet ? null : <div className="flex justify-end gap-2">{actions}</div>}
    </form>
  )

  if (!sheet) return form
  return (
    <React.Suspense fallback={null}>
      <ResponsiveSheet title={defaultUrl ? 'Edit link' : 'Add a link'} onClose={() => onCancel?.()} footer={actions}>
        {form}
      </ResponsiveSheet>
    </React.Suspense>
  )
})

LinkEditBlock.displayName = 'LinkEditBlock'
