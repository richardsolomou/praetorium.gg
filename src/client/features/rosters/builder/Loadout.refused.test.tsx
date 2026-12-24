// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { LoadoutUnit } from './loadoutModel'
import { Loadout } from './Loadout'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A datasheet with nothing on it but the army's rule, whose second option the side panel refuses. */
const SHEET = vi.hoisted(() => ({ name: 'Tactical Squad', profiles: [], keywordRules: [], abilities: [] }))
const DOCTRINES = vi.hoisted(() => ({
  rule: { id: 'army:Combat Doctrines', name: 'Combat Doctrines', source: 'Army rule', scope: 'unit', description: '' },
  options: ['Devastator Doctrine', 'Tactical Doctrine', 'Assault Doctrine'].map((label) => ({ label, effects: [] })),
  armyWide: true,
  limit: 1,
}))

vi.mock('../../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../queries')>()),
  loadoutDatasheetsQuery: () => ({ queryKey: ['loadout'], queryFn: async () => ({ selected: SHEET, available: SHEET }), enabled: true }),
  factionQuery: () => ({ queryKey: ['faction'], queryFn: async () => null }),
}))
vi.mock('../../../components/UnitFromVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../components/UnitFromVsData')>()),
  useVsDataUnit: () => null,
}))
vi.mock('./BaseSizes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./BaseSizes')>()),
  usePickBases: () => undefined,
}))
// The battle's reading of the rule as `useBattleChoices` gives it, whose own tests cover what it refuses: here, only that
// the pane hands its refusal on to the chips.
vi.mock('./BattleChoices', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./BattleChoices')>()),
  useBattleChoices: () => ({
    sheet: (sheet: unknown) => sheet,
    keywordRules: (rules: unknown) => rules,
    choices: [DOCTRINES],
    chosen: { 'Combat Doctrines': ['Devastator Doctrine'] },
    choose: () => undefined,
    locked: [],
    refused: { 'Combat Doctrines': ['Tactical Doctrine'] },
    unitPicks: {},
  }),
}))

it('disables on the datasheet a chip of the army’s pick that the side panel refuses', async () => {
  const unit = { entryId: 'squad', name: 'Tactical Squad', models: [], choices: [], size: { models: 5 } } as unknown as LoadoutUnit
  const container = document.createElement('div')
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <Loadout
          catalogueId="book"
          unit={unit}
          detachmentIds={[]}
          picks={[{ entryId: 'squad' }]}
          pickIndex={0}
          onChoose={() => undefined}
          onSpread={() => undefined}
          editable={false}
          embedded
          battleChoices="battle:test"
        />
      </QueryClientProvider>,
    )
  })
  const chip = (name: string) =>
    vi.waitFor(() => {
      const found = container.querySelector<HTMLButtonElement>(`[aria-label="Combat Doctrines"] [aria-label="${name}"]`)
      expect(found).not.toBeNull()
      return found!
    })
  const refused = await chip('Tactical Doctrine')
  const allowed = await chip('Assault Doctrine')
  expect([refused.disabled, allowed.disabled]).toEqual([true, false])
  act(() => root.unmount())
})
