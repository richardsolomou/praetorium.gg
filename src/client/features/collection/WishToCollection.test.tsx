// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WishToCollection } from './WishToCollection'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  moveCollectionWishes: () => Promise.reject(new Error('The server is unavailable. Try again.')),
}))

let root: ReturnType<typeof createRoot> | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

/** A wishlist row's move for the one Immortals model the player wants. */
async function wishRow() {
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <WishToCollection entryId="immortals" name="Immortals" wanted={1} onShelf={0} labelled />
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  )
  return container
}

async function move(container: HTMLElement) {
  const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === 'Move Immortals to shelf')
  await act(async () => button!.click())
  return button!
}

const alert = () => document.body.querySelector('[role="alert"]')?.textContent

it('says beside the button when moving the one wanted model fails', async () => {
  const button = await move(await wishRow())
  // The button is also enabled for a moment before the move starts, so wait for what the move ends with.
  await vi.waitFor(() => expect(alert()).toBe('The server is unavailable. Try again.'))
  expect(button.disabled).toBe(false)
})
