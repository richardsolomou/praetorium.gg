import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { AbilitySummary, TransportRule } from './DatasheetPanel'
import { DatasheetUnit, datasheetUnit } from '../../../components/UnitFromVsData'
import { ruleUnitsQuery } from '../../../queries/references'
import type { VsDataUnits } from '../../../../shared/vsData'

it('explains a unit’s ability that the list’s detachment gives it by that detachment’s rule', () => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: { eightbound: { id: 'world-eaters.eightbound', sizes: [], models: [], options: [] } },
    aliases: {},
    abilities: {
      'world-eaters.possessed-slaughterband.brazen-fury': { blocks: [{ paragraph: [{ text: 'The detachment’s fury.' }] }], questions: [] },
    },
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  const text = '⟦2df30069:plain:47ec78527ac7a330⟧'
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: 'world-eaters-catalogue#eightbound' },
        createElement(AbilitySummary, {
          abilities: [{ id: 'brazen', kind: 'datasheet', name: 'Brazen Fury', description: text }],
          rules: [],
          detachmentRules: [{ id: 'slaughterband/brazen-fury', kind: 'detachment', name: 'Brazen Fury', description: text }],
          detachmentRuleOwners: { slaughterband: 'world-eaters-catalogue#@world-eaters.possessed-slaughterband' },
        }),
      ),
    ),
  )
  expect(markup).toContain('The detachment’s fury.')
})

it('explains a unit’s ability by the VS Data record it is before the words its text prints', () => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {},
    aliases: {},
    abilities: { 'world-eaters.blessings-of-khorne': { blocks: [{ paragraph: [{ text: 'Roll eight dice.' }] }], questions: [] } },
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AbilitySummary, {
        abilities: [
          {
            id: 'blessings',
            kind: 'datasheet',
            name: 'Blessings',
            description: '⟦2df30069:plain:47ec78527ac7a330⟧',
            vsDataId: 'world-eaters.blessings-of-khorne',
          },
        ],
        rules: [],
        catalogueId: 'world-eaters-catalogue',
      }),
    ),
  )
  expect(markup).toContain('Roll eight dice.')
})

it('lists the abilities a unit picks from in a section of their own, under the rule and alert of the pick', () => {
  const client = new QueryClient()
  const text = (words: string) => ({ blocks: [{ paragraph: [{ text: words }] }], questions: [] })
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    aliases: {},
    abilities: { stars: text('Re-roll 1s.'), triarch: text('Pick one each battle round.'), ld: text('Get +1 Ld.') },
  } satisfies VsDataUnits)
  const ability = (id: string, name: string, offers?: string[]) => ({
    id,
    name,
    description: null,
    kind: 'datasheet' as const,
    vsDataId: id,
    ...(offers ? { offers } : {}),
  })
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AbilitySummary, {
        abilities: [
          ability('stars', 'Phaeron of the Stars'),
          ability('triarch', 'Triarch Abilities', ['stars']),
          ability('ld', 'The Silent King'),
        ],
        rules: [],
        catalogueId: 'necrons',
        reminders: { active: () => false, onSelect: () => {} },
      }),
    ),
  )
  const shown = markup
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
  expect(shown).toBe(
    'Abilities The Silent King Get +1 Ld. Triarch Abilities 1 Pick one each battle round. Phaeron of the Stars Re-roll 1s.',
  )
  expect(markup).toContain('aria-label="Set alert for Triarch Abilities"')
})

describe('a unit’s ability the list’s detachment gives it', () => {
  const fury = 'world-eaters.possessed-slaughterband.brazen-fury'
  const summary = (text: string) => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
  const detachmentRules = [
    { id: 'slaughterband/brazen-fury', kind: 'detachment', name: 'Brazen Fury', detachmentId: 'slaughterband', vsDataId: fury },
  ]
  const detachmentRuleOwners = { slaughterband: 'world-eaters-catalogue#@world-eaters.possessed-slaughterband' }
  const render = (client: QueryClient, ability: Parameters<typeof AbilitySummary>[0]['abilities'][number], catalogueId: string) =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          DatasheetUnit.Provider,
          { value: 'world-eaters-catalogue#eightbound' },
          createElement(AbilitySummary, { abilities: [ability], rules: [], catalogueId, detachmentRules, detachmentRuleOwners }),
        ),
      ),
    )

  it('is read in the detachment’s rules version where it is the detachment rule’s own record', () => {
    const client = new QueryClient()
    client.setQueryData(ruleUnitsQuery(null).queryKey, { units: {}, aliases: {}, abilities: { [fury]: summary('The detachment’s fury.') } })
    client.setQueryData(ruleUnitsQuery('old').queryKey, { units: {}, aliases: {}, abilities: { [fury]: summary('The ally’s fury.') } })
    const markup = render(client, { id: 'brazen', kind: 'datasheet', name: 'Brazen Fury', description: null, vsDataId: fury }, 'old~ally')
    expect([markup.includes('The detachment’s fury.'), markup.includes('The ally’s fury.')]).toEqual([true, false])
  })

  it('is not a detachment rule of its name that names another record', () => {
    const client = new QueryClient()
    const units: VsDataUnits = {
      units: { eightbound: { id: 'world-eaters.eightbound', sizes: [], models: [], options: [] } },
      aliases: {},
      abilities: { [fury]: summary('The detachment’s fury.') },
    }
    client.setQueryData(ruleUnitsQuery(null).queryKey, units)
    const markup = render(
      client,
      {
        id: 'brazen',
        kind: 'datasheet',
        name: 'Brazen Fury',
        description: '⟦2df30069:plain:47ec78527ac7a330⟧',
        vsDataId: 'world-eaters.eightbound.brazen-fury',
      },
      'world-eaters-catalogue',
    )
    expect(markup).not.toContain('The detachment’s fury.')
  })
})

