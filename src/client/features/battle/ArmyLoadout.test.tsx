// @vitest-environment happy-dom
import { battleStancesFixture, routineChoicesFixture } from '../../../core/combat.fixtures'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ComponentProps, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import type { Army } from '../../sides'
import type { UnitState } from '../../../core/battle'
import { ArmyLoadout } from './ArmyLoadout'

const BOOK = 'b654-a18a-ea1-3bf2'
const panels = vi.hoisted(() => [] as Record<string, unknown>[])
/** The squad as its battle froze it: the army's Battle Stances, and its own pick of one beside the army's. */
const routines = routineChoicesFixture.reading!.compiled!
const frozenSquad = {
  rules: [
    battleStancesFixture,
    {
      ...routineChoicesFixture,
      choiceRuleRecord: 'ability:test.routines',
      recordsUnitOption: true,
      reading: {
        ...routineChoicesFixture.reading!,
        compiled: { ...routines, choices: routines.choices.map((choice, index) => ({ ...choice, optionId: `routine-${index}` })) },
      },
    },
  ],
  battleChoiceAllowances: [],
  battleChoicePicks: [{ rule: 'Battle Stances', to: 'unit', source: 'Tactical Acumen' }],
  selected: { keywords: ['Infantry'] },
}

vi.mock('../../queries', () => ({
  setupPriceQuery: (built: { catalogueId: string }) => ({
    queryKey: ['price', built.catalogueId],
    queryFn: () =>
      built.catalogueId === 'legacy-rosters~army'
        ? Promise.reject(new RetiredRulesVersion('The rules version this army was played under is no longer available.'))
        : Promise.resolve({ units: [{ key: 0, entryId: 'lord', name: 'Skorpekh Lord' }] }),
  }),
  // No faction answers: the army's own rules version has left the snapshot.
  factionQuery: (catalogueId: string) => ({ queryKey: ['faction', catalogueId], queryFn: async () => null }),
  // Only the base rules version holds the book's Detachments.
  detachmentDetailQuery: (catalogueId: string, slug: string) => ({
    queryKey: ['detachment-detail', catalogueId, slug],
    queryFn: async () =>
      catalogueId === BOOK && slug === 'cursed-legion' ? { rules: [{ name: 'Cold Fervour', description: null }] } : null,
    enabled: Boolean(catalogueId && slug),
  }),
  // The army's other units, read for the picks they give: none here.
  combatantDatasheetsQuery: () => ({ queryKey: ['combatant-datasheets'], queryFn: async () => [] }),
  // Only the battle's frozen copy of the army reads a unit once its rules version has left the snapshot.
  combatantDatasheetQuery: (...args: unknown[]) => ({
    queryKey: ['combatant-datasheet', ...args],
    queryFn: async () => (args[7] ? frozenSquad : null),
  }),
  meQuery: () => ({ queryKey: ['me'], queryFn: async () => null }),
  battleChoicesQuery: (scope: string) => ({ queryKey: ['battle-choices', scope], queryFn: async () => null }),
}))
vi.mock('../rosters/builder/Loadout', () => ({ Loadout: ({ reference }: { reference?: ReactNode }) => reference ?? null }))
vi.mock('../rosters/builder/DatasheetPanel', () => ({
  DatasheetPanel: (props: Record<string, unknown>) => {
    panels.push(props)
    return null
  },
}))
vi.mock('../rosters/builder/UnitPhoto', () => ({ UnitPhoto: () => null }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('shows a unit whose rules version this device no longer holds as retired', async () => {
  const unit = { key: 'squad', entryId: 'squad', name: 'Squad', points: 100, models: 5 } as unknown as UnitState
  const army = {
    playerId: 'player',
    rosterId: 'roster',
    units: [unit],
    roster: { fieldedAt: 1, built: { catalogueId: 'legacy-rosters~army', detachmentIds: [], disposition: null, limit: 2000, picks: [] } },
  } as unknown as Army
  const { container, root } = await render(army, unit)
  await vi.waitFor(() =>
    expect(container.querySelector('[data-fielded-unit]')?.textContent).toContain(
      'The datasheet for the rules version this unit was played under is no longer available.',
    ),
  )
  act(() => root.unmount())
})

it("shows a frozen army's Detachment rules from the base rules version once its own has left the snapshot", async () => {
  const unit = { key: 'lord', entryId: 'lord', name: 'Skorpekh Lord', points: 95, models: 1 } as unknown as UnitState
  const detachment = { id: 'c4ee-83c7-812c-5ff0', slug: 'cursed-legion', name: 'Cursed Legion', vsDataId: 'necrons.cursed-legion' }
  const army = {
    playerId: 'player',
    rosterId: 'roster',
    units: [unit],
    roster: {
      fieldedAt: 1,
      built: { catalogueId: `mfm-1-6~${BOOK}`, detachmentIds: [detachment.id], disposition: null, limit: 2000, picks: [] },
      frozenRules: {
        faction: {
          id: `mfm-1-6~${BOOK}`,
          slug: `mfm-1-6~${BOOK}`,
          name: 'Xenos - Necrons',
          detachments: [{ ...detachment, points: 2, dispositions: [], exclusiveWith: [] }],
        },
        stratagems: [],
        keywordRules: [],
        dataslate: null,
      },
    },
  } as unknown as Army
  const { root } = await render(army, unit)
  await vi.waitFor(() =>
    expect(panels.at(-1)?.detachmentRules).toEqual([expect.objectContaining({ name: 'Cold Fervour', detachmentId: detachment.id })]),
  )
  expect(panels.at(-1)?.detachmentRuleOwners).toEqual({ [detachment.id]: `${BOOK}#@necrons.cursed-legion` })
  act(() => root.unmount())
})

it("records a unit's own pick from its battle's frozen copy once its rules version has left the snapshot", async () => {
  const unit = { key: 'squad', entryId: 'squad', name: 'Intercessor Squad', points: 80, models: 5 } as unknown as UnitState
  const army = {
    playerId: 'player',
    rosterId: 'roster',
    rosterSeq: 3,
    units: [unit],
    choiceUses: [],
    roster: {
      fieldedAt: 1,
      built: { catalogueId: 'legacy-rosters~army', detachmentIds: [], disposition: null, limit: 2000, picks: [{ entryId: 'squad' }] },
    },
  } as unknown as Army
  const battle = {
    status: 'playing' as const,
    round: 1,
    phase: 'command' as const,
    activePlayerId: 'player',
    firstPlayerId: 'player',
    players: [{ id: 'player', side: 0 }],
  }
  const recordChoice = vi.fn()
  const { container, root } = await render(army, unit, { battle, token: 'battle-token', recordChoice, choiceRound: 1 })
  const group = await vi.waitFor(() => {
    const found = container.querySelector('fieldset[aria-label="Battle Stances: Tactical Acumen, this unit only"]')
    expect(found).not.toBeNull()
    return found!
  })
  expect(container.querySelector('[data-fielded-unit]')).not.toBeNull()
  const advance = [...group.querySelectorAll('button')].find((button) => /advance/i.test(button.textContent ?? ''))!
  act(() => advance.click())
  expect(recordChoice).toHaveBeenCalledWith(
    expect.objectContaining({ rule: 'Battle Stances' }),
    expect.objectContaining({ option: expect.stringMatching(/advance stance/i) }),
    'squad',
  )
  act(() => root.unmount())
})

it('can record the typed unit option from its datasheet while a reminder is minimized', async () => {
  const unit = { key: 'squad', entryId: 'squad', name: 'Intercessor Squad', points: 80, models: 5 } as UnitState
  const army = {
    playerId: 'player',
    rosterId: 'roster',
    rosterSeq: 3,
    units: [unit],
    choiceUses: [],
    roster: {
      fieldedAt: 1,
      built: { catalogueId: 'legacy-rosters~army', detachmentIds: [], disposition: null, limit: 2000, picks: [{ entryId: 'squad' }] },
    },
  } as unknown as Army
  const battle = {
    status: 'playing' as const,
    round: 1,
    phase: 'fight' as const,
    activePlayerId: 'player',
    firstPlayerId: 'player',
    players: [{ id: 'player', side: 0 }],
  }
  const recordChoice = vi.fn()
  const { container, root } = await render(army, unit, {
    battle,
    token: 'battle-token',
    recordChoice,
    choiceRound: 1,
    choicesBlocked: true,
  })
  const chip = await vi.waitFor(() => {
    const option = container.querySelector<HTMLButtonElement>('button[aria-label="Guard Routine"]')
    expect(option?.disabled).toBe(false)
    return option!
  })
  act(() => chip.click())
  expect(recordChoice).toHaveBeenCalledWith(
    { rule: 'Routines', ruleRecord: 'ability:test.routines' },
    { option: 'Guard Routine', unitOptionId: 'routine-1' },
    'squad',
  )
  act(() => root.unmount())
})

async function render(army: Army, unit: UnitState, props: Partial<ComponentProps<typeof ArmyLoadout>> = {}) {
  const container = document.createElement('div')
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ArmyLoadout army={army} unit={unit} {...props} />
      </QueryClientProvider>,
    )
  })
  return { container, root }
}
