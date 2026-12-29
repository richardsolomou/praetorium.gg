// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { lazyDialog } from './lazyDialog'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

let cleanup: (() => Promise<void>) | null = null
afterEach(async () => {
  await cleanup?.()
  cleanup = null
})

it('closes with a message when its download fails, keeps the page, and opens on the next press', async () => {
  let online = false
  const load = vi.fn(async () => {
    if (!online) throw new TypeError('Failed to fetch dynamically imported module: /assets/part.js')
    return ({ open }: { open: boolean; onClose: () => void }) => (open ? <p>The dialog</p> : null)
  })
  const { LazyDialog } = lazyDialog(load, {
    title: () => 'Part',
    loading: 'Loading…',
    failed: 'It could not load.',
    shown: ({ open }) => open,
  })
  function Page() {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <LazyDialog open={open} onClose={() => setOpen(false)} />
      </>
    )
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<Page />))
  cleanup = async () => {
    await act(async () => root.unmount())
    container.remove()
  }
  expect(load).not.toHaveBeenCalled()
  const press = () => act(async () => container.querySelector('button')!.click())

  await press()
  await act(() => vi.waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith('It could not load.')))
  expect(container.querySelector('button')).not.toBeNull()
  // Closed, it waits for a press rather than asking again.
  expect(load).toHaveBeenCalledOnce()

  online = true
  await press()
  await act(() => vi.waitFor(() => expect(container.textContent).toContain('The dialog')))
})
