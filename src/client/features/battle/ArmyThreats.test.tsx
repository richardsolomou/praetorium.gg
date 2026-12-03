// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { FrozenArmyRules } from '../../../core/commands'
import type { Army, Side } from '../../sides'
import { ArmyThreats } from './ArmyThreats'

const reads = vi.hoisted(() => ({ datasheets: (): Promise<unknown> => Promise.resolve([]), editions: ['mfm-1-6'] }))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {} } }))
vi.mock('../../queries', () => ({
  combatantDatasheetsQuery: () => ({ queryKey: ['datasheets'], queryFn: reads.datasheets, retry: false }),
  factionIndexQuery: () => ({
    queryKey: ['faction-index'],
    queryFn: async () => ({ factions: reads.editions.map((edition) => ({ id: `${edition}~faction`, edition: { id: edition } })) }),
  }),
}))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const frozenRules: FrozenArmyRules = {
  faction: { id: 'retired~faction', slug: 'faction', name: 'Faction', displayName: 'Faction', icon: null, detachments: [] },
  stratagems: [],
  keywordRules: [],
  dataslate: null,
}
const RETIRED = "The datasheets for this army's retired rules version are no longer available."
const RETRY = 'The datasheets could not be loaded. Try again shortly.'

async function threatsText({
  frozen = true,
  datasheets,
  editions,
}: {
  frozen?: boolean
  datasheets: () => Promise<unknown>
  editions: string[]
}) {
  Object.assign(reads, { datasheets, editions })
  const container = document.createElement('div')
  document.body.replaceChildren(container)
  const root = createRoot(container)
  const army = {
    playerName: 'Opponent',
    roster: {
      name: 'Army',
      text: '',
      fieldedAt: 1,
      built: { catalogueId: 'retired~faction', revision: 'rev', limit: 1000, detachmentIds: [], picks: [{ entryId: 'squad' }], units: [] },
      ...(frozen ? { frozenRules } : {}),
    },
    units: [
      {
        key: '0-squad',
        entryId: 'squad',
        name: 'Squad',
        points: 100,
        models: 5,
        alive: 5,
        damage: 0,
        destroyed: false,
        formation: 'battlefield',
      },
    ],
  } as unknown as Army
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ArmyThreats army={army} side={{ index: 1 } as Side} />
      </QueryClientProvider>,
    ),
  )
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Threats from Opponent\'s army"]')!.click())
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
  const text = document.body.textContent ?? ''
  await act(async () => root.unmount())
  return text
}

const failing = () => Promise.reject(new Error('timed out'))

it('keeps offering a retry while the frozen army’s rules version is still served', async () => {
  const text = await threatsText({ datasheets: failing, editions: ['retired', 'mfm-1-6'] })
  expect([text.includes(RETRY), text.includes(RETIRED)]).toEqual([true, false])
})

it('says the version is gone once the faction index proves it, even when the read answers with nothing', async () => {
  for (const datasheets of [failing, () => Promise.resolve([null])]) {
    const text = await threatsText({ datasheets, editions: ['mfm-1-6'] })
    expect([text.includes(RETIRED), text.includes('Try again')]).toEqual([true, false])
  }
})

it('never calls a live army’s failed read final', async () =>
  expect(await threatsText({ frozen: false, datasheets: failing, editions: ['mfm-1-6'] })).toContain(RETRY))