describe('the transport section of a unit VS Data both types the capacity of and summarises', () => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {
      blackstar: {
        id: 'host.blackstar',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 12, count: 'models', selectors: ['HOST INFANTRY'] }]] },
      },
    },
    abilities: {
      'host.blackstar.transport': { blocks: [{ paragraph: [{ text: 'This model can carry 12 HOST INFANTRY models.' }] }], questions: [] },
    },
    aliases: {},
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'blackstar') },
        createElement(TransportRule, { rule: true, catalogueId: 'cat', entryId: 'blackstar', abilities: [] }),
      ),
    ),
  )

  it('states the capacity by the Transport ability’s summary', () => {
    expect(markup).toContain('This model can carry 12 HOST INFANTRY models.')
  })

  it('leaves out the typed capacity the summary already states', () => {
    expect(markup).not.toContain('Carries ')
  })
})

/** The builder's transport section of a unit VS Data types as carrying 6 HOST INFANTRY with Firing Deck 7, beside these abilities. */
function impulsorTransport(abilities: { name: string }[]) {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: {
      impulsor: {
        id: 'host.impulsor',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 6, count: 'models', selectors: ['HOST INFANTRY'] }]], firingDeck: 7 },
      },
    },
    abilities: {},
    aliases: {},
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'impulsor') },
        createElement(TransportRule, { rule: false, catalogueId: 'cat', entryId: 'impulsor', abilities }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
}

it('states VS Data’s Firing Deck in the transport section of a unit that links no Firing Deck rule', () => {
  expect(impulsorTransport([])).toContain('Firing Deck 7')
})

it('states VS Data’s Firing Deck in the transport section where the unit’s Firing Deck rule gives another number', () => {
  expect(impulsorTransport([{ name: 'Firing Deck 6' }])).toContain('Firing Deck 7')
})

it('states a Firing Deck VS Data and the unit’s own rule agree on once across the panel’s abilities and transport', () => {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {
      impulsor: {
        id: 'host.impulsor',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 6, count: 'models', selectors: ['HOST INFANTRY'] }]], firingDeck: 7 },
      },
    },
    abilities: {},
    aliases: {},
  } satisfies VsDataUnits)
  const abilities = [{ id: 'firing-deck', kind: 'core' as const, name: 'Firing Deck 7', description: null }]
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'impulsor') },
        createElement(AbilitySummary, { abilities, rules: [] }),
        createElement(TransportRule, { rule: false, catalogueId: 'cat', entryId: 'impulsor', abilities }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
  expect(shown).toContain('Carries 6 HOST INFANTRY models.')
  expect(shown.match(/Firing Deck 7/g)).toHaveLength(1)
})

it('keeps VS Data’s Firing Deck in the transport section where the Transport summary replaces the typed capacity', () => {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {
      doomhammer: {
        id: 'host.doomhammer',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 26, count: 'models', selectors: ['HOST INFANTRY'] }]], firingDeck: 12 },
      },
    },
    abilities: {
      'host.doomhammer.transport': { blocks: [{ paragraph: [{ text: 'This model can carry 26 HOST INFANTRY models.' }] }], questions: [] },
    },
    aliases: {},
  } satisfies VsDataUnits)
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'doomhammer') },
        createElement(TransportRule, { rule: true, catalogueId: 'cat', entryId: 'doomhammer', abilities: [] }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
  expect(shown).toContain('This model can carry 26 HOST INFANTRY models.')
  expect(shown).not.toContain('Carries 26 HOST INFANTRY models.')
  expect(shown).toContain('Firing Deck 12')
})
