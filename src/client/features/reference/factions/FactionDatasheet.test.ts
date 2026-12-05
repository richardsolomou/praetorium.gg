import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { Abilities, ProfileTable, Relationships, TransportReference } from './FactionDatasheet'
import { InvulnerableSaves, shownSaves } from '../../../components/InvulnerableSaves'
import { DatasheetUnit, datasheetUnit } from '../../../components/UnitFromVsData'
import { ruleSummariesQuery, ruleUnitsQuery } from '../../../queries/references'
import type { VsDataInvulnerableSave, VsDataUnits } from '../../../../shared/vsData'

// Summaries link to the core rules they name.
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: PropsWithChildren) => createElement('a', null, children),
}))

describe('faction datasheet profile table', () => {
  it('renders different source labels for one semantic characteristic in the same column', () => {
    const profiles = [
      {
        id: 'one',
        name: 'One',
        type: 'Unit',
        kind: 'unit' as const,
        values: [{ name: 'M', value: '6"', kind: 'movement' as const }],
      },
      {
        id: 'two',
        name: 'Two',
        type: 'Unit',
        kind: 'unit' as const,
        values: [{ name: 'Movement', value: '5"', kind: 'movement' as const }],
      },
    ]

    const markup = renderToStaticMarkup(createElement(ProfileTable, { title: 'Models', profiles, keywordRules: [] }))

    expect(markup.match(/<td/g)).toHaveLength(2)
    expect(markup).toContain('>M</th>')
    expect(markup).not.toContain('>Movement</th>')
    expect(markup).toContain('6&quot;')
    expect(markup).toContain('5&quot;')
    expect(markup).not.toContain('—')
  })

  it('renders aliases for source profiles that share displayed characteristics', () => {
    const profiles = [
      {
        id: 'one',
        name: 'One',
        type: 'Unit',
        kind: 'unit' as const,
        values: [{ name: 'M', value: '6"', kind: 'movement' as const }],
      },
    ]

    const markup = renderToStaticMarkup(
      createElement(ProfileTable, {
        title: 'Models',
        profiles,
        keywordRules: [],
        anchorIds: new Map([['one', ['one', 'duplicate']]]),
      }),
    )

    expect(markup).toContain('id="profile-duplicate"')
  })
})

it('anchors compact abilities and relationship abilities', () => {
  const abilityMarkup = renderToStaticMarkup(
    createElement(Abilities, {
      abilities: [{ id: 'deep-strike', name: 'Deep Strike', description: 'Arrive from reserves.', kind: 'core' }],
      rules: [],
    }),
  )
  const relationshipMarkup = renderToStaticMarkup(
    createElement(Relationships, {
      sheet: {
        attachments: [{ kind: 'leader', name: 'Squad', entryId: 'squad', route: null }],
        leaders: [],
        supporters: [],
      },
      abilityIds: ['leader'],
    }),
  )

  expect(abilityMarkup).toContain('id="ability-deep-strike"')
  expect(relationshipMarkup).toContain('id="ability-leader"')
})

// A transport rule shows only where it has a summary, which it asks for.
const withQueries = (element: ReturnType<typeof createElement>) =>
  createElement(QueryClientProvider, { client: new QueryClient() }, element)

it('anchors structured transport profiles beside transport prose', () => {
  const markup = renderToStaticMarkup(
    withQueries(
      createElement(TransportReference, {
        transport: 'Carries twelve models.',
        profiles: [{ id: 'capacity' }],
        abilities: [],
      }),
    ),
  )

  expect(markup).toContain('id="profile-capacity"')
})

it('leaves the transport rule to the abilities when they already print it', () => {
  const markup = renderToStaticMarkup(
    withQueries(
      createElement(TransportReference, {
        transport: 'Carries twelve models.',
        profiles: [],
        abilities: [{ name: 'TRANSPORT' }],
      }),
    ),
  )

  expect(markup).not.toContain('Carries twelve models.')
})

