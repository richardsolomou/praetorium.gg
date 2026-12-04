import { expect, it } from 'vitest'
import type { Condition } from '../core/catalogue'
import { bookOf, points } from './catalogue.fixtures'
import { unitsIn } from '../shared/cataloguePicker'
import { calculateRosterPrice } from '../shared/pricing'
import { vsCurrentOf } from '../shared/vsCurrent'
import { vsRosterData } from '../shared/vsDataLegality'

const hiddenUnless = (condition: Condition) => [{ field: 'hidden', type: 'set' as const, value: true, conditions: [condition] }]

// The shape BSData gives Deathwatch units in a chapter army: hidden until Deathwatch Support is taken.
const loaded = bookOf({
  selectionEntries: [
    { id: 'marine', name: 'Marine', type: 'unit', costs: points(80) },
    {
      id: 'veteran',
      name: 'Veteran',
      type: 'unit',
      costs: points(100),
      modifiers: hiddenUnless({
        childId: 'support',
        field: 'selections',
        scope: 'force',
        type: 'lessThan',
        value: 1,
        includeChildSelections: true,
      }),
    },
    {
      id: 'relic',
      name: 'Relic',
      type: 'unit',
      costs: points(100),
      modifiers: hiddenUnless({ childId: 'other-book', field: 'selections', scope: 'primary-catalogue', type: 'notInstanceOf', value: 1 }),
    },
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
            { id: 'gladius', name: 'Gladius Task Force', type: 'upgrade' },
            { id: 'support', name: 'Veteran Support', type: 'upgrade' },
          ],
        },
      ],
    },
  ],
})

const listed = (detachmentIds: string[]) => unitsIn(loaded, 'cat', '', { detachmentIds }).map((unit) => unit.name)
const errors = (detachmentIds: string[]) =>
  calculateRosterPrice(
    { catalogueId: 'cat', detachmentIds, disposition: null, limit: 2000, units: [{ entryId: 'veteran' }] },
    loaded,
    null,
  )!.errors.map((error) => `${error.entryName}: ${error.message}`)

it('leaves a unit out of the picker until its detachment is taken', () => {
  expect(listed(['gladius'])).not.toContain('Veteran')
})

it('offers a unit once its detachment is taken', () => {
  expect(listed(['support'])).toContain('Veteran')
})

it('lists a unit a detachment unlocks while no detachment is chosen', () => {
  expect(listed([])).toContain('Veteran')
})

it('keeps listing a unit that every detachment hides alike', () => {
  expect(listed(['gladius'])).toContain('Relic')
})

it('keeps hiding a unit its detachment unlocks where VS Data offers it under any detachment, even one the book doesn’t offer', () => {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { chapter: record('Chapter', { allies: [{ units: ['watch.veteran'] }] }), watch: record('Watch', {}) },
        detachment: { 'chapter.gladius': record('Gladius Task Force', { faction: 'chapter' }) },
        unit: {
          'chapter.marine': record('Marine', { faction: 'chapter', keywords: [], sizes: [1] }),
          'watch.veteran': record('Veteran', { faction: 'watch', keywords: [], sizes: [1] }),
        },
      },
    },
    {
      books: { cat: 'chapter' },
      detachments: { gladius: 'chapter.gladius' },
      units: { marine: 'chapter.marine', veteran: 'watch.veteran' },
      enhancements: {},
    },
    null,
    (id) => ({ marine: 'Marine', veteran: 'Veteran' })[id],
  )
  const read = { ...loaded, vsRoster }
  // The release has no record of Veteran Support, so the current rules version's book doesn't offer it; what a
  // Detachment would unlock is still the catalogue's to say.
  expect(
    [read, { ...read, vs: vsCurrentOf(vsRoster, 'test') }].map((from) =>
      unitsIn(from, 'cat', '', { detachmentIds: ['gladius'] }).some((unit) => unit.name === 'Veteran'),
    ),
  ).toEqual([false, false])
})

it('reports a unit held without the detachment that unlocks it', () => {
  expect(errors(['gladius'])).toEqual(['Veteran: needs the Veteran Support detachment'])
})

it('accepts a unit held with the detachment that unlocks it', () => {
  expect(errors(['support'])).toEqual([])
})
