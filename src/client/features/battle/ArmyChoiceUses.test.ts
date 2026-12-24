import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { CombatRule } from '../../../core/combatRules'
import type { Army } from '../../sides'
import { combatantDatasheetsQuery } from '../../queries'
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
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(ArmyChoiceUses, {
        army,
        token: 'battle',
        battle: { status: 'playing', round: 1, phase: 'command', activePlayerId: army.playerId, firstPlayerId: army.playerId, players: [] },
        actionable: true,
        pending: false,
        send: () => {},
      }),
    ),
  )
}

describe('an army-wide pick row whose refetch fails', () => {
  // A second screen mounting the reads, as the phone's CP list does, refetches them, and a failed refetch keeps the data.
  it('keeps its options instead of saying the picks could not be loaded', () => {
    const markup = rowAfterFailedRefetch()
    expect([markup.includes('data-army-choice-uses'), markup.includes('could not be loaded')]).toEqual([true, false])
  })
})
