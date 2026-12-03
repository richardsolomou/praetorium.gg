import { expect, it } from 'vitest'
import { conversionLine, conversionPick, conversionShown } from './RosterConversionChanges'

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
  dispositionName: (id: string) => ({ 'take-and-hold': 'Take and Hold', 'purge-the-foe': 'Purge the Foe' })[id],
  retiredName: (entryId: string) => ({ 'a6f7-e352-b6b3-dfe8': 'Sagittarum Custodians' })[entryId],
  playing: { disposition: null, choices: [] },
}
const text = (line: ReturnType<typeof conversionLine>) => line.map((part) => part.text).join('')
const named = (count: number) => Array.from({ length: count }, (_, at) => ({ name: `Unit ${at + 1}` }))
const changed = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ pick: at, name: `Squad ${at + 1}`, models: 5, before: 100, after: 110 }))
const only = (repick: Partial<typeof record.repick>, points: typeof record.points = []) => ({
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
  ]).toEqual([
    'Moved to MFM 1.6. Force disposition: Purge the Foe → Take and Hold.',
    'Moved to MFM 1.6. Force disposition: Purge the Foe → none chosen.',
    '',
    '',
  ])
})

it('never shows an ID the record holds for a name: the price’s name for it, else what it was', () => {
  const retired = {
    ...only({
      units: [{ name: 'retired-datasheet' }, { name: 'a6f7-e352-b6b3-dfe8' }],
      detachments: [{ id: 'profile-detachment-option-4029', name: 'profile-detachment-option-4029' }],
    }),
    dispositionBefore: 'retired-disposition',
  }
  expect(text(conversionLine(retired, { ...context, playing: { disposition: 'take-and-hold', choices: ['take-and-hold'] } }))).toBe(
    'Moved to MFM 1.6. Re-pick: a retired unit, Sagittarum Custodians, a retired Detachment. ' +
      'Force disposition: a retired force disposition → Take and Hold.',
  )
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

it('shows while the list is as the move left it, and not once it is saved after', () => {
  expect([conversionShown(record, 100), conversionShown(record, 101)]).toEqual([true, false])
})
