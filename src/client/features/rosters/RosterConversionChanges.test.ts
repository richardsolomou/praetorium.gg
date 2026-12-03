// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { rosterConversionKey } from '../../queries/queryKeys'
import { conversionLine, conversionPick, conversionShown, RosterConversionChanges, useOpenedList } from './RosterConversionChanges'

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
  dispositionName: (id: string) => ({ 'take-and-hold': 'Take and Hold', 'purge-the-foe': 'Purge the Foe', disruption: 'Disruption' })[id],
  // Pricing echoes an ID it cannot name as the datasheet's name.
  retiredName: (entryId: string) => ({ 'a6f7-e352-b6b3-dfe8': 'Sagittarum Custodians', RetiredUnit42: 'RetiredUnit42' })[entryId],
  // The entry ID of each pick as the list opened, which the record's picks count.
  entryIds: ['captain', 'guard', 'wardens', 'retired-datasheet', 'a6f7-e352-b6b3-dfe8', 'RetiredUnit42', 'RetiredUnit7'],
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

it('never shows an ID the record holds for a name: the price’s name for it, else what it was', () => {
  const retired = {
    ...only({
      units: [{ name: 'retired-datasheet' }, { name: 'a6f7-e352-b6b3-dfe8' }, { name: 'RetiredUnit42' }],
      wargear: [{ pick: 6, name: 'RetiredUnit7' }],
      detachments: [{ id: 'RetiredDetachment42', name: 'RetiredDetachment42' }],
    }),
    dispositionBefore: 'retired-disposition',
  }
  expect(text(conversionLine(retired, { ...context, playing: { disposition: 'take-and-hold', choices: ['take-and-hold'] } }))).toBe(
    'Moved to MFM 1.6. Re-pick: a retired unit, Sagittarum Custodians, a retired unit, a retired unit’s wargear, a retired Detachment. ' +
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

it('keeps the line and its links through a save in the session that opened the list, and not once it is reopened', async () => {
  const client = new QueryClient()
  client.setQueryData(rosterConversionKey('list'), record)
  const onSelectUnit = vi.fn()
  const picks = [{ entryId: 'captain' }, { entryId: 'guard' }, { entryId: 'wardens' }]
  function Session({ updatedAt }: { updatedAt: number }) {
    const opened = useOpenedList(updatedAt, picks)
    return createElement(RosterConversionChanges, { ...context, ...opened, rosterId: 'list', onSelectUnit })
  }
  const view = (updatedAt: number) => createElement(QueryClientProvider, { client }, createElement(Session, { updatedAt }))
  const open = async (updatedAt: number) => {
    const host = document.createElement('div')
    const root = createRoot(host)
    await act(async () => root.render(view(updatedAt)))
    return { host, root }
  }
  const session = await open(100)
  // An autosave moves the list's save date on while it stays open.
  await act(async () => session.root.render(view(150)))
  const wargear = [...session.host.querySelectorAll('button')].find((button) => button.textContent === 'Custodian Wardens’ wargear')
  await act(async () => wargear?.click())
  const reopened = await open(150)
  expect([onSelectUnit.mock.calls, reopened.host.querySelector('[data-roster-conversion]')]).toEqual([[[2]], null])
})

it('shows while the list is as the move left it, and not once it is saved after', () => {
  expect([conversionShown(record, 100), conversionShown(record, 101)]).toEqual([true, false])
})
