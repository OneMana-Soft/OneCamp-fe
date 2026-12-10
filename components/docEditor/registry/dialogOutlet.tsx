"use client"

/**
 * A registered dialog, by id, over a doc (the registry's third outlet, beside
 * slots.tsx's SlotOutlet and PanelOutlet). A file of its own: only the doc's
 * view opens a dialog, and slots.tsx is in the app's shell (the right panel
 * draws a PanelOutlet), so every page carried this code it never ran.
 */

import * as React from 'react'
import { dialogFor, type EditionGate } from './registry'
import type { DialogSpec } from './types'
import { Contained, useRegistryVersion } from './slots'
import { lazyDialog } from '@/lib/lazy/lazyDialog'

type DialogLoader = DialogSpec['load']
type DialogProps = { docId: string; onClose(): void }
// One lazy dialog per loader, for the page's life, as the slots' pieces.
const dialogs = new WeakMap<DialogLoader, React.FC<DialogProps>>()
function dialogOf(spec: DialogSpec): React.FC<DialogProps> {
  let d = dialogs.get(spec.load)
  if (!d) {
    d = lazyDialog<DialogProps>(() => spec.load().then((m) => m.default), spec.what)
    dialogs.set(spec.load, d)
  }
  return d
}

/**
 * A registered dialog, by id, over a doc. Asked for, it is the app's lazy
 * dialog (lib/lazy/lazyDialog): one whose code can't come says "Couldn't open
 * version history" and closes, and the next ask tries again. A bare lazy
 * piece drew nothing, so Version history, Lock or Move to looked dead.
 */
export function DialogOutlet({ id, docId, gate, onClose }: { id: string; docId: string; gate: EditionGate; onClose(): void }) {
  useRegistryVersion()
  const spec = dialogFor(id, gate)
  if (!spec) return null
  const D = dialogOf(spec)
  return (
    <Contained id={`dialog:${id}`}>
      <D docId={docId} onClose={onClose} />
    </Contained>
  )
}
