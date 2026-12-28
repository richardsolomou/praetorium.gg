// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BattleView } from '../../../../core/battleView'
import { groupsQuery, homeGroupsQuery } from '../../../queries'
import { PlayWithGroup } from './PlayWithGroup'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const GROUP = 'regulars'
const people = ['me', 'bea', 'cal', 'dee'].map((id) => ({ id, name: id, image: null, colour: null }))
type Seating = { userId: string; side: 0 | 1 }

// The service: everyone asked for is seated together, or nobody is when a stranger has just taken a place by the link.
const service = vi.hoisted(() => ({ seated: [] as { userId: string; side: 0 | 1 }[], beaten: false }))
beforeEach(() => Object.assign(service, { seated: [], beaten: false }))
vi.mock('../../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../functions')>()),
  seatGroup: async ({ data }: { data: { seats: Seating[] } }) => {
    if (service.beaten) {
      service.seated.push({ userId: 'stranger', side: 1 })
      throw new Error('That place was just taken.')
    }
    service.seated.push(...data.seats)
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

async function setup() {
  const onFull = vi.fn()
  function Setup() {
    const [seated, setSeated] = useState<readonly Seating[]>([])
    const [picked, setPicked] = useState<string | null>(GROUP)
    const players = [{ id: 'me', side: 0, isViewer: true }, ...seated.map(({ userId, side }) => ({ id: userId, side, isViewer: false }))]
    return (
      <PlayWithGroup
        view={{ token: 'battle', players } as unknown as BattleView}
        open={[0, 2 - seated.length]}
        picked={picked}
        onPick={setPicked}
        onSeated={async () => setSeated([...service.seated])}
        onFull={onFull}
      >
        <p>Invite a friend</p>
      </PlayWithGroup>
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

  await pick('First opponent', 'bea')
  await pick('Second opponent', 'cal')
  await act(async () => [...container.querySelectorAll('button')].find((button) => /^\s*Add/.test(button.textContent))!.click())
  return { container, onFull }
}

it('closes once people from the group take every place', async () => {
  const { container, onFull } = await setup()
  await act(() => vi.waitFor(() => expect(onFull).toHaveBeenCalledOnce()))
  expect(service.seated).toEqual([
    { userId: 'bea', side: 1 },
    { userId: 'cal', side: 1 },
  ])
  expect(container.textContent).not.toContain('Invite a friend')
})

it('offers friends again when someone outside the group takes a place first', async () => {
  service.beaten = true
  const { container, onFull } = await setup()
  await act(() => vi.waitFor(() => expect(container.textContent).toContain('Invite a friend')))
  expect(container.querySelector('[data-group-seats]')).toBeNull()
  expect(onFull).not.toHaveBeenCalled()
})
