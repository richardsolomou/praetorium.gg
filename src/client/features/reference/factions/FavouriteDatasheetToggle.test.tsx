// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { favouriteDatasheetsKey, meKey } from '../../../queries/queryKeys'
import { FavouriteDatasheetToggle } from './FavouriteDatasheetToggle'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Neither side reaches the server: only the browser holds favourites, as the offline cache restores them.
vi.mock('../../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../functions')>()),
  me: () => new Promise(() => {}),
  favouriteDatasheets: () => new Promise(() => {}),
}))

function signedInHeart(client: QueryClient) {
  client.setQueryData(meKey(), { id: 'player' })
  return (
    <QueryClientProvider client={client}>
      <FavouriteDatasheetToggle entryId="necron-warriors" name="Necron Warriors" />
    </QueryClientProvider>
  )
}

it('hydrates the heart the server drew as loading when the offline cache has already restored favourites', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(signedInHeart(new QueryClient()))
  const restored = new QueryClient()
  restored.setQueryData(favouriteDatasheetsKey(), ['necron-warriors'])
  // A mismatch makes React throw the server's page away, and a press that landed on it with it.
  const mismatches: unknown[] = []

  await act(async () => {
    hydrateRoot(container, signedInHeart(restored), { onRecoverableError: (error) => mismatches.push(error) })
  })

  expect(mismatches).toEqual([])
  expect(container.querySelector('[aria-label="Remove Necron Warriors from favourite datasheets"]')).not.toBeNull()
})