it('shows VS Data’s summary of a Transport ability whose capacity it cannot type', () => {
  const client = new QueryClient()
  const units: VsDataUnits = {
    units: { manta: { id: 'tau-empire.manta', sizes: [1], models: [], options: [] } },
    abilities: { 'tau-empire.manta.transport': { blocks: [{ paragraph: [{ text: 'It carries three loads at once.' }] }], questions: [] } },
    aliases: {},
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  const markup = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'manta') },
        createElement(TransportReference, {
          transport: 'Carries twelve models.',
          profiles: [],
          abilities: [],
          catalogueId: 'cat',
          entryId: 'manta',
        }),
      ),
    ),
  )

  expect(markup).toContain('It carries three loads at once.')
})

/** The reference transport section of a unit VS Data types as carrying 12 HOST INFANTRY, with this Transport summary. */
function transportMarkup(summary: string | null, abilities: { name: string }[] = []) {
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
    abilities: summary ? { 'host.blackstar.transport': { blocks: [{ paragraph: [{ text: summary }] }], questions: [] } } : {},
    aliases: {},
  }
  client.setQueryData(ruleUnitsQuery(null).queryKey, units)
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'blackstar') },
        createElement(TransportReference, {
          transport: 'Carries twelve models.',
          profiles: [],
          abilities,
          catalogueId: 'cat',
          entryId: 'blackstar',
        }),
      ),
    ),
  )
}

describe('a transport VS Data both types the capacity of and summarises', () => {
  const markup = transportMarkup('This model can carry 12 HOST INFANTRY models.')

  it('states the capacity by the Transport ability’s summary', () => {
    expect(markup).toContain('This model can carry 12 HOST INFANTRY models.')
  })

  it('leaves out the typed capacity the summary already states', () => {
    expect(markup).not.toContain('Carries ')
  })
})

/** The text a player reads in the markup. */
const visible = (markup: string) => markup.replaceAll(/<[^>]+>/g, '')

describe('a transport whose abilities print a Transport ability', () => {
  it('states the capacity once, in the ability, with no typed lines beside it', () => {
    const client = new QueryClient()
    client.setQueryData(ruleUnitsQuery(null).queryKey, {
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
    } satisfies VsDataUnits)
    // The catalogue's words stand as a token; the ability's summary is found through the datasheet by its name.
    client.setQueryData(ruleSummariesQuery('2df30069').queryKey, { records: {}, texts: {}, entries: {} })
    const abilities = [{ id: 'transport', kind: 'datasheet' as const, name: 'Transport', description: '⟦2df30069:plain:47ec78527ac7a330⟧' }]
    const shown = visible(
      renderToStaticMarkup(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            DatasheetUnit.Provider,
            { value: datasheetUnit('cat', 'blackstar') },
            createElement(Abilities, { abilities, rules: [] }),
            createElement(TransportReference, {
              transport: 'Transport',
              profiles: [],
              abilities,
              catalogueId: 'cat',
              entryId: 'blackstar',
            }),
          ),
        ),
      ),
    )
    expect(shown.match(/12 HOST INFANTRY/g)).toHaveLength(1)
  })

  it('keeps the typed capacity where VS Data has no summary for the ability', () => {
    expect(visible(transportMarkup(null, [{ name: 'Transport' }]))).toContain('Carries 12 HOST INFANTRY models.')
  })
})

it('shows which attacks and model an invulnerable save is for, and its condition', () => {
  const saves: VsDataInvulnerableSave[] = [
    {
      profile: 'drukhari.wyches',
      roll: 6,
      against: 'ranged',
      conditional: true,
      summary: { blocks: [{ paragraph: [{ text: 'Against melee attacks, this save is 4+.' }] }], questions: [] },
    },
    { profile: 'adepta-sororitas.repentia-squad.repentia-superior', model: 'Repentia Superior', roll: 6 },
  ]
  const markup = renderToStaticMarkup(createElement(InvulnerableSaves, { saves: shownSaves({ profiles: [] }, saves) }))
  expect(
    ['Against ranged attacks', 'Against melee attacks, this save is 4+.', 'Repentia Superior'].every((text) => markup.includes(text)),
  ).toBe(true)
})
