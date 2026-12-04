import { describe, expect, it } from 'vitest'
import { buildIndex, type Catalogue, type CatalogueFile } from '../core/catalogue'
import { unitsIn } from '../shared/cataloguePicker'
import { detachmentsOf } from '../shared/catalogueIndex'
import { vsDataErrors, vsRosterData } from '../shared/vsDataLegality'
import { calculateRosterPrice } from '../shared/pricing'
import { boughtDetachmentIds } from '../shared/rosterDetachments'
import { offeredDetachments, vsDataRefusedUnits, vsUnitName } from '../shared/vsDataOffers'
import { vsCurrentOf } from '../shared/vsCurrent'
import { points, shelfOf, system } from './catalogue.fixtures'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
const unitIn = (faction: string) => ({ faction, keywords: ['INFANTRY'], sizes: [1] })
const vsRoster = vsRosterData(
  {
    release: 'test',
    rulesVersion: { edition: '11th', update: 'test' },
    unavailable: [],
    points: [],
    definitions: {
      faction: {
        host: record('Host', { excludedUnits: ['host.banned'], allies: [{ units: ['other.friend'] }] }),
        other: record('Other', {}),
        // Another army's entry naming the relic shows that the host's entry leaves it out on purpose.
        third: record('Third', { allies: [{ units: ['other.relic'] }] }),
        engines: record('Engines', { withoutDetachments: { warlords: [], dispositions: [] } }),
      },
      detachment: {
        // The record spells the Detachment differently from the catalogue, whose name lists keep until the switch.
        'host.guard': record('Guard’s Host', { faction: 'host', dispositions: ['pack.take-and-hold'], excludedUnits: ['host.mob'] }),
        'other.raid': record('Raid', { faction: 'other' }),
        // A Detachment the release gives the faction that the catalogue's option list doesn't hold.
        'host.wall': record('Wall', { faction: 'host', dispositions: ['pack.purge-the-foe'] }),
      },
      unit: {
        'host.mob': record('Mob', unitIn('host')),
        'host.banned': record('Banned', unitIn('host')),
        'other.friend': record('Friend', unitIn('other')),
        'other.stranger': record('Stranger', unitIn('other')),
        'other.relic': record('Relic', { ...unitIn('other'), legends: true }),
        'other.ghost': record('Ghost', { ...unitIn('other'), legends: true }),
        'engines.warlord': record('Warlord Titan', unitIn('engines')),
      },
    },
  },
  {
    books: { cat: 'host', 'cat-1': 'engines', 'cat-2': 'engines' },
    detachments: { guard: 'host.guard', raid: 'other.raid', lost: 'host.lost', wall: 'host.wall' },
    units: {
      mob: 'host.mob',
      banned: 'host.banned',
      friend: 'other.friend',
      stranger: 'other.stranger',
      relic: 'other.relic',
      ghost: 'other.ghost',
      'cat-2/warlord-titan': 'engines.warlord',
    },
    enhancements: {},
  },
  null,
  (id) =>
    ({
      mob: 'Mob',
      banned: 'Banned',
      friend: 'Friend',
      stranger: 'Stranger',
      relic: 'Relic [Legends]',
      ghost: 'Ghost [Legends]',
      'warlord-titan': 'Warlord Titan',
    })[id],
)
const datasheet = (id: string, name: string) => ({ id, name, type: 'unit' as const, costs: points(10) })
const book: Partial<Catalogue> = {
  selectionEntries: [
    datasheet('mob', 'Mob'),
    datasheet('banned', 'Banned'),
    datasheet('friend', 'Friend'),
    datasheet('stranger', 'Stranger'),
    datasheet('relic', 'Relic [Legends]'),
    datasheet('ghost', 'Ghost [Legends]'),
  ],
  sharedSelectionEntries: [
    {
      id: 'wrapper',
      name: 'Detachment',
      type: 'upgrade',
      selectionEntryGroups: [
        {
          id: 'choices',
          name: 'Detachment',
          selectionEntries: [
            { id: 'guard', name: 'Guard', type: 'upgrade' },
            { id: 'raid', name: 'Raid', type: 'upgrade' },
            { id: 'lost', name: 'Lost', type: 'upgrade' },
          ],
        },
      ],
    },
  ],
}
// A Titan book none of whose datasheets VS Data reads as its own, as Titanicus Traitoris's, holding another army's Detachment.
const titans: Partial<Catalogue> = {
  selectionEntries: [datasheet('titan', 'Titan')],
  sharedSelectionEntries: [
    {
      id: 'titan-wrapper',
      name: 'Detachment',
      type: 'upgrade',
      selectionEntryGroups: [
        { id: 'titan-choices', name: 'Detachment', selectionEntries: [{ id: 'tide', name: 'Tide', type: 'upgrade' }] },
      ],
    },
  ],
}
// A Titan book VS Data places, so its checker reads the book's lists whole.
const engines: Partial<Catalogue> = {
  selectionEntries: [datasheet('warlord-titan', 'Warlord Titan')],
  sharedSelectionEntries: [
    {
      id: 'engine-wrapper',
      name: 'Detachment',
      type: 'upgrade',
      selectionEntryGroups: [
        { id: 'engine-choices', name: 'Detachment', selectionEntries: [{ id: 'storm', name: 'Storm', type: 'upgrade' }] },
      ],
    },
  ],
}
const loaded = { ...shelfOf(book, titans, engines), vsRoster }
const offered = unitsIn(loaded, 'cat', '')

