import { routineChoicesFixture } from '../../../core/combat.fixtures'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { Army } from '../../sides'
import { battleChoicesQuery, combatantDatasheetQuery, loadoutDatasheetsQuery, meQuery, setupPriceQuery } from '../../queries'
import { ArmyLoadout, fallenPicks, loadoutPicksBattle, standingLoadoutPicks, standingWargear, standingWargearCounts } from './ArmyLoadout'
import { armyPickSources, fieldedPlacement } from './armyPickSources'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import { normalisePicks } from '../rosters/rosterPicks'
import { standingMark } from '../rosters/builder/LoadoutControls'
import { profilesCarry, profileWargearIds, weaponTotals } from '../rosters/builder/loadoutModel'
import { type BattleChoicePicks, unitPicksOf, withUnitPicks } from '../../../core/battleChoicePicks'

const unit = {
  key: '0-retired-entry',
  entryId: 'retired-entry',
  name: 'Plague Marines',
  points: 90,
  models: 5,
  wargear: [{ name: 'Plague knife', count: 5 }],
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
} as UnitState
const built = {
  catalogueId: 'death-guard',
  revision: 'abc',
  limit: 2_000,
  detachment: null,
  disposition: null,
  detachmentIds: [],
  picks: [{ entryId: 'retired-entry', models: 5 }],
  units: [unit],
}
const army = { roster: { name: 'Fielded', text: '', built }, units: [unit] } as unknown as Army

describe('a fielded unit in battle', () => {
  it('shows what the list recorded when its rules version can no longer build it', () => {
    const queryClient = new QueryClient()
    const request = setupPriceQuery({ ...built, detachmentIds: [], fielded: { at: undefined } }, built.picks)
    queryClient.setQueryData(request.queryKey, { units: [] } as never)

    const markup = renderToStaticMarkup(
      createElement(QueryClientProvider, { client: queryClient }, createElement(ArmyLoadout, { army, unit })),
    )

    expect(markup).toContain('5× Plague knife')
  })
})

describe('a fielded unit whose wargear fills a named place', () => {
  it('shows its weapons without their places, as the battle counts only the survivors', () => {
    const tank = { ...unit, key: '0-tank', entryId: 'tank', name: 'Tank', models: 1, wargear: [{ name: 'Flamer', count: 1 }] } as UnitState
    const fielded = { ...built, catalogueId: 'host', picks: [{ entryId: 'tank', models: 1 }], units: [tank] }
    const priced = {
      key: 0,
      entryId: 'tank',
      name: 'Tank',
      points: 100,
      size: { min: 1, max: 1, models: 1, resizable: false },
      toggles: [],
      choices: [
        {
          key: 'hull',
          name: 'Hull',
          chosen: 'flamer',
          optional: true,
          carried: false,
          room: 1,
          uniform: false,
          owner: null,
          ownSlot: true,
          addsOnly: true,
          slotLabel: 'Hull weapon',
          options: [{ id: 'flamer', name: 'Flamer', points: 0, count: 1, min: 0, max: 1 }],
        },
      ],
      models: [
        {
          name: 'Tank',
          fixed: [],
          members: [{ id: 'tank', choiceKey: null, baseCount: 1 }],
          rows: [{ name: 'Flamer', choiceKey: 'hull', optionId: 'flamer' }],
        },
      ],
    }
    const sheet = datasheetFixture({
      id: 'tank',
      slug: 'tank',
      name: 'Tank',
      profiles: [{ id: 'flamer', name: 'Flamer', type: 'Ranged Weapons', values: [] }],
    })
    const queryClient = new QueryClient()
    const picks = normalisePicks(fielded.picks)
    queryClient.setQueryData(setupPriceQuery({ ...fielded, detachmentIds: [], fielded: { at: undefined } }, picks).queryKey, {
      units: [priced],
    } as never)
    queryClient.setQueryData(loadoutDatasheetsQuery('host', 'tank', [], picks, 0, undefined, { at: undefined }).queryKey, {
      selected: sheet,
      available: sheet,
      carriers: [],
    })

    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ArmyLoadout, {
          army: { roster: { name: 'Fielded', text: '', built: fielded }, units: [tank] } as unknown as Army,
          unit: tank,
        }),
      ),
    )

    expect([markup.includes('Flamer'), markup.includes('Hull weapon')]).toEqual([true, false])
  })
})

