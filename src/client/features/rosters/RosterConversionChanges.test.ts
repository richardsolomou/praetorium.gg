// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { RosterPick } from '../../../core/roster'
import type { RosterConversionRecord } from '../../../core/rosterConversions'
import { rosterConversionKey } from '../../queries/queryKeys'
import { usePicks } from './builder/usePicks'
import { rosterSetupOf } from './rosterDraft'
import { conversionLine, conversionPick, conversionShown, RosterConversionChanges, useConversionRow } from './RosterConversionChanges'
import { useRosterAutosave } from './useRosterAutosave'

const record = {
  convertedAt: 100,
  pointsBefore: 445,
  pointsAfter: 650,
  dispositionBefore: 'take-and-hold',
  dispositionAfter: null,
  repick: {
    units: [{ name: 'Sagittarum Custodians' }],
    enhancements: [{ pick: 0, name: 'Auric Mantle' }],
    wargear: [{ pick: 2, name: 'Custodian Wardens' }],
    detachments: [{ id: 'shield-host', name: 'Shield Host' }],
    warlord: { pick: 0, name: 'Shield-Captain', cause: 'not-eligible' as const },
  },
  points: [
    { pick: 0, name: 'Shield-Captain', models: 1, before: 110, after: 205 },
    { pick: 1, name: 'Custodian Guard Sodality', models: 3, before: 170, after: 240 },
  ],
  carried: [{ pick: 1, name: 'Custodian Guard Sodality' }],
}
const names = ['Shield-Captain', 'Custodian Guard Sodality', 'Custodian Wardens']
const context = {
  rulesVersion: 'MFM 1.6',
  unitName: (pick: number) => names[pick],
  // Every recorded pick the list still holds has a priced card.
  hasCard: (pick: number) => pick < names.length,
  // A disposition the faction holds no name for comes back as its own ID, as the faction references synthesise it.
  dispositionName: (id: string) =>
    ({ 'take-and-hold': 'Take and Hold', 'purge-the-foe': 'Purge the Foe', disruption: 'Disruption', unnamed: 'unnamed' })[id],
  // Pricing echoes an ID it cannot name as the datasheet's name.
  retiredName: (entryId: string) => ({ 'a6f7-e352-b6b3-dfe8': 'Sagittarum Custodians', RetiredUnit42: 'RetiredUnit42' })[entryId],
  playing: { disposition: null, choices: [] },
}
const text = (line: ReturnType<typeof conversionLine>) => line.map((part) => part.text).join('')
const named = (count: number) => Array.from({ length: count }, (_, at) => ({ name: `Unit ${at + 1}` }))
const changed = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ pick: at, name: `Squad ${at + 1}`, models: 5, before: 100, after: 110 }))
const only = (repick: Partial<RosterConversionRecord['repick']>, points: typeof record.points = []) => ({
  ...record,
  dispositionBefore: null,
  repick: { units: [], enhancements: [], wargear: [], detachments: [], warlord: null, ...repick },
  points,
})

it('says what to pick again first, then the force disposition, by name', () => {
  expect(text(conversionLine({ ...record, points: [] }, context))).toBe(
    'Moved to MFM 1.6. Re-pick: Sagittarum Custodians, Shield-Captain’s Auric Mantle, Custodian Wardens’ wargear, ' +
      'Shield Host, Warlord (Shield-Captain). Force disposition: Take and Hold → none.',
  )
})