describe('the units a book offers under VS Data', () => {
  it('leaves out another faction’s datasheet that no ally entry offers', () => {
    expect(offered.map((unit) => unit.name)).not.toContain('Stranger')
  })

  it('leaves out a datasheet the faction excludes', () => {
    expect(offered.map((unit) => unit.name)).not.toContain('Banned')
  })

  it('leaves out a Legends datasheet an ally entry for its faction leaves out where another army’s names it', () => {
    expect(unitsIn(loaded, 'cat', '', { nonMatchedPlay: true }).map((unit) => unit.name)).not.toContain('Relic [Legends]')
  })

  it('refuses a held Legends datasheet an ally entry for its faction leaves out where another army’s names it', () => {
    expect(
      vsDataErrors(vsRoster, { catalogueId: 'cat', detachmentIds: ['guard'], limit: 1000 }, [
        { key: 0, entryId: 'relic', name: 'Relic [Legends]', size: { models: 1, min: 1, max: 1 }, toggles: [], choices: [] },
      ]),
    ).toContainEqual({ entryId: 'relic', entryName: 'Relic [Legends]', message: 'cannot be taken by this army' })
  })

  it('offers a Legends datasheet an ally entry for its faction leaves out where no army’s entry names it', () => {
    expect(unitsIn(loaded, 'cat', '', { nonMatchedPlay: true }).map((unit) => unit.name)).toContain('Ghost [Legends]')
  })

  it('offers an ally entry’s datasheet as allied', () => {
    expect(offered.find((unit) => unit.name === 'Friend')?.allied).toBe(true)
  })
})

describe('the Detachments a book offers under VS Data', () => {
  it('offers the army’s own Detachment', () => {
    expect(offeredDetachments(loaded, 'cat').map((option) => option.name)).toContain('Guard')
  })

  it('leaves out another faction’s Detachment', () => {
    expect(offeredDetachments(loaded, 'cat').map((option) => option.name)).not.toContain('Raid')
  })

  it('offers a Titan army no Detachment even where VS Data cannot place its book', () => {
    expect(offeredDetachments(loaded, 'cat-1')).toEqual([])
  })

  it('buys a Titan army no Detachment its list holds, held or borrowed, on the current rules version, and refuses it once', () => {
    const current = { ...loaded, vs: vsCurrentOf(vsRoster, 'test') }
    const list = { catalogueId: 'cat-2', detachmentIds: ['storm'], disposition: null, limit: 2000, units: [] }
    const held = calculateRosterPrice(list, current, null)!
    const borrowed = calculateRosterPrice({ ...list, detachmentIds: [], borrowedDetachmentId: 'storm' }, current, null)!
    // An earlier rules version prices a list as it was built, as a battle or sealed entry re-read in it is.
    const earlier = calculateRosterPrice(list, loaded, null)!
    // A Titan book VS Data can't place says it of a borrowed Detachment as of a held one.
    const unplaced = calculateRosterPrice(
      { ...list, catalogueId: 'cat-1', detachmentIds: [], borrowedDetachmentId: 'tide' },
      current,
      null,
    )!
    const refusals = (price: typeof held) =>
      [price.detachmentError, ...price.errors.map((error) => error.message)].filter((message) => message?.includes('take'))
    expect([
      held.detachments,
      refusals(held),
      refusals(borrowed),
      refusals(unplaced),
      earlier.detachments.map((detachment) => detachment.id),
    ]).toEqual([
      [],
      ['takes no Detachment'],
      ['takes no Detachment'],
      ['This roster has a detachment, which this army cannot take.'],
      ['storm'],
    ])
  })

  it('buys only the Detachments a current book offers, never another book’s', () => {
    expect(boughtDetachmentIds({ ...loaded, vs: vsCurrentOf(vsRoster, 'test') }, 'cat', ['guard', 'storm'])).toEqual(['guard'])
  })

  it('leaves out a Detachment the release has no record of', () => {
    expect(offeredDetachments(loaded, 'cat').map((option) => option.name)).not.toContain('Lost')
  })

  it('lists a current book’s Detachments from the release’s records, by the option IDs and names its lists store', () => {
    expect(offeredDetachments({ ...loaded, vs: vsCurrentOf(vsRoster, 'test') }, 'cat')).toEqual([
      { id: 'guard', name: 'Guard', disposition: 'take-and-hold' },
      { id: 'wall', name: 'Wall', disposition: 'purge-the-foe' },
    ])
  })

  it('gives a Detachment the force disposition VS Data gives it', () => {
    const file: CatalogueFile = { catalogue: { id: 'cat', name: 'Test catalogue', ...book } }
    const index = buildIndex([system, file], 'test-revision')
    expect(
      detachmentsOf([system, file], index, vsRoster)
        .get('cat')
        ?.options.find((option) => option.id === 'guard')?.disposition,
    ).toBe('take-and-hold')
  })
})

describe('the units a list with a Detachment may take under VS Data', () => {
  it('leaves out a datasheet the Detachment excludes', () => {
    expect(unitsIn(loaded, 'cat', '', { detachmentIds: ['guard'] }).map((unit) => unit.name)).not.toContain('Mob')
  })

  it('refuses a held datasheet the Detachment excludes', () => {
    expect(vsDataRefusedUnits(loaded, { catalogueId: 'cat', detachmentIds: ['guard'] }, [{ entryId: 'mob', name: 'Mob' }])).toEqual([
      { entryId: 'mob', entryName: 'Mob', message: 'cannot be taken by this army' },
    ])
  })
})

it('marks a unit only VS Data defines as a Crucible copy where its record says so, as it marks a Legends one', () => {
  const unit = (data: Record<string, unknown>) => ({ id: 'host.relic', name: 'Relic', data }) as unknown as Parameters<typeof vsUnitName>[0]
  expect([vsUnitName(unit({ crucible: true })), vsUnitName(unit({ legends: true })), vsUnitName(unit({}))]).toEqual([
    'Relic [Crucible]',
    'Relic [Legends]',
    'Relic',
  ])
})
