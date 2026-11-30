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