describe('wargear in a battle with casualties', () => {
  const vanguard = {
    ...unit,
    name: 'Skitarii Vanguard',
    models: 10,
    modelLines: [
      { name: 'Skitarii Vanguard Alpha', models: 1, wargear: [{ name: 'Radium carbine', count: 1 }] },
      { name: 'Skitarii Vanguard', models: 8, wargear: [{ name: 'Radium carbine', count: 8 }] },
      {
        name: 'Omnispex',
        models: 1,
        wargear: [
          { name: 'Radium carbine', count: 1 },
          { name: 'Omnispex', count: 1 },
        ],
      },
    ],
    lines: [
      { alive: 1, damage: 0 },
      { alive: 8, damage: 0 },
      { alive: 0, damage: 0 },
    ],
  } as UnitState

  it('counts only what the models still standing carry', () => {
    expect(standingWargear(vanguard)?.left((piece) => piece === 'Radium carbine')).toBe(9)
  })

  it('counts a half’s own wargear where the list tells no models apart, and leaves out what only the other half holds', () => {
    const half = { ...unit, splitFrom: { key: unit.key }, models: 5, wargear: [{ name: 'Radium carbine', count: 5 }] } as UnitState
    const standing = standingWargear(half, undefined, ['Arc rifle'])
    expect([
      standing?.left((piece) => piece === 'Radium carbine'),
      standing?.half?.models,
      standing?.half?.absent((piece) => piece === 'Arc rifle'),
      standing?.half?.absent((piece) => piece === 'Radium carbine'),
    ]).toEqual([5, 5, true, false])
  })
})

describe('a unit card in a battle with casualties', () => {
  it('keeps a combined weapon row standing when one of its records still has a bearer', () => {
    const record = { id: 'adeptus-mechanicus.skitarii-vanguard.radium-carbine', count: 1 }
    const alternate = { id: 'alternate-carbine', count: 1 }
    const vanguard = {
      ...unit,
      models: 2,
      wargear: [{ name: 'Radium carbine', count: 2, records: [record, alternate] }],
      modelLines: [
        { name: 'Fallen Vanguard', models: 1, wargear: [{ name: 'Radium carbine', count: 1, records: [alternate] }] },
        { name: 'Skitarii Vanguard', models: 1, wargear: [{ name: 'Renamed', count: 1, records: [record] }] },
      ],
      lines: [
        { alive: 0, damage: 0 },
        { alive: 1, damage: 0 },
      ],
    } as UnitState
    expect(standingWargearCounts(vanguard).map(({ name, count }) => ({ name, count }))).toEqual([{ name: 'Radium carbine', count: 1 }])
    const named = { name: 'Radium carbine', type: 'Ranged Weapons', values: [] }
    const one = { ...named, id: 'alternate-profile', wargear: alternate.id }
    const two = { ...named, id: 'carbine-profile', wargear: record.id }
    const mark = standingMark(standingWargear(vanguard, 1)!)
    const combined = weaponTotals([one, two])
    const separate = weaponTotals([one, { ...two, values: [{ name: 'Damage', value: '2' }] }])
    expect(combined).toHaveLength(1)
    expect(separate).toHaveLength(2)
    expect([mark(combined), mark(separate)]).toEqual([
      { fallen: false, sought: true, left: 1 },
      { fallen: false, sought: true, left: 1 },
    ])
  })

  it('hides the weapon record held only by the other half, including when both weapons have the same name', () => {
    const one = { id: 'rifle-a', count: 5 }
    const two = { id: 'rifle-b', count: 5 }
    const original = [{ name: 'Rifle', count: 10, records: [one, two] }]
    const half = {
      ...unit,
      models: 5,
      splitFrom: { key: unit.key },
      wargear: [{ name: 'Rifle', count: 5, records: [one] }],
    } as UnitState
    const standing = standingWargear(half, undefined, [], original)!
    const rifle = { name: 'Rifle', type: 'Ranged Weapons', values: [] }
    const held = { ...rifle, id: 'profile-a', wargear: one.id }
    const lost = { ...rifle, id: 'profile-b', wargear: two.id }
    const absent = (weapon: typeof held) => standing.half?.absent((piece) => profilesCarry([weapon], piece), profileWargearIds(weapon))
    expect([absent(held), absent(lost), standingMark(standing)([held]).left]).toEqual([false, true, 5])
    const combined = weaponTotals([held, lost])[0]!
    expect(standing.half?.absent((piece) => profilesCarry([combined], piece), profileWargearIds(combined))).toBe(false)
  })

  it('leaves out wargear no model still standing carries', () => {
    const vanguard = {
      ...unit,
      models: 2,
      wargear: [
        { name: 'Radium carbine', count: 2 },
        { name: 'Omnispex', count: 1 },
      ],
      modelLines: [
        { name: 'Skitarii Vanguard', models: 1, wargear: [{ name: 'Radium carbine', count: 1 }] },
        {
          name: 'Omnispex',
          models: 1,
          wargear: [
            { name: 'Radium carbine', count: 1 },
            { name: 'Omnispex', count: 1 },
          ],
        },
      ],
      lines: [
        { alive: 1, damage: 0 },
        { alive: 0, damage: 0 },
      ],
    } as UnitState
    expect(standingWargearCounts(vanguard)).toEqual([{ name: 'Radium carbine', count: 1 }])
  })
})

