// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { BattleView } from '../../../../core/battleView'
import { groupsQuery, homeGroupsQuery } from '../../../queries'
import { PlayWithGroup } from './PlayWithGroup'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const GROUP = 'regulars'
const people = ['me', 'bea', 'cal', 'dee'].map((id) => ({ id, name: id, image: null, colour: null }))
type Seating = { userId: string; side: 0 | 1 }

// The service: it seats people in turn, so a refusal part way leaves whoever came before it seated.
const service = vi.hoisted(() => ({ seated: [] as { userId: string; side: 0 | 1 }[], refuse: null as string | null }))
vi.mock('../../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../functions')>()),
  seatGroup: async ({ data }: { data: { seats: Seating[] } }) => {
    for (const seat of data.seats) {
      if (service.refuse === seat.userId) {
        service.refuse = null
        throw new Error('That place was just taken.')
      }
      service.seated.push(seat)
    }
    return { battleId: 'battle' }
  },
}))
vi.mock('../../../components/SearchableSelect', () => ({
  SearchableSelect: ({
    ariaLabel,
    groups,
    value,
    onValueChange,
  }: {
    ariaLabel: string
    groups: { items: { value: string; label: string }[] }[]
    value: string
    onValueChange: (value: string) => void
  }) => (
    <select aria-label={ariaLabel} value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="">Nobody</option>
      {groups.flatMap(({ items }) =>
        items.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        )),
      )}
    </select>
  ),
}))

let cleanup: (() => Promise<void>) | null = null
afterEach(async () => {
  await cleanup?.()
  cleanup = null
})

it('fills only the place left after a refusal part way, and closes once every place is taken', async () => {
  service.refuse = 'cal'
  const onFull = vi.fn()
  function Setup() {
    const [seated, setSeated] = useState<readonly Seating[]>([])
    const players = [{ id: 'me', side: 0, isViewer: true }, ...seated.map(({ userId, side }) => ({ id: userId, side, isViewer: false }))]
    return (
      <PlayWithGroup
        view={{ token: 'battle', players } as unknown as BattleView}
        open={[0, 2 - seated.length]}
        picked={GROUP}
        onPick={() => undefined}
        onSeated={async () => setSeated([...service.seated])}
        onFull={onFull}
      />
    )
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  queryClient.setQueryData(groupsQuery().queryKey, [
    { token: GROUP, name: 'Regulars', createdAt: 1, lastBattleAt: null, ownMember: { status: 'accepted' } },
  ] as never)
  queryClient.setQueryData(homeGroupsQuery([GROUP]).queryKey, [{ token: GROUP, members: people }] as never)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Setup />
      </QueryClientProvider>,
    ),
  )
  cleanup = async () => {
    await act(async () => root.unmount())
    container.remove()
    queryClient.clear()
  }
  const pick = (label: string, id: string) =>
    act(async () => {
      const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
      select.value = id
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  const add = () => act(async () => [...container.querySelectorAll('button')].find((button) => /^\s*Add/.test(button.textContent))!.click())

  await pick('First opponent', 'bea')
  await pick('Second opponent', 'cal')
  await add()
  await act(() => vi.waitFor(() => expect(container.textContent).toContain('That place was just taken.')))
  expect(service.seated).toEqual([{ userId: 'bea', side: 1 }])
  expect(onFull).not.toHaveBeenCalled()

  await add()
  await act(() => vi.waitFor(() => expect(onFull).toHaveBeenCalledOnce()))
  expect(service.seated).toEqual([
    { userId: 'bea', side: 1 },
    { userId: 'cal', side: 1 },
  ])
})
