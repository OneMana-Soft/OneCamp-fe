import * as React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'

// UX review A27 (slots.tsx:107-119, now ./dialogOutlet): a doc dialog whose code couldn't come drew
// nothing, so Version history, Lock or Move to looked dead. It is the app's lazy
// dialog now: it says it couldn't open, and closes.
const toast = vi.fn((_: { title: string }) => ({ dismiss: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: (t: { title: string }) => toast(t), useToast: () => ({ toast }) }))

import { registerDialog } from './registry'
import { DialogOutlet } from './dialogOutlet'

afterEach(() => {
  cleanup()
  toast.mockClear()
})

describe('a registered doc dialog whose code cannot come', () => {
  it('says "Couldn\'t open …" with its own name, and closes', async () => {
    registerDialog({ id: 'test.failing', what: 'version history', edition: 'both', load: () => Promise.reject(new Error('chunk')) })
    const onClose = vi.fn()
    render(<DialogOutlet id="test.failing" docId="doc-1" gate={{ ai: false }} onClose={onClose} />)
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(toast.mock.calls.map(([t]) => t.title)).toContain("Couldn't open version history")
  })

  it('draws the dialog once its code comes', async () => {
    const Dialog = ({ docId }: { docId: string; onClose(): void }) => <p>dialog of {docId}</p>
    registerDialog({ id: 'test.coming', what: 'the lock', edition: 'both', load: async () => ({ default: Dialog }) })
    const { findByText } = render(<DialogOutlet id="test.coming" docId="doc-2" gate={{ ai: false }} onClose={() => {}} />)
    expect(await findByText('dialog of doc-2')).toBeTruthy()
  })
})