describe('the picks a battle datasheet is read with', () => {
  const fielded = (entryId: string, destroyed = false) => ({ entryId, destroyed })
  const priced = (...entryIds: [number, string][]) => entryIds.map(([key, entryId]) => ({ key, entryId }))
  const joined = (picks: readonly { attachedTo?: number }[]) => picks.map((pick) => pick.attachedTo)

  it('cuts a destroyed member from its attached unit at both ends and keeps the others joined', () => {
    // Warriors led by a Cryptek and a Noble, and Wraiths led by a Technomancer.
    const picks = [
      { entryId: 'warriors' },
      { entryId: 'cryptek', attachedTo: 0 },
      { entryId: 'noble', attachedTo: 0 },
      { entryId: 'wraiths' },
      { entryId: 'technomancer', attachedTo: 3 },
    ]
    const units = picks.map(({ entryId }) => fielded(entryId))
    const kept = priced([0, 'warriors'], [1, 'cryptek'], [2, 'noble'], [3, 'wraiths'], [4, 'technomancer'])
    const fallen = (...at: number[]) => units.map((member, index) => ({ ...member, destroyed: at.includes(index) }))

    expect(joined(standingLoadoutPicks(picks, units, kept))).toEqual([undefined, 0, 0, undefined, 3])
    expect(joined(standingLoadoutPicks(picks, fallen(4), kept))).toEqual([undefined, 0, 0, undefined, undefined])
    expect(joined(standingLoadoutPicks(picks, fallen(1), kept))).toEqual([undefined, undefined, 0, undefined, 3])
    expect(joined(standingLoadoutPicks(picks, fallen(0), kept))).toEqual([undefined, undefined, undefined, undefined, 3])
  })

  it('finds the pick a destroyed unit came from past a pick the price skipped, among copies of one datasheet', () => {
    // The second pick priced to nothing, so the battle's second Wraiths unit is the list's third pick.
    const picks = [{ entryId: 'wraiths' }, { entryId: 'retired' }, { entryId: 'wraiths' }, { entryId: 'technomancer', attachedTo: 2 }]
    const kept = priced([0, 'wraiths'], [2, 'wraiths'], [3, 'technomancer'])

    const first = [fielded('wraiths', true), fielded('wraiths'), fielded('technomancer')]
    expect(joined(standingLoadoutPicks(picks, first, kept))).toEqual([undefined, undefined, undefined, 2])
    const second = [fielded('wraiths'), fielded('wraiths', true), fielded('technomancer')]
    expect(joined(standingLoadoutPicks(picks, second, kept))).toEqual([undefined, undefined, undefined, undefined])
    // A unit whose datasheet is not the one priced at its place is left standing rather than guessed at.
    const unpriced = [fielded('wraiths'), fielded('immortals', true), fielded('technomancer')]
    expect(joined(standingLoadoutPicks(picks, unpriced, kept))).toEqual([undefined, undefined, undefined, 2])
  })

  // Two squads of one datasheet, the first split, its captain with the second half.
  const splitSquad = ({ first = false, second = false } = {}) =>
    [
      { key: '0-squad', entryId: 'squad', splitFrom: { key: '0-squad' }, destroyed: first },
      { key: '1-captain', entryId: 'captain', attachedTo: '0-half-2', destroyed: false },
      { key: '2-squad', entryId: 'squad', destroyed: false },
      { key: '0-half-2', entryId: 'squad', splitFrom: { key: '0-squad' }, destroyed: second },
    ] as UnitState[]
  const squadPicks = [{ entryId: 'squad' }, { entryId: 'captain', attachedTo: 0 }, { entryId: 'squad' }]
  const squadsPriced = priced([0, 'squad'], [1, 'captain'], [2, 'squad'])

  it('joins a captain to the half of a split squad he is with, and to neither once it falls', () => {
    const read = (reader: number, fallenHalves = {}) => {
      const units = splitSquad(fallenHalves)
      return joined(standingLoadoutPicks(squadPicks, units, squadsPriced, units[reader]))[1]
    }
    expect([read(0), read(1), read(3), read(0, { second: true }), read(1, { second: true }), read(3, { first: true })]).toEqual([
      undefined,
      0,
      0,
      undefined,
      undefined,
      0,
    ])
  })

  it('counts a split squad fallen only once both halves are', () => {
    const fallenOf = (halves: { first?: boolean; second?: boolean }) => fallenPicks(splitSquad(halves), squadsPriced)
    expect([fallenOf({ first: true }), fallenOf({ second: true }), fallenOf({ first: true, second: true })]).toEqual([[], [], [0]])
    // A frozen read places the second half too.
    const units = splitSquad({ second: true })
    expect(fallenPicks(units, fieldedPlacement(units, squadPicks))).toEqual([])
  })

  it('keeps each half’s in-battle picks apart, its captain sharing his own half’s', () => {
    const units = splitSquad()
    const at = (reader: number) => loadoutPicksBattle(squadPicks, units, squadsPriced, 1, units[reader])
    const press = (stored: BattleChoicePicks['units'], reader: number, option: string) => {
      const { kept, ...battle } = at(reader)
      return withUnitPicks(stored, kept!.standing, kept!.place, 'Order', [option], battle)
    }
    const shown = (stored: BattleChoicePicks['units']) =>
      [0, 1, 2, 3].map((reader) => unitPicksOf(stored, at(reader).kept!.standing, at(reader).kept!.place, 'Order', at(reader)))
    const first = press({}, 0, 'Take Aim')
    expect(shown(first)).toEqual([['Take Aim'], undefined, undefined, undefined])
    expect(shown(press(first, 3, 'Move'))).toEqual([['Take Aim'], ['Move'], undefined, ['Move']])
  })

  it('reads either half by the pick its squad was fielded from, never the other squad’s', () => {
    const giving = (rule: string) => ({ battleChoicePicks: [{ rule } as never] })
    const combatants = [giving('First squad'), null, giving('Second squad')]
    const rulesOf = (placed: { key: number; entryId: string }[]) =>
      armyPickSources(splitSquad(), placed, combatants).lines.map(({ keys, picks }) => [keys[0], picks.map((pick) => pick.rule)])
    const expected = [
      ['0-squad', ['First squad']],
      ['2-squad', ['Second squad']],
      ['0-half-2', ['First squad']],
    ]
    expect(rulesOf(squadsPriced)).toEqual(expected)
    expect(rulesOf(fieldedPlacement(splitSquad(), squadPicks))).toEqual(expected)
  })

  it("keeps an attached unit's in-battle pick, made under its host, once the host falls", () => {
    // Wraiths led by a Technomancer, given a routine while joined, which the whole attached unit keeps under the Wraiths.
    const member = (key: number, entryId: string, destroyed: boolean) =>
      ({ ...unit, key: `${key}-${entryId}`, entryId, name: entryId, models: 1, wargear: [], destroyed }) as UnitState
    const wraiths = member(0, 'wraiths', true)
    const technomancer = member(1, 'technomancer', false)
    const list = { ...built, catalogueId: 'necrons', picks: [{ entryId: 'wraiths' }, { entryId: 'technomancer', attachedTo: 0 }] }
    const picks = normalisePicks(list.picks)
    // The Wraiths have fallen, so the Technomancer's datasheet is read alone.
    const standing = picks.map((pick) => ({ ...pick, attachedTo: undefined }))
    const pricedUnit = (key: number, entryId: string) => ({
      key,
      entryId,
      name: entryId,
      points: 0,
      size: { min: 1, max: 1, models: 1, resizable: false },
      toggles: [],
      models: [],
      choices: [],
    })
    const sheet = datasheetFixture({ id: 'technomancer', slug: 'technomancer', name: 'Technomancer', profiles: [] })
    const queryClient = new QueryClient()
    queryClient.setQueryData(setupPriceQuery({ ...list, detachmentIds: [], fielded: { at: undefined } }, picks).queryKey, {
      units: [pricedUnit(0, 'wraiths'), pricedUnit(1, 'technomancer')],
    } as never)
    queryClient.setQueryData(loadoutDatasheetsQuery('necrons', 'technomancer', [], standing, 1, undefined, { at: undefined }).queryKey, {
      selected: sheet,
      available: sheet,
      carriers: [],
    })
    // The fallen Wraiths are read as inactive, so none of their rules reach the Technomancer.
    queryClient.setQueryData(combatantDatasheetQuery('necrons', 'technomancer', [], standing, 1, [0], { at: undefined }).queryKey, {
      rules: [routineChoicesFixture],
      battleChoiceAllowances: [],
    } as never)
    queryClient.setQueryData(meQuery().queryKey, { id: 'player' } as never)
    queryClient.setQueryData(battleChoicesQuery('roster:list').queryKey, {
      army: {},
      lineUp: 'wraiths,technomancer',
      units: { '0:Routines': ['Strike Routine'] },
    })

    const markup = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ArmyLoadout, {
          army: { rosterId: 'list', roster: { name: 'Fielded', text: '', built: list }, units: [wraiths, technomancer] } as unknown as Army,
          unit: technomancer,
        }),
      ),
    )
    const pressed = (option: string) => markup.match(new RegExp(`<[^>]*aria-label="${option}"[^>]*>`))?.[0].includes('aria-pressed="true"')

    // Read against the standing picks, the Technomancer alone would lose the routine its attached unit was given.
    expect([pressed('Strike Routine'), pressed('Guard Routine')]).toEqual([true, false])
  })
})

describe('the army’s units a given pick is read across', () => {
  it('keeps a destroyed unit, marked so, as a pick given it still holds in its window', () => {
    const fallen = { ...unit, key: '1-retired-entry', destroyed: true }
    const priced = [0, 1].map((key) => ({ key, entryId: 'retired-entry' }))
    const { lines } = armyPickSources([unit, fallen], priced, [null, null])
    expect(lines.map(({ keys, destroyed }) => [keys, destroyed])).toEqual([
      [[unit.key], undefined],
      [[fallen.key], true],
    ])
  })
})
