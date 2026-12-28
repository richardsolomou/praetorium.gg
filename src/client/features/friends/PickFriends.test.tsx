// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { friendshipsQuery } from '../../queries'
import { AddPeopleDialog } from './PickFriends'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ added: [] as string[][], refuseNext: true }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  addGroupMembers: async ({ data }: { data: { userIds: string[] } }) => {
    if (service.refuseNext) {
      service.refuseNext = false
      throw new Error('Could not add them.')
    }
    service.added.push(data.userIds)
  },
}))

let cleanup: (() => Promise<void>) | null = null
afterEach(async () => {
  await cleanup?.()
  cleanup = null
})

it('keeps who was picked when adding them is refused, then adds them and closes', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  const friends = ['Bea', 'Cal'].map((name) => ({ id: name.toLowerCase(), name, image: null }))
  queryClient.setQueryData(friendshipsQuery().queryKey, { friends, incoming: [], outgoing: [] } as never)
  function Page() {
    const [open, setOpen] = useState(true)
    return <AddPeopleDialog token="regulars" memberIds={['me', 'cal']} open={open} onOpenChange={setOpen} />
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Page />
      </QueryClientProvider>,
    ),
  )
  cleanup = async () => {
    await act(async () => root.unmount())
    container.remove()
    queryClient.clear()
  }
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim().endsWith(name))
  const press = (name: string) => act(async () => button(name)!.click())

  // Whoever is in the group already isn't offered.
  expect(button('Cal')).toBeUndefined()
  await press('Bea')
  await press('Add 1 friend')
  await act(() => vi.waitFor(() => expect(document.body.textContent).toContain('Could not add them.')))
  await press('Add 1 friend')
  await act(() => vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull()))
  expect(service.added).toEqual([['bea']])
})
