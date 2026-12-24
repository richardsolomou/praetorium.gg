import { type PropsWithChildren, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { Abilities, Relationships, TransportReference } from './FactionDatasheet'
import { ProfileTable } from '../../../components/DatasheetProfiles'
import { InvulnerableSaves, shownSaves } from '../../../components/InvulnerableSaves'
import { DatasheetUnit, datasheetUnit } from '../../../components/UnitFromVsData'
import { ruleUnitsQuery } from '../../../queries/references'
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

  it('marks a modified characteristic, as the builder shows a bearer line', () => {
    const profiles = [
      {
        id: 'plain',
        name: 'Tomb Blades',
        type: 'Unit',
        kind: 'unit' as const,
        values: [{ name: 'M', value: '12"', kind: 'movement' as const }],
      },
      {
        id: 'bearer',
        name: 'Tomb Blades (Shieldvanes)',
        type: 'Unit',
        kind: 'unit' as const,
        values: [{ name: 'M', value: '8"', baseValue: '12"', modifiers: ['Shieldvanes'], kind: 'movement' as const }],
      },
    ]

    const markup = renderToStaticMarkup(createElement(ProfileTable, { title: 'Models', profiles, keywordRules: [] }))

    expect(markup).toContain('aria-label="M 8&quot;, modified from 12&quot; by Shieldvanes"')
    expect(markup.match(/modified from/g)).toHaveLength(1)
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

it('lists the abilities a unit picks from in a section of their own, under the rule that offers them', () => {
  const summary = (text: string) => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
  const ability = (id: string, name: string, offers?: string[]) => ({
    id,
    name,
    description: null,
    kind: 'datasheet' as const,
    vsDataId: id,
    ...(offers ? { offers } : {}),
  })
  const markup = renderToStaticMarkup(
    createElement(Abilities, {
      abilities: [
        ability('stars', 'Phaeron of the Stars'),
        ability('triarch', 'Triarch Abilities', ['stars']),
        ability('ld', 'The Silent King'),
      ],
      rules: [],
      catalogueId: 'necrons',
      summaries: { stars: summary('Re-roll 1s.'), triarch: summary('Pick one each battle round.'), ld: summary('Get +1 Ld.') },
    }),
  )

  const shown = markup
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
  expect(shown).toBe(
    'Abilities The Silent King Get +1 Ld. Triarch Abilities 1 Pick one each battle round. Phaeron of the Stars Re-roll 1s.',
  )
})

// A transport rule shows only where it has a summary, which it asks for.
const withQueries = (element: ReturnType<typeof createElement>) =>
  createElement(QueryClientProvider, { client: new QueryClient() }, element)

it('anchors structured transport profiles beside transport prose', () => {
  const markup = renderToStaticMarkup(
    withQueries(
      createElement(TransportReference, {
        rule: true,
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
        rule: true,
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
          rule: true,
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
function transportMarkup(summary: string | null) {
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
          rule: true,
          profiles: [],
          abilities: [],
          catalogueId: 'cat',
          entryId: 'blackstar',
        }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
}

describe('a transport VS Data both types the capacity of and summarises', () => {
  const shown = transportMarkup('This model can carry 12 HOST INFANTRY models.')

  it('states the capacity once, by the Transport ability’s summary', () => {
    expect(shown.match(/This model can carry 12 HOST INFANTRY models\./g)).toHaveLength(1)
  })

  it('leaves out the typed capacity the summary already states', () => {
    expect(shown).not.toContain('Carries 12 HOST INFANTRY models.')
  })
})

it('states the typed capacity of a transport VS Data has no Transport summary for', () => {
  expect(transportMarkup(null)).toContain('Carries 12 HOST INFANTRY models.')
})

it('keeps the passenger limit beside a Transport ability card VS Data has no summary for', () => {
  // As a Razorback [Legends] offline under an older downloaded rules copy: the card prints its title, and no summary.
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {
      razorback: {
        id: 'host.razorback',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 6, count: 'models', selectors: ['HOST INFANTRY'] }]] },
      },
    },
    abilities: {},
    aliases: {},
  } satisfies VsDataUnits)
  const abilities = [{ id: 'transport', kind: 'datasheet' as const, name: 'Transport', description: '⟦2df30069:plain:47ec78527ac7a330⟧' }]
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'razorback') },
        createElement(Abilities, { abilities, rules: [] }),
        createElement(TransportReference, { rule: true, profiles: [], abilities, catalogueId: 'cat', entryId: 'razorback' }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
  expect(shown).toContain('Carries 6 HOST INFANTRY models.')
})

it('states the capacity once where a printed Transport ability’s card shows the summary', () => {
  // As the Sororitas Rhino: the abilities print Transport, whose card reads VS Data's summary through its profile's alias.
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {
      rhino: {
        id: 'host.rhino',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 10, count: 'models', selectors: ['HOST INFANTRY'] }]] },
      },
    },
    abilities: {
      'host.rhino.transport': { blocks: [{ paragraph: [{ text: 'This model can carry 10 HOST INFANTRY models.' }] }], questions: [] },
    },
    aliases: { transport: 'host.rhino.transport' },
  } satisfies VsDataUnits)
  const abilities = [{ id: 'transport', kind: 'datasheet' as const, name: 'Transport', description: '⟦2df30069:plain:47ec78527ac7a330⟧' }]
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'rhino') },
        createElement(Abilities, { abilities, rules: [] }),
        createElement(TransportReference, { rule: true, profiles: [], abilities, catalogueId: 'cat', entryId: 'rhino' }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
  expect(shown.match(/This model can carry 10 HOST INFANTRY models\./g)).toHaveLength(1)
  expect(shown).not.toContain('Carries 10 HOST INFANTRY models.')
})