it('reads the force disposition the list plays now as its header does', () => {
  const cleared = { ...only({}), dispositionBefore: 'purge-the-foe' }
  const playing = (disposition: string | null, choices: string[]) => ({ ...context, playing: { disposition, choices } })
  expect([
    text(conversionLine(cleared, playing('take-and-hold', ['take-and-hold']))),
    text(conversionLine(cleared, playing(null, ['take-and-hold', 'disruption']))),
    text(conversionLine(cleared, playing('purge-the-foe', ['purge-the-foe']))),
    // Both stored sides empty: the record holds no change, whatever either version played by default.
    text(conversionLine(only({}), playing('take-and-hold', ['take-and-hold']))),
    // The header, not the stored side, says what the list plays now.
    text(
      conversionLine(
        { ...cleared, dispositionBefore: 'disruption', dispositionAfter: 'take-and-hold' },
        playing('purge-the-foe', ['purge-the-foe']),
      ),
    ),
  ]).toEqual([
    'Moved to MFM 1.6. Force disposition: Purge the Foe → Take and Hold.',
    'Moved to MFM 1.6. Force disposition: Purge the Foe → none chosen.',
    '',
    '',
    'Moved to MFM 1.6. Force disposition: Disruption → Purge the Foe.',
  ])
})

it('never prints a force disposition’s ID, on either side', () => {
  const playing = { disposition: 'unnamed', choices: ['unnamed'] }
  expect([
    text(conversionLine({ ...only({}), dispositionBefore: 'purge-the-foe' }, { ...context, playing })),
    text(conversionLine({ ...only({}), dispositionBefore: 'unnamed' }, context)),
  ]).toEqual([
    'Moved to MFM 1.6. Force disposition: Purge the Foe → an unnamed force disposition.',
    'Moved to MFM 1.6. Force disposition: a retired force disposition → none.',
  ])
})

it('shows a stored name as it is, and names what the writer could not from the price, else as retired', () => {
  const retired = only({
    units: [
      { entryId: 'retired-datasheet' },
      { entryId: 'a6f7-e352-b6b3-dfe8' },
      { entryId: 'RetiredUnit42' },
      { name: 'RetiredUnit7', entryId: 'RetiredUnit7' },
    ],
    wargear: [{ pick: 6 }],
    detachments: [{ id: 'RetiredDetachment42' }],
  })
  expect(text(conversionLine(retired, context))).toBe(
    'Moved to MFM 1.6. Re-pick: a retired unit, Sagittarum Custodians, a retired unit, RetiredUnit7, a retired unit’s wargear, and 1 more.',
  )
  expect(text(conversionLine(only({ detachments: [{ id: 'RetiredDetachment42' }] }), context))).toBe(
    'Moved to MFM 1.6. Re-pick: a retired Detachment.',
  )
})

it('says a retired unit in its own words where the price could only call it retired', () => {
  // Pricing names a datasheet nothing names any more with a placeholder, written to start an error, not to sit mid-line.
  const retiredName = (entryId: string) => ({ forgotten: 'A retired unit' })[entryId]
  expect(
    text(conversionLine(only({ units: [{ entryId: 'forgotten' }, { name: 'Sagittarum Custodians' }] }), { ...context, retiredName })),
  ).toBe('Moved to MFM 1.6. Re-pick: a retired unit, Sagittarum Custodians.')
})

it('names each kept unit whose points changed, after what to pick again', () => {
  expect(text(conversionLine(only({ units: [{ name: 'Sagittarum Custodians' }] }, record.points), context))).toBe(
    'Moved to MFM 1.6. Re-pick: Sagittarum Custodians. ' +
      'Shield-Captain 1 model 110 → 205 pts; Custodian Guard Sodality 3 models 170 → 240 pts.',
  )
})

it('opens the unit holding an Enhancement, wargear or the Warlord, but not a unit no longer available', () => {
  const picks = conversionLine({ ...record, points: [] }, context).flatMap((part) => (part.pick === undefined ? [] : [part.pick]))
  expect(picks).toEqual([0, 2, 0])
})

it('opens a built unit the price names only by its ID, and labels it as unnamed', () => {
  const line = conversionLine(only({ wargear: [{ pick: 2 }], warlord: { pick: 2, cause: 'not-eligible' } }), {
    ...context,
    unitName: (pick: number) => (pick === 2 ? undefined : names[pick]),
  })
  expect(line.flatMap((part) => (part.pick === undefined ? [] : [[part.text, part.pick]]))).toEqual([
    ['an unnamed unit’s wargear', 2],
    ['Warlord (an unnamed unit)', 2],
  ])
})

