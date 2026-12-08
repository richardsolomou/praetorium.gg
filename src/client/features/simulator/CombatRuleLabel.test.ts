import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { CombatRuleSummary, combatRuleVsDataId, summarizedRule } from './CombatRuleLabel'
import { ruleUnitsQuery } from '../../queries/references'
import type { VsDataUnits } from '../../../shared/vsData'

it('shows the VS Data summary of a Detachment rule no card prints', () => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {},
    aliases: {},
    abilities: { 'host.forgepact.targeting-aura': { blocks: [{ paragraph: [{ text: 'Nearby units aim truer.' }] }], questions: [] } },
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  const rule = {
    id: 'detachment:forgepact:Targeting (Aura)',
    name: 'Targeting (Aura)',
    description: '',
    vsDataId: 'host.forgepact.targeting-aura',
  }
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(CombatRuleSummary, { rule, owners: { abilities: [], catalogueId: 'host' } }),
    ),
  )
  expect(markup).toContain('Nearby units aim truer.')
})

it.each(['host.task-force.storm', 'host.task-force:storm'])(
  'shows a Stratagem as its VS Data record by its id %s, whatever its words',
  (vsDataId) => {
    const client = new QueryClient()
    const units: VsDataUnits = {
      units: {},
      aliases: {},
      abilities: { [vsDataId]: { blocks: [{ paragraph: [{ text: 'Ranged attacks ignore cover.' }] }], questions: [] } },
    }
    client.setQueryData(ruleUnitsQuery(null).queryKey, units)
    const rule = { id: `stratagem:${vsDataId}`, name: 'Storm', description: '⟦00000000:plain:0000000000000000⟧' }
    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(CombatRuleSummary, { rule, owners: { abilities: [], catalogueId: 'host' } }),
      ),
    )
    expect(markup).toContain('Ranged attacks ignore cover.')
  },
)

it('shows a description-free ability as the VS Data record its projection verified on the datasheet holding it', () => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {},
    aliases: {},
    abilities: { 'host.walker.stomp': { blocks: [{ paragraph: [{ text: 'Enemy units nearby fall back.' }] }], questions: [] } },
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  const rule = summarizedRule({ id: 'roster:walker-stomp', name: 'Stomp', description: '' }, { 'roster:walker-stomp': 'host.walker.stomp' })
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(CombatRuleSummary, { rule, owners: { abilities: [], catalogueId: 'host' } }),
    ),
  )
  expect(markup).toContain('Enemy units nearby fall back.')
})

it('keeps a rule its own VS Data record keys combat by', () => {
  const rule = { id: 'army:host.oath', vsDataId: 'host.oath' }
  expect(summarizedRule(rule, { 'army:host.oath': 'host.other' })).toBe(rule)
})

it.each([
  ['its own ability', [{ id: 'stomp', kind: 'datasheet', vsDataId: 'host.walker.stomp' }], 'host.walker.stomp'],
  [
    'an ability a Detachment grants it',
    [{ id: 'stomp', kind: 'upgrade', source: 'Forgepact', vsDataId: 'host.forgepact.stomp' }],
    undefined,
  ],
  ["a companion's ability, which its own datasheet holds", [{ id: 'other', kind: 'datasheet', vsDataId: 'host.leader.other' }], undefined],
] as const)('reads a unit rule by the VS Data record of %s alone', (_, abilities, expected) => {
  expect(combatRuleVsDataId({ id: 'unit:stomp' }, { abilities })).toBe(expected)
})

it('reads a Stratagem holding neither words nor a VS Data id by its id', () => {
  expect(combatRuleVsDataId({ id: 'stratagem:host.task-force:storm' }, { abilities: [] })).toBe('host.task-force:storm')
})