it('reads a datasheet’s VS Data unit by its own id where the answer keys it under another entry', () => {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {
      'aa11-bb22': {
        id: 'host.gunship',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 6, count: 'models', selectors: ['HOST INFANTRY'] }]] },
      },
    },
    abilities: {},
    aliases: {},
  } satisfies VsDataUnits)
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'gunship') },
        createElement(TransportReference, {
          rule: false,
          profiles: [],
          abilities: [],
          catalogueId: 'cat',
          entryId: 'gunship',
          vsUnitId: 'host.gunship',
        }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
  expect(shown).toContain('Carries 6 HOST INFANTRY models.')
})

it('shows VS Data’s summary of an ability the catalogue prints no text for, by its VS Data id', () => {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {},
    abilities: { 'host.gunship.strafing-run': { blocks: [{ paragraph: [{ text: 'It strafes as it moves.' }] }], questions: [] } },
    aliases: {},
  } satisfies VsDataUnits)
  const abilities = [
    { id: 'vs-strafing', kind: 'datasheet' as const, name: 'Strafing Run', description: null, vsDataId: 'host.gunship.strafing-run' },
  ]
  const shown = renderToStaticMarkup(
    createElement(QueryClientProvider, { client }, createElement(Abilities, { abilities, rules: [], catalogueId: 'cat' })),
  )
  expect(shown).toContain('It strafes as it moves.')
})

it('leaves the typed capacity to a Transport card that shows VS Data’s summary', () => {
  const client = new QueryClient()
  client.setQueryData(ruleUnitsQuery(null).queryKey, {
    units: {
      gunship: {
        id: 'host.gunship',
        sizes: [1],
        models: [],
        options: [],
        transport: { loads: [[{ limit: 6, count: 'models', selectors: ['HOST INFANTRY'] }]] },
      },
    },
    abilities: { 'host.gunship.transport': { blocks: [{ paragraph: [{ text: 'It carries 6 HOST INFANTRY models.' }] }], questions: [] } },
    aliases: {},
  } satisfies VsDataUnits)
  const abilities = [
    { id: 'transport', kind: 'datasheet' as const, name: 'Transport', description: null, vsDataId: 'host.gunship.transport' },
  ]
  const shown = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(
        DatasheetUnit.Provider,
        { value: datasheetUnit('cat', 'gunship') },
        createElement(Abilities, { abilities, rules: [], catalogueId: 'cat' }),
        createElement(TransportReference, { rule: true, profiles: [], abilities, catalogueId: 'cat', entryId: 'gunship' }),
      ),
    ),
  ).replaceAll(/<[^>]+>/g, '')
  expect({ card: shown.includes('It carries 6 HOST INFANTRY models.'), typed: shown.includes('Carries 6 HOST INFANTRY models.') }).toEqual({
    card: true,
    typed: false,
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
