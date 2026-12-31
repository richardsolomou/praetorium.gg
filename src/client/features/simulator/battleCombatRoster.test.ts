import { describe, expect, it } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { CombatCarrier } from '../../../core/combatLoadout'
import { datasheetFixture } from '../../../core/datasheet.fixtures'
import { battleCombatRoster } from './battleCombatRoster'
import { comparedUnits, inactivePicks, joinedHalf, unitPicks, unitReads } from './battleUnits'
import { rosterCombatSnapshot } from './rosterCombat'

const unit = (index: number, entryId: string, over: Partial<UnitState> = {}): UnitState => ({
  key: `${index}-${entryId}`,
  entryId,
  name: entryId,
  points: 100,
  models: 5,
  alive: 3,
  damage: 1,
  wounds: 2,
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
  ...over,
})
const player = () => ({
  name: 'Player',
  roster: {
    name: 'Army',
    text: '',
    built: {
      catalogueId: 'faction',
      revision: 'rev',
      limit: 2000,
      detachment: 'Detachment',
      disposition: 'disposition',
      detachmentIds: ['detachment'],
      picks: [{ entryId: 'dead' }, { entryId: 'squad', models: 5, choices: { weapon: 'rifle' } }, { entryId: 'leader', attachedTo: 1 }],
      units: [],
    },
  },
  units: [unit(0, 'dead', { destroyed: true, alive: 0 }), unit(1, 'squad'), unit(2, 'leader', { models: 1, alive: 1, damage: 0 })],
})

describe('battle combat rosters', () => {
  it('keeps the frozen loadout and detachment while carrying live health separately', () => {
    const roster = battleCombatRoster(player())!
    expect({ pick: roster.picks[1], detachments: roster.detachmentIds, health: roster.battle?.units[1] }).toEqual({
      pick: { entryId: 'squad', models: 5, choices: { weapon: 'rifle' }, attachedTo: undefined },
      detachments: ['detachment'],
      health: { key: '1-squad', available: true, name: 'squad', models: 3, startingModels: 5, damage: 1, wounds: 2 },
    })
  })
  it('preserves frozen attachment indices and starts on a living unit', () =>
    expect({ attachedTo: battleCombatRoster(player())!.picks[2]!.attachedTo, selected: battleCombatRoster(player())!.pickIndex }).toEqual({
      attachedTo: 1,
      selected: 1,
    }))
  it('removes the attachment when its bodyguard is gone', () => {
    const value = player()
    value.units[1] = unit(1, 'squad', { destroyed: true, alive: 0 })
    expect(battleCombatRoster(value)!.picks[2]!.attachedTo).toBeUndefined()
  })
  it('offers units off the table, whose rules reach only themselves and the units attached to them', () => {
    const value = player()
    value.roster.built.picks.push({ entryId: 'reserve' }, { entryId: 'escort', attachedTo: 3 })
    value.units.push(unit(3, 'reserve', { formation: 'deep-strike' }), unit(4, 'escort', { formation: 'deep-strike' }))
    const roster = battleCombatRoster(value)!
    expect(comparedUnits(roster)).toEqual([1, 3])
    expect([inactivePicks(roster, 1), inactivePicks(roster, 3)]).toEqual([[0, 3, 4], [0]])
    const { reads, placed } = unitReads(roster, [1, 3])
    expect(placed.map(({ read }) => reads[read]!.inactivePicks)).toEqual([[0, 3, 4], [0]])
  })
  it('starts on a unit on the table, and on one off it only where none is', () => {
    const value = player()
    value.units[1]!.formation = 'strategic-reserves'
    expect(battleCombatRoster(value)!.pickIndex).toBe(2)
    value.units[2]!.formation = 'strategic-reserves'
    expect(battleCombatRoster(value)!.pickIndex).toBe(1)
  })
  it('brings destroyed units back at full strength once the battle is over', () =>
    expect(battleCombatRoster(player(), true)!.battle?.units[0]).toMatchObject({ available: true, models: 5, damage: 0 }))
  it('gives each unit the options the battle recorded for it', () => {
    const recorded = { '1-squad': [{ rule: 'Combat Doctrines', options: ['Tactical Doctrine'] }] }
    expect(battleCombatRoster(player(), false, undefined, recorded)!.battle?.units.map((member) => member.picks)).toEqual([
      undefined,
      recorded['1-squad'],
      undefined,
    ])
  })
  it('does not invent loadouts for old text-only armies', () =>
    expect(battleCombatRoster({ name: 'Player', units: [], roster: { name: 'Army', text: 'Squad' } })).toBeNull())
  it('names a retired army by the faction its battle froze, which the catalogue no longer has', () => {
    const value = player()
    const frozenRules = {
      faction: { id: 'retired~faction', slug: 'faction', name: 'Faction', displayName: 'Faction', icon: null, detachments: [] },
      stratagems: [],
      keywordRules: [],
      dataslate: null,
    }
    expect(battleCombatRoster({ ...value, roster: { ...value.roster, frozenRules } })!.battle?.faction).toMatchObject({
      id: 'retired~faction',
      displayName: 'Faction',
    })
    expect(battleCombatRoster(player())!.battle?.faction).toBeUndefined()
  })
})

