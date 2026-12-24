import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ArmyChoiceUse, UnitState } from '../../../core/battle'
import type { CombatRule } from '../../../core/combatRules'
import type { Army } from '../../sides'
import { combatantDatasheetsQuery, setupPriceQuery } from '../../queries'
import { normalisePicks } from '../rosters/rosterPicks'
import { ArmyChoiceUses } from './ArmyChoiceUses'

const doctrines: CombatRule = {
  id: 'army:doctrines',
  name: 'Battle Stances',
  source: 'Army rule',
  scope: 'unit',
  description:
    'At the start of the battle round, you can select one of the Battle Stances below. Until the end of the battle round, that Battle Stance is active for your army, and all units from your army that have the Battle Stances ability gain the relevant abilities shown below.\n\n### HOLD STANCE\n\n■ Ranged weapons equipped by models in this unit have the **[HEAVY]** ability.\n\n### ADVANCE STANCE\n\n■ Add 1 to the Toughness characteristic of models in this unit.',
}
const troops = {
  key: '0-troops',
  entryId: 'troops',
  name: 'Troops',
  points: 90,
  models: 5,
  wargear: [],
  destroyed: false,
} as unknown as UnitState
const built = {
  catalogueId: 'host',
  revision: 'abc',
  limit: 2_000,
  detachment: null,
  disposition: null,
  detachmentIds: [],
  picks: [{ entryId: 'troops', models: 5 }],
  units: [troops],
}
const army = {
  playerId: 'alice',
  playerName: 'Alice',
  played: true,
  roster: { name: 'Fielded', text: '', built },
  units: [troops],
  choiceUses: [],
} as unknown as Army

/** The row as a screen draws it after a refetch of datasheets it already read failed. */
const rowAfterFailedRefetch = () => {
  const queryClient = new QueryClient()
  const read = { catalogueId: 'host', detachmentIds: [], picks: built.picks, fielded: true, fieldedAt: undefined }
  const datasheets = combatantDatasheetsQuery({ ...read, pickIndices: [0], inactivePicks: [] })
  queryClient.setQueryData(datasheets.queryKey, [{ rules: [doctrines] }] as never)
  // As a failed refetch leaves it: the datasheets it read stay, beside the error.
  const query = queryClient.getQueryCache().find({ queryKey: datasheets.queryKey })!
  query.setState({ ...query.state, status: 'error', error: new Error('offline') })
  return panel(queryClient, army)
}

/** The side panel's rows for `shown`, as its player's device draws them in round 1, from the reads `queryClient` holds. */
const panel = (queryClient: QueryClient, shown: Army) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(ArmyChoiceUses, {
        army: shown,
        token: 'battle',
        battle: {
          status: 'playing',
          round: 1,
          phase: 'command',
          activePlayerId: shown.playerId,
          firstPlayerId: shown.playerId,
          players: [],
        },
        actionable: true,
        pending: false,
        send: () => {},
      }),
    ),
  )

describe('an army-wide pick row whose refetch fails', () => {
  // A second screen mounting the reads, as the phone's CP list does, refetches them, and a failed refetch keeps the data.
  it('keeps its options instead of saying the picks could not be loaded', () => {
    const markup = rowAfterFailedRefetch()
    expect([markup.includes('data-army-choice-uses'), markup.includes('could not be loaded')]).toEqual([true, false])
  })
})

describe("the side panel's rows for an army whose units pick on their own", () => {
  // A unit's own pick is made on its datasheet, so the panel shows the army's row alone: no line naming a unit, whether it
  // holds a pick (Strategic Acumen), has a use logged under it, or could get one from a giver (Master Tactician), and no
  // For a unit or giver to add one.
  it("shows only the army's row", () => {
    const entryIds = ['squad', 'captain', 'lieutenant']
    const names = ['Intercessor Squad', 'Captain', 'Lieutenant']
    const units = entryIds.map(
      (entryId, at) => ({ key: `${at}-${entryId}`, entryId, name: names[at], destroyed: false }) as unknown as UnitState,
    )
    const picks = entryIds.map((entryId) => ({ entryId, models: 1 }))
    const fielded = { ...built, picks, units }
    const logged: ArmyChoiceUse = {
      rule: 'Battle Stances',
      option: 'Hold Stance',
      round: 1,
      phase: 'command',
      turn: 'alice',
      unitKey: '0-squad',
    }
    const queryClient = new QueryClient()
    const read = { catalogueId: 'host', detachmentIds: [], picks, fielded: true, fieldedAt: undefined }
    queryClient.setQueryData(combatantDatasheetsQuery({ ...read, pickIndices: [0, 1, 2], inactivePicks: [] }).queryKey, [
      { rules: [doctrines] },
      { rules: [doctrines], battleChoicePicks: [{ rule: 'Battle Stances', to: 'unit', source: 'Strategic Acumen' }] },
      { rules: [doctrines], battleChoicePicks: [{ rule: 'Battle Stances', to: 'selected-friendly', source: 'Master Tactician' }] },
    ] as never)
    // Each battle unit priced to its pick, as a panel reading units' own picks would read them.
    const price = setupPriceQuery({ ...fielded, detachmentIds: [], fielded: { at: undefined } }, normalisePicks(picks))
    queryClient.setQueryData(price.queryKey, { units: entryIds.map((entryId, key) => ({ key, entryId })) } as never)
    const markup = panel(queryClient, {
      ...army,
      roster: { name: 'Fielded', text: '', built: fielded },
      units,
      choiceUses: [logged],
    })
    const groups = [...markup.matchAll(/<fieldset[^>]*aria-label="([^"]*)"/g)].map((match) => match[1])
    const unitWords = ['Intercessor Squad', 'Captain', 'Lieutenant', 'Strategic Acumen', 'Master Tactician', 'For a unit']
    expect([groups, unitWords.filter((word) => markup.includes(word))]).toEqual([['Battle Stances for the army'], []])
  })
})
