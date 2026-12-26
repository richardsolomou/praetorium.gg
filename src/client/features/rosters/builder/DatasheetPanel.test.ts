import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { AbilitySummary, TransportRule } from './DatasheetPanel'
import { DatasheetUnit, datasheetUnit } from '../../../components/UnitFromVsData'
import { ruleUnitsQuery } from '../../../queries/references'
import type { VsDataUnits } from '../../../../shared/vsData'

const summary = (text: string) => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })

/** `children` on the datasheet of `unit`, where VS Data holds `data`. */
function shownOn(unit: string | null, data: Partial<VsDataUnits>, ...children: ReactNode[]) {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, { units: {}, aliases: {}, abilities: {}, ...data })
  return renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(DatasheetUnit.Provider, { value: unit }, ...children)),
  )
}
const words = (markup: string) => markup.replaceAll(/<[^>]+>/g, '')
/** A unit VS Data types as carrying `limit` HOST INFANTRY models. */
const transport = (name: string, limit: number, firingDeck?: number): VsDataUnits['units'] => ({
  [name]: {
    id: `host.${name}`,
    sizes: [1],
    models: [],
    options: [],
    transport: { loads: [[{ limit, count: 'models', selectors: ['HOST INFANTRY'] }]], ...(firingDeck ? { firingDeck } : {}) },
  },
})
const eightbound: VsDataUnits['units'] = { eightbound: { id: 'world-eaters.eightbound', sizes: [], models: [], options: [] } }

it('explains a unit’s ability that the list’s detachment gives it by that detachment’s rule', () => {
  const text = '⟦2df30069:plain:47ec78527ac7a330⟧'
  const markup = shownOn(
    'world-eaters-catalogue#eightbound',
    { units: eightbound, abilities: { 'world-eaters.possessed-slaughterband.brazen-fury': summary('The detachment’s fury.') } },
    createElement(AbilitySummary, {
      abilities: [{ id: 'brazen', kind: 'datasheet', name: 'Brazen Fury', description: text }],
      rules: [],
      detachmentRules: [{ id: 'slaughterband/brazen-fury', kind: 'detachment', name: 'Brazen Fury', description: text }],
      detachmentRuleOwners: { slaughterband: 'world-eaters-catalogue#@world-eaters.possessed-slaughterband' },
    }),
  )
  expect(markup).toContain('The detachment’s fury.')
})

it('explains a unit’s ability by the VS Data record it is before the words its text prints', () => {
  const markup = shownOn(
    null,
    { abilities: { 'world-eaters.blessings-of-khorne': summary('Roll eight dice.') } },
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
  )
  expect(markup).toContain('Roll eight dice.')
})

it('lists the abilities a unit picks from in a section of their own, under the rule and alert of the pick', () => {
  const ability = (id: string, name: string, offers?: string[]) => ({
    id,
    name,
    description: null,
    kind: 'datasheet' as const,
    vsDataId: id,
    ...(offers ? { offers } : {}),
  })
  const markup = shownOn(
    null,
    { abilities: { stars: summary('Re-roll 1s.'), triarch: summary('Pick one each battle round.'), ld: summary('Get +1 Ld.') } },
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
      units: eightbound,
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

it.each([
  { unit: 'a unit', name: 'blackstar', limit: 12, firingDeck: undefined },
  { unit: 'a unit with a Firing Deck, which it keeps', name: 'doomhammer', limit: 26, firingDeck: 12 },
])('states the capacity once, by the Transport ability’s summary, on $unit', ({ name, limit, firingDeck }) => {
  const shown = words(
    shownOn(
      datasheetUnit('cat', name),
      {
        units: transport(name, limit, firingDeck),
        abilities: { [`host.${name}.transport`]: summary(`This model can carry ${limit} HOST INFANTRY models.`) },
      },
      createElement(TransportRule, { rule: true, catalogueId: 'cat', entryId: name, abilities: [] }),
    ),
  )
  expect(shown).toContain(`This model can carry ${limit} HOST INFANTRY models.`)
  expect(shown).not.toContain('Carries ')
  if (firingDeck) expect(shown).toContain(`Firing Deck ${firingDeck}`)
})

describe('the Firing Deck VS Data gives a unit', () => {
  const units = transport('impulsor', 6, 7)
  const section = (abilities: { name: string }[]) =>
    createElement(TransportRule, { rule: false, catalogueId: 'cat', entryId: 'impulsor', abilities })

  it.each([
    { where: 'the unit links no Firing Deck rule', abilities: [] },
    { where: 'the unit’s Firing Deck rule gives another number', abilities: [{ name: 'Firing Deck 6' }] },
  ])('is stated in the transport section where $where', ({ abilities }) => {
    expect(words(shownOn(datasheetUnit('cat', 'impulsor'), { units }, section(abilities)))).toContain('Firing Deck 7')
  })

  it('is stated once across the panel’s abilities and transport where the unit’s own rule agrees', () => {
    const abilities = [{ id: 'firing-deck', kind: 'core' as const, name: 'Firing Deck 7', description: null }]
    const shown = words(
      shownOn(datasheetUnit('cat', 'impulsor'), { units }, createElement(AbilitySummary, { abilities, rules: [] }), section(abilities)),
    )
    expect(shown).toContain('Carries 6 HOST INFANTRY models.')
    expect(shown.match(/Firing Deck 7/g)).toHaveLength(1)
  })
})
