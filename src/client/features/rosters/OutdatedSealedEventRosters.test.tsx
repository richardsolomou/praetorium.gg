// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { expect, it } from 'vitest'
import { outdatedSealedEventEntriesQuery } from '../../queries'
import { ScreenHydration } from '../shell/ScreenHydration'
import { OutdatedSealedEventRosters } from './OutdatedSealedEventRosters'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const page = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <ScreenHydration>
      <footer>
        <OutdatedSealedEventRosters rosterId="alpha" saved />
      </footer>
    </ScreenHydration>
  </QueryClientProvider>
)

it('keeps the page the server drew when the answer arrives before the browser takes it over', async () => {
  const container = document.createElement('div')
  container.innerHTML = renderToString(page(new QueryClient()))
  const drawn = container.querySelector('footer')
  const browser = new QueryClient()
  browser.setQueryData(outdatedSealedEventEntriesQuery('alpha').queryKey, [
    { token: 'event', name: 'Winter event', group: { token: 'club', name: 'Club' } },
  ])
  const redrawn: unknown[] = []

  await act(async () => void hydrateRoot(container, page(browser), { onRecoverableError: (error) => redrawn.push(error) }))

  expect(redrawn).toEqual([])
  expect(container.querySelector('footer')).toBe(drawn)
  expect(container.querySelector('button')?.textContent).toContain('Update sealed roster')
})
