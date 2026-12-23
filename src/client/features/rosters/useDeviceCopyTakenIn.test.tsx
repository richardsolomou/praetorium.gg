// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { emptyLocalState } from '../../../contracts/localState'
import { localWorkKey } from '../../queries/queryKeys'
import { useDeviceCopyTakenIn } from './useDeviceCopyTakenIn'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('waits for the edit this device still holds, so nothing acts on the older list the server drew', async () => {
  const client = new QueryClient()
  const work = emptyLocalState('player')
  work.documents['roster:army'] = { data: { updatedAt: 2 }, serverVersion: 1 }
  client.setQueryData(localWorkKey(), work)
  const container = document.createElement('div')
  const root = createRoot(container)
  function Builder({ updatedAt }: { updatedAt: number }) {
    return useDeviceCopyTakenIn('army', updatedAt) ? 'taken in' : 'waiting'
  }
  const open = (updatedAt: number) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Builder updatedAt={updatedAt} />
        </QueryClientProvider>,
      ),
    )
  await open(1)
  expect(container.textContent).toBe('waiting')
  await open(2)
  expect(container.textContent).toBe('taken in')
  await act(async () => root.unmount())
})
