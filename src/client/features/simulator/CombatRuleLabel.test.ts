import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { CombatRuleSummary } from './CombatRuleLabel'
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
