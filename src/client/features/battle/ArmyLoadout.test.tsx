// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import type { Army } from '../../sides'
import type { UnitState } from '../../../core/battle'
import { ArmyLoadout } from './ArmyLoadout'

vi.mock('../../queries', () => ({
  setupPriceQuery: () => ({
    queryKey: ['price'],
    queryFn: () => Promise.reject(new RetiredRulesVersion('The rules version this army was played under is no longer available.')),
  }),
  factionQuery: () => ({ queryKey: ['faction'], queryFn: async () => null }),
}))
vi.mock('../rosters/builder/Loadout', () => ({ Loadout: () => null }))
vi.mock('../rosters/builder/DatasheetPanel', () => ({ DatasheetPanel: () => null }))
vi.mock('../rosters/builder/UnitPhoto', () => ({ UnitPhoto: () => null }))
vi.mock('../rosters/builder/useDetachmentRules', () => ({ useDetachmentRules: () => undefined, detachmentRuleOwners: () => undefined }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('shows a unit whose rules version this device no longer holds as retired', async () => {
  const unit = { key: 'squad', entryId: 'squad', name: 'Squad', points: 100, models: 5 } as unknown as UnitState
  const army = {
    playerId: 'player',
    rosterId: 'roster',
    units: [unit],
    roster: { fieldedAt: 1, built: { catalogueId: 'legacy-rosters~army', detachmentIds: [], disposition: null, limit: 2000, picks: [] } },
  } as unknown as Army
  const container = document.createElement('div')
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ArmyLoadout army={army} unit={unit} />
      </QueryClientProvider>,
    )
  })
  await vi.waitFor(() =>
    expect(container.querySelector('[data-fielded-unit]')?.textContent).toContain(
      'The datasheet for the rules version this unit was played under is no longer available.',
    ),
  )
  act(() => root.unmount())
})