it('finds a recorded unit by the pick it was when the list opened, until the list is replaced whole', () => {
  // The list opened with picks keyed 0, 1 and 2; the player has since removed the second.
  const picks = [{ key: 0 }, { key: 2 }]
  expect([conversionPick(picks, 2, 0), conversionPick(picks, 1, 0), conversionPick(picks, 2, 1)]).toEqual([1, undefined, undefined])
})

it('counts what is past five, across what to pick again and the points', () => {
  expect(text(conversionLine(only({ units: named(3) }, changed(4)), context))).toBe(
    'Moved to MFM 1.6. Re-pick: Unit 1, Unit 2, Unit 3. Squad 1 5 models 100 → 110 pts; Squad 2 5 models 100 → 110 pts; and 2 more.',
  )
})

it('counts what is past five after the last re-pick it names, when re-picks fill the line', () => {
  expect(text(conversionLine(only({ units: named(6) }, changed(1)), context))).toBe(
    'Moved to MFM 1.6. Re-pick: Unit 1, Unit 2, Unit 3, Unit 4, Unit 5, and 2 more.',
  )
})

it('leaves out units that kept the loadout they were built with', () => {
  expect(text(conversionLine(only({}), context))).toBe('')
})

it('speaks only for the row the move wrote: not one saved before it, nor after', () => {
  expect([conversionShown(record, 90), conversionShown(record, 100), conversionShown(record, 101)]).toEqual([false, true, false])
})

it('keeps the line when a refresh brings back the same list, and drops it once the builder takes in a changed row', async () => {
  const client = new QueryClient()
  client.setQueryData(rosterConversionKey('list'), record)
  const onSelectUnit = vi.fn()
  const prep = { stratagems: [], secondaries: [] }
  const row = (updatedAt: number, picks: RosterPick[]) => ({
    id: 'list',
    name: 'Shield Host',
    catalogueId: 'custodes',
    detachmentIds: ['shield-host'],
    disposition: null,
    limit: 2000,
    picks,
    waivedRules: [],
    visibility: 'private' as const,
    source: 'editable' as const,
    updatedAt,
  })
  const picks = [{ entryId: 'captain' }, { entryId: 'guard' }, { entryId: 'wardens' }]
  // The builder's own wiring: a row the autosave did not write is taken in whole through `resetPicks`.
  function Builder({ initial }: { initial: ReturnType<typeof row> }) {
    const { picks: held, annotated, resetPicks, takenIn } = usePicks(initial.picks)
    const [{ name, ...setup }] = useState(() => rosterSetupOf(initial))
    useRosterAutosave({
      initial,
      prep,
      name,
      setup,
      savedPrep: prep,
      annotated,
      editable: false,
      remindersPending: false,
      reload: () => resetPicks(initial.picks),
    })
    const savedAt = useConversionRow(initial.updatedAt, takenIn)
    return createElement(RosterConversionChanges, {
      ...context,
      unitName: (pick: number) => {
        const at = conversionPick(held, pick, takenIn)
        return at === undefined ? undefined : names[at]
      },
      rosterId: 'list',
      savedAt,
      onSelectUnit,
    })
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const show = (initial: ReturnType<typeof row>) =>
    act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Builder, { initial }))))
  const line = () => host.querySelector('[data-roster-conversion]')
  await show(row(100, picks))
  // A refresh brings back the same list, saved later, which the builder does not take in.
  await show(row(150, picks))
  const wargear = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Custodian Wardens’ wargear')
  await act(async () => wargear?.click())
  const afterOwnSave = Boolean(line())
  // A changed row, as another device's save brings, which the builder takes in whole.
  await show(row(200, [...picks, { entryId: 'guard' }]))
  expect([afterOwnSave, onSelectUnit.mock.calls, line()]).toEqual([true, [[2]], null])
})