describe('a split unit in the simulator', () => {
  const line = (name: string, models: number, piece: string) => ({
    name,
    models,
    wargear: models ? [{ name: piece, count: models }] : [],
  })
  const lines = (troopers: number, gunners: number) => [line('Trooper', troopers, 'Rifle'), line('Gunner', gunners, 'Lance')]
  const wargear = [
    { name: 'Rifle', count: 4 },
    { name: 'Lance', count: 1 },
  ]
  const half = (key: string, troopers: number, gunners: number, points: number, over: Partial<UnitState> = {}) =>
    unit(1, 'squad', {
      key,
      name: `squad, half ${key === '1-squad' ? 1 : 2}`,
      splitFrom: { key: '1-squad' },
      points,
      models: troopers + gunners,
      alive: troopers + gunners,
      damage: 0,
      modelLines: lines(troopers, gunners),
      lines: [troopers, gunners].map((alive) => ({ alive, damage: 0 })),
      ...over,
    })
  /** A squad of four troopers and a gunner, split two and one from two, its leader with the second half. */
  const split = (first: Partial<UnitState> = {}, second: Partial<UnitState> = {}) => {
    const value = player()
    return {
      ...value,
      units: [
        value.units[0]!,
        half('1-squad', 2, 1, 51, first),
        { ...value.units[2]!, attachedTo: '1-half-2' },
        half('1-half-2', 2, 0, 50, second),
      ],
      splitOriginals: [{ ...unit(1, 'squad'), modelLines: lines(4, 1), wargear }],
    }
  }
  const carriers: CombatCarrier[] = [
    { name: 'Trooper', models: 4, modelProfileIds: ['model'], weapons: [{ name: 'Rifle', count: 4, profileIds: ['Rifle'] }] },
    { name: 'Gunner', models: 1, modelProfileIds: ['model'], weapons: [{ name: 'Lance', count: 1, profileIds: ['Lance'] }] },
  ]
  const weapon = (id: string, count: number) => ({ id, name: id, type: 'Ranged Weapons', count, values: [] })
  const read = {
    selected: datasheetFixture({
      profiles: [{ id: 'model', name: 'Model', type: 'Unit', values: [] }, weapon('Rifle', 4), weapon('Lance', 1)],
    }),
    models: 5,
    carriers,
    rules: [],
    companions: [],
    attachmentErrors: [],
  } as unknown as Parameters<typeof rosterCombatSnapshot>[0]
  const weaponsOf = (value: ReturnType<typeof split>, unitIndex: number, finished = false) => {
    const roster = battleCombatRoster(value, finished)!
    const { sheet, models, startingModels } = rosterCombatSnapshot(read, roster.picks, { units: roster.battle!.units, unitIndex })
    const counts = sheet.profiles.flatMap(({ id, count }) => (count === undefined ? [] : [[id, count]]))
    return { models, startingModels, ...Object.fromEntries(counts) }
  }

  it("fields each half with its own models' weapons, which add up to the squad's, at its own size and points", () => {
    expect([weaponsOf(split(), 1), weaponsOf(split(), 3)]).toEqual([
      { models: 3, startingModels: 3, Rifle: 2, Lance: 1 },
      { models: 2, startingModels: 2, Rifle: 2 },
    ])
    expect(battleCombatRoster(split())!.battle!.units.map((each) => each.split?.points)).toEqual([undefined, 51, undefined, 50])
  })

  it("takes a half's casualties from it alone, and brings a destroyed one back as its own models once the battle is over", () => {
    const hurt = {
      alive: 2,
      lines: [
        { alive: 2, damage: 0 },
        { alive: 0, damage: 0 },
      ],
    }
    expect([weaponsOf(split(hurt), 1), weaponsOf(split(hurt), 3)]).toEqual([
      { models: 2, startingModels: 3, Rifle: 2 },
      { models: 2, startingModels: 2, Rifle: 2 },
    ])
    const lost = { destroyed: true, alive: 0, lines: [0, 0].map((alive) => ({ alive, damage: 0 })) }
    expect(weaponsOf(split(lost), 1, true)).toEqual({ models: 3, startingModels: 3, Rifle: 2, Lance: 1 })
  })

  it('offers both halves, and reads each as its leader joined it without adding a pick to the list', () => {
    const roster = battleCombatRoster(split())!
    expect(comparedUnits(roster)).toEqual([1, 3])
    expect(roster.picks).toHaveLength(3)
    expect([1, 2, 3].map((index) => unitPicks(roster, index)[2]!.attachedTo)).toEqual([undefined, 1, 1])
    const { reads, placed } = unitReads(roster, [1, 3])
    expect(placed.map(({ read: at }) => reads[at]!).map(({ picks, pickIndices }) => [pickIndices, picks[2]!.attachedTo])).toEqual([
      [[1], undefined],
      [[1], 1],
    ])
  })

  it('keeps the squad’s rules while either half is on the table, and its leader standing once his half is not', () => {
    const embarked = battleCombatRoster(split({ formation: 'embarked' }))!
    expect([comparedUnits(embarked), inactivePicks(embarked)]).toEqual([[1, 3], [0]])
    const fallen = battleCombatRoster(split({}, { destroyed: true, alive: 0 }))!
    expect([comparedUnits(fallen), inactivePicks(fallen), fallen.picks[2]!.attachedTo]).toEqual([[1, 2], [0], undefined])
  })

  it('takes a unit attached through another to the half they are with', () => {
    const fielded = (value: ReturnType<typeof split>) => ({
      ...value,
      roster: {
        ...value.roster,
        built: { ...value.roster.built, picks: [...value.roster.built.picks, { entryId: 'protector', attachedTo: 2 }] },
      },
      units: [...value.units.slice(0, 3), unit(3, 'protector', { attachedTo: '2-leader', models: 1, alive: 1 }), value.units[3]!],
    })
    const roster = battleCombatRoster(fielded(split()))!
    expect([joinedHalf(roster, 3), joinedHalf(roster, 1)]).toEqual([4, undefined])
    expect(unitPicks(roster, 3).map((pick) => pick.attachedTo)).toEqual([undefined, undefined, 1, 2])
    // Once that half falls they stand alone together, whatever the other half does.
    const alone = battleCombatRoster(fielded(split({}, { destroyed: true, alive: 0 })))!
    expect([joinedHalf(alone, 2), joinedHalf(alone, 3)]).toEqual([undefined, undefined])
    expect(unitPicks(alone, 3).map((pick) => pick.attachedTo)).toEqual([undefined, undefined, undefined, 2])
  })

  it('reads an army nobody split in one request, as before', () => {
    const roster = battleCombatRoster(player())!
    expect(unitReads(roster, comparedUnits(roster)).reads).toEqual([{ picks: roster.picks, pickIndices: [1], inactivePicks: [0] }])
    expect(unitPicks(roster, 1)).toBe(roster.picks)
  })
})
