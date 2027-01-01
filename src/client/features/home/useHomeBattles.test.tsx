// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Battle } from '../battles/battle'
import { useHomeBattles } from './useHomeBattles'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOW = Date.now()
const battle = (token: string, status: Battle['status']) => ({ token, status, lastActivity: NOW }) as unknown as Battle

// The service: a first page of games set up since the last one played, and the one before only a filtered read reaches.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  myBattles: async ({ data }: { data: { filter?: { status?: { in: string[] } } } }) =>
    data.filter?.status?.in.includes('finished')
      ? { battles: [battle('last', 'finished'), battle('before', 'finished')], nextCursor: null }
      : { battles: [battle('one', 'setup'), battle('last', 'finished'), battle('two', 'setup')], nextCursor: { at: 1, id: 'two' } },
}))

it('finds the last games played behind a page of unfinished ones', async () => {
  const container = document.createElement('div')
  const root = createRoot(container)
  function LastPlayed() {
    return useHomeBattles(NOW)
      .finished.map(({ token }) => token)
      .join()
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <LastPlayed />
      </QueryClientProvider>,
    ),
  )
  await vi.waitFor(() => act(async () => expect(container.textContent).toBe('last,before')))
  await act(async () => root.unmount())
})
