// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WishToCollection } from './WishToCollection'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The player's saved shelf and wishlist, and whether every write fails as it does while the server is down. */
type Saved = { shelf: Record<string, number>; wishes: Record<string, number>; down: boolean }
const { server, write } = vi.hoisted(() => {
  const saved: Saved = { shelf: {}, wishes: {}, down: false }
  return {
    server: saved,
    /** One collection write, refused while the server is down, as a server function answers. */
    write:
      <T,>(apply: (data: T) => void) =>
      async ({ data }: { data: T }) => {
        if (saved.down) throw new Error('The server is unavailable. Try again.')
        apply(data)
      },
  }
})
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  setOwned: write(({ entryId, owned }: { entryId: string; owned: boolean }) => {
    if (owned) server.shelf[entryId] ??= 1
    else delete server.shelf[entryId]
  }),
  setCollectionModels: write(({ entryId, models }: { entryId: string; models: number }) => void (server.shelf[entryId] = models)),
  setCollectionWanted: write(({ entryId, wanted }: { entryId: string; wanted: number }) => {
    if (wanted) server.wishes[entryId] = wanted
    else delete server.wishes[entryId]
  }),
  moveCollectionWishes: write(({ entryId, models }: { entryId: string; models: number }) => {
    const onShelf = (server.shelf[entryId] ?? 0) + models
    const wanted = (server.wishes[entryId] ?? 0) - models
    // The server refuses a move past the cap or beyond the wish, changing neither list.
    if (onShelf > 10_000 || wanted < 0) throw new Error('Product move_collection_wishes refused')
    server.shelf[entryId] = onShelf
    if (wanted) server.wishes[entryId] = wanted
    else delete server.wishes[entryId]
  }),
}))

let root: ReturnType<typeof createRoot> | undefined
beforeEach(() => {
  server.shelf = {}
  server.wishes = {}
  server.down = false
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

/** A wishlist row's move for the one Immortals model the player wants, with `onShelf` already counted. */
async function wishRow(onShelf: number) {
  if (onShelf) server.shelf.immortals = onShelf
  server.wishes.immortals = 1
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () =>
    root!.render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <WishToCollection entryId="immortals" name="Immortals" wanted={1} onShelf={onShelf} labelled />
        </TooltipProvider>
      </QueryClientProvider>,
    ),
  )
  return container
}

async function move(container: HTMLElement) {
  const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === 'Move Immortals to shelf')
  await act(async () => button!.click())
  await vi.waitFor(() => expect(button!.disabled).toBe(false))
}

const saved = () => ({ shelf: server.shelf, wishes: server.wishes })
const alert = () => document.body.querySelector('[role="alert"]')?.textContent

it('says beside the button when moving the one wanted model fails, and keeps the wish', async () => {
  const row = await wishRow(0)
  server.down = true
  await move(row)
  expect(alert()).toBe('The server is unavailable. Try again.')
  expect(saved()).toEqual({ shelf: {}, wishes: { immortals: 1 } })
})

it('refuses to move a wanted model onto a full shelf, losing nothing', async () => {
  const row = await wishRow(10_000)
  await move(row)
  expect(alert()).toBe('Your shelf already counts 10,000 of these models, the most it holds.')
  expect(saved()).toEqual({ shelf: { immortals: 10_000 }, wishes: { immortals: 1 } })
})
