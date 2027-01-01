// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { CombatRuleLabel, CombatRuleSummary, combatRuleVsDataId } from './CombatRuleLabel'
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

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** A client holding the rules version's VS Data summaries, by their ids. */
const summariesClient = (abilities: Record<string, string>) => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {},
    aliases: {},
    abilities: Object.fromEntries(
      Object.entries(abilities).map(([id, text]) => [id, { blocks: [{ paragraph: [{ text }] }], questions: [] }]),
    ),
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  return client
}

it('shows a description-free ability as the VS Data record its projection verified on the datasheet holding it', () => {
  const client = summariesClient({ 'host.walker.stomp': 'Enemy units nearby fall back.' })
  const rule = { id: 'roster:walker-stomp', name: 'Stomp', description: '', summaryVsDataId: 'host.walker.stomp' }
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(CombatRuleSummary, { rule, owners: { abilities: [], catalogueId: 'host' } }),
    ),
  )
  expect(markup).toContain('Enemy units nearby fall back.')
})

it.each([
  ['its VS Data record', '', 'Ranged attacks ignore cover.', true],
  ['its VS Data record before saved text', 'This unit adds 1 to its Hit rolls.', 'Ranged attacks ignore cover.', true],
  ['its saved text when there is no summary', 'This unit adds 1 to its Hit rolls.', 'This unit adds 1 to its Hit rolls.', false],
])('opens the rule tooltip with %s', async (_title, description, expected, hasSummary) => {
  const client = summariesClient(hasSummary ? { 'host.task-force.storm': 'Ranged attacks ignore cover.' } : {})
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          TooltipProvider,
          null,
          createElement(CombatRuleLabel, {
            side: 'Attacker',
            rule: { id: 'stratagem:host.task-force.storm', name: 'Storm', description },
            unit: null,
            owners: { abilities: [], catalogueId: 'host' },
          }),
        ),
      ),
    ),
  )
  const label = container.querySelector<HTMLButtonElement>('button[aria-label="Attacker Storm rules"]')!
  await act(async () => label.click())
  expect(document.body.textContent).toContain(expected)
  expect(document.body.textContent).not.toContain('No description available.')
  act(() => root.unmount())
  container.remove()
})

it.each([
  ['its own ability', [{ id: 'stomp', kind: 'datasheet', vsDataId: 'host.walker.stomp' }], 'host.walker.stomp'],
  [
    'an ability a Detachment grants it',
    [{ id: 'stomp', kind: 'upgrade', source: 'Forgepact', vsDataId: 'host.forgepact.stomp' }],
    undefined,
  ],
  ["a companion's ability, which its own datasheet holds", [{ id: 'other', kind: 'datasheet', vsDataId: 'host.leader.other' }], undefined],
] as const)('reads a unit rule frozen without its record by the VS Data record of %s alone', (_, abilities, expected) => {
  expect(combatRuleVsDataId({ id: 'unit:stomp' }, { abilities })).toBe(expected)
})

it('reads an ability by the record its projection verified before its owners', () =>
  expect(
    combatRuleVsDataId(
      { id: 'unit:stomp', summaryVsDataId: 'host.walker.stomp' },
      { abilities: [{ id: 'stomp', kind: 'datasheet', vsDataId: 'host.other.stomp' }] },
    ),
  ).toBe('host.walker.stomp'))
