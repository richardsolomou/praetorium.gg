import { describe, expect, it } from 'vitest'
import type { RosterPick } from '../../../../core/roster'
import { frozenUnits } from '../../../../core/rosterSnapshot'
import { vsTransport } from '../../../../core/transport'
import { editedPicks, embarkCards, entryPlanOf, pickStart, putBacks, startedList, startRows, startTags } from './startModel'

const unit = (
  key: number,
  entryId: string,
  models: number,
  keywords: string[],
  { transport = false, deepStrike = false, points = 80 }: { transport?: boolean; deepStrike?: boolean; points?: number } = {},
) => ({
  key,
  entryId,
  name: entryId,
  points,
  group: transport ? ('transport' as const) : ('battleline' as const),
  keywords,
  toggles: [],
  size: { models, resizable: false },
  attachment: null,
  wargear: [],
  enhancements: [],
  upgrades: [],
  formationOptions: deepStrike ? (['deep-strike'] as const) : [],
  prebattleRules: [],
  ...(transport ? { transport: true } : {}),
})

const units = [
  unit(0, 'Intercessors', 5, ['Infantry']),
  unit(1, 'Captain', 1, ['Infantry', 'Character']),
  unit(2, 'Terminators', 5, ['Infantry'], { deepStrike: true, points: 170 }),
  unit(3, 'Rhino', 1, ['Vehicle', 'Transport'], { transport: true }),
  unit(4, 'Predator', 1, ['Vehicle']),
]
const details = [
  { entryId: 'Rhino', transportCapacity: vsTransport({ loads: [[{ limit: 10, count: 'models', selectors: ['INFANTRY'] }]] })! },
]
const list = (choices: Partial<RosterPick>[] = []) =>
  frozenUnits(
    units.map((entry, at) => ({ ...choices[at], entryId: entry.entryId })),
    units,
    details,
  )
const rows = (choices?: Partial<RosterPick>[], limit?: number) => startRows(list(choices), limit).rows
const offered = (name: string, choices?: Partial<RosterPick>[], limit?: number) =>
  rows(choices, limit)
    .find((row) => row.name === name)!
    .choices.map(({ label, reason }) => (reason ? `${label} (${reason})` : label))

const LED_SQUAD_ABOARD = [{ embarkedIn: 3 }, { attachedTo: 0 }]

describe('where each unit may start', () => {
  it('offers deep strike to a unit that has it, strategic reserves to any other, and a transport to those it can carry', () => {
    expect([offered('Intercessors'), offered('Terminators'), offered('Rhino'), offered('Predator')]).toEqual([
      ['Battlefield', 'Strategic reserves', 'Redeploy to reserves', 'Embarked in Rhino'],
      ['Battlefield', 'Deep strike', 'Redeploy to reserves', 'Embarked in Rhino'],
      ['Battlefield', 'Strategic reserves', 'Redeploy to reserves'],
      ['Battlefield', 'Strategic reserves', 'Redeploy to reserves'],
    ])
  })

  it('plans an attached unit once, with what it holds chosen', () => {
    expect(rows(LED_SQUAD_ABOARD).map(({ name, value }) => [name, value])).toEqual([
      ['Intercessors with Captain', 'embarked:3-Rhino'],
      ['Terminators', 'battlefield'],
      ['Predator', 'battlefield'],
      ['Rhino', 'battlefield'],
    ])
  })

  it('greys out a transport without room and reserves past the limit, with why', () => {
    expect(offered('Terminators', LED_SQUAD_ABOARD)).toContain('Embarked in Rhino (this transport can carry at most 10 models)')
    expect(offered('Intercessors', [{}, {}, { startsIn: 'deep-strike' }], 200)).toContain(
      'Strategic reserves (over the 200 pt reserve limit)',
    )
    // The units already past the limit count in full, so one that would fit it alone is refused too.
    expect(offered('Predator', [{}, {}, { startsIn: 'deep-strike' }], 100)).toContain('Strategic reserves (over the 100 pt reserve limit)')
  })

  const grouped = (choices?: Partial<RosterPick>[]) =>
    startRows(list(choices)).groups.map(({ label, points, count, entries }) => ({
      label,
      points,
      count,
      entries: entries.map(({ row, load, aboard }) => [
        row.name,
        load && [load.label, load.used, load.capacity],
        aboard.map(({ name }) => name),
      ]),
    }))
  const ABOARD = ['Rhino', ['6/10 models', 6, 10], ['Intercessors with Captain']]

  it('stands passengers under their transport wherever it starts, and counts their points there', () => {
    const plan = [...LED_SQUAD_ABOARD, { startsIn: 'deep-strike' as const }, { startsIn: 'strategic-reserves' as const }]
    expect(grouped(plan)).toEqual([
      { label: 'Deep strike', points: 170, count: 1, entries: [['Terminators', null, []]] },
      { label: 'Strategic reserves', points: 240, count: 2, entries: [ABOARD] },
      { label: 'Battlefield', points: 80, count: 1, entries: [['Predator', null, []]] },
    ])
    expect(grouped(LED_SQUAD_ABOARD)).toEqual([
      { label: 'Battlefield', points: 490, count: 4, entries: [['Terminators', null, []], ['Predator', null, []], ABOARD] },
    ])
  })

  it('says why a planned start can’t happen, and leaves the reserve limit to the plan’s total', () => {
    const problems = (choices: Partial<RosterPick>[], limit?: number) =>
      rows(choices, limit).flatMap(({ name, problem }) => (problem ? [[name, problem]] : []))
    const full = 'this transport can carry at most 10 models'
    expect(problems([...LED_SQUAD_ABOARD, { embarkedIn: 3 }])).toEqual([
      ['Intercessors with Captain', full],
      ['Terminators', full],
    ])
    expect(problems([{}, {}, { startsIn: 'deep-strike' }], 100)).toEqual([])
  })

  it('keeps every unit on the page when a stale plan has a passenger that carries another', () => {
    expect(grouped([{ embarkedIn: 3 }, {}, {}, { embarkedIn: 4 }]).reduce((total, { count }) => total + count, 0)).toBe(5)
  })

  it('counts units riding in a reserved transport among the reserve points', () => {
    const plan = [{ embarkedIn: 3 }, { attachedTo: 0 }, { startsIn: 'deep-strike' as const }, { startsIn: 'strategic-reserves' as const }]
    expect(startRows(list(plan), 200).reservePoints).toBe(80 + 80 + 170 + 80)
  })

  it('plans a redeploy into reserves past the limit, with the passengers of a redeployed transport, and counts none of them', () => {
    const redeploy = { startsIn: 'strategic-reserves' as const, redeploys: true as const }
    const plan = [...LED_SQUAD_ABOARD, { startsIn: 'deep-strike' as const }, redeploy, redeploy]
    expect(grouped(plan)).toEqual([
      { label: 'Deep strike', points: 170, count: 1, entries: [['Terminators', null, []]] },
      { label: 'Redeploy to reserves', points: 320, count: 3, entries: [['Predator', null, []], ABOARD] },
    ])
    expect(startRows(list(plan), 170).reservePoints).toBe(170)
    expect(offered('Predator', plan, 170)).toContain('Redeploy to reserves')
  })
})

describe('a planned unit’s card', () => {
  it('says where it starts, on each card of an attached unit, and nothing on a card that starts on the battlefield', () => {
    const tags = startTags(list([{ embarkedIn: 3 }, { attachedTo: 0 }, { startsIn: 'deep-strike' }, { nickname: 'Ironclad' }]))
    const aboard = { label: 'Embarked in', name: 'Ironclad · Rhino', planned: true, passenger: 0 }
    expect([...tags]).toEqual([
      [0, aboard],
      [1, aboard],
      [2, { label: 'Deep strike', planned: true }],
    ])
  })

  it('says where a unit stands once its battle has placed it, whatever was planned', () => {
    const placed = list(LED_SQUAD_ABOARD).map((each) => ({ ...each, formation: 'battlefield' as const }))
    const moved = placed.map((each, at) => (at === 2 ? { ...each, formation: 'strategic-reserves' as const } : each))
    expect([...startTags(moved)]).toEqual([[2, { label: 'Strategic reserves' }]])
  })
})

describe('the embarks a card offers', () => {
  const cards = (choices?: Partial<RosterPick>[], limit?: number) => embarkCards(list(choices), limit)
  const FULL = 'this transport can carry at most 10 models'

  it('offers a transport on each unit it can carry, and those units on its own card', () => {
    const embarks = cards()
    expect(embarks.get(0)?.canBoard).toEqual([
      { passenger: 0, transport: 3, unit: 'Intercessors', name: 'Rhino', load: '0/10 models', reason: null },
    ])
    expect(embarks.get(3)?.canCarry.map(({ unit: name }) => name)).toEqual(['Intercessors', 'Captain', 'Terminators'])
    expect([embarks.has(4), embarks.get(3)?.canBoard]).toEqual([false, []])
  })

  it('names each unit and transport by its card, which keeps its key when an earlier unit is deleted', () => {
    const embarks = embarkCards(list(), undefined, (at) => at + 100)
    expect([...embarks.keys()].toSorted((left, right) => left - right)).toEqual([100, 101, 102, 103])
    expect(embarks.get(100)?.canBoard).toMatchObject([{ passenger: 100, transport: 103 }])
  })

  it('embarks an attached unit as one by its bodyguard, and refuses whom it leaves no room for', () => {
    const embarks = cards(LED_SQUAD_ABOARD)
    expect(embarks.get(3)?.carries).toEqual(['Intercessors with Captain'])
    expect([embarks.has(0), embarks.has(1)]).toEqual([false, false])
    expect(embarks.get(2)?.canBoard).toMatchObject([{ load: '6/10 models', reason: FULL }])
    expect(embarks.get(3)?.canCarry).toMatchObject([{ unit: 'Terminators', reason: FULL }])
  })

  it('refuses a transport whose reserves the unit would take past the limit, as the dialog does', () => {
    const reserved = cards([{}, {}, {}, { startsIn: 'strategic-reserves' }], 100)
    expect(reserved.get(0)?.canBoard).toMatchObject([{ reason: 'over the 100 pt reserve limit' }])
  })

  it('offers nothing in a list without a transport', () => {
    const [squad, captain] = list()
    expect(embarkCards([squad!, captain!]).size).toBe(0)
  })
})

describe('starts the list can no longer hold', () => {
  const OVERFULL = [{ embarkedIn: 3 }, { attachedTo: 0 }, { embarkedIn: 3 }]

  it('names the passenger that no longer fits, and the one an edit changed before another', () => {
    expect(startedList(list(OVERFULL)).dropped).toEqual([{ card: 2, name: 'Terminators', place: 'Rhino' }])
    expect(startedList(list(OVERFULL), undefined, [1]).dropped).toEqual([{ card: 0, name: 'Intercessors', place: 'Rhino' }])
  })

  it('counts aboard only the units a transport holds, by their host, whatever the plan still says', () => {
    const cardOf = (at: number) => at + 100
    expect([...startedList(list(OVERFULL), cardOf).aboard]).toEqual([[100, { transport: 103, name: 'Rhino' }]])
    expect(startTags(list(OVERFULL), cardOf).get(102)).toMatchObject({ name: 'Rhino' })
  })

  it('names a unit that lost Deep Strike', () => {
    expect(startedList(list([{ startsIn: 'deep-strike' }])).dropped).toEqual([{ card: 0, name: 'Intercessors', place: 'deep strike' }])
  })

  it('puts back only a unit the picks still plan', () => {
    const squad = { key: 2, entryId: 'squad', embarkedIn: 1 }
    const dropped = [{ card: 2, name: 'Squad', place: 'Rhino' }]
    expect([putBacks(dropped, [squad]).length, putBacks(dropped, [{ ...squad, embarkedIn: undefined }]).length]).toEqual([1, 0])
  })
})

it('writes a choice by the pick it names, and a whole plan by the units a sealed list froze', () => {
  const frozen = list(LED_SQUAD_ABOARD)
  const cardOf = (at: number) => at + 100
  expect([
    pickStart(frozen, { formation: 'embarked', transportKey: '3-Rhino' }, cardOf),
    pickStart(frozen, { formation: 'deep-strike' }, cardOf),
    pickStart(frozen, { formation: 'strategic-reserves', redeploys: true }, cardOf),
    pickStart(frozen, null, cardOf),
  ]).toEqual([{ embarkedIn: 103 }, { startsIn: 'deep-strike' }, { startsIn: 'strategic-reserves', redeploys: true }, {}])
  expect(entryPlanOf(frozen)).toEqual({ '0-Intercessors': { formation: 'embarked', transportKey: '3-Rhino' } })
})

describe('edited picks', () => {
  const pick = (key: number, choices: Partial<RosterPick> = {}) => ({ key, entryId: 'Intercessors', ...choices })

  it('names a pick whose choices changed or that an edit added', () => {
    expect(editedPicks([pick(0), pick(1)], [pick(0), pick(1, { models: 10 }), pick(2, { attachedTo: 0 })])).toEqual([1, 2])
  })

  it('does not count a changed start as an edit', () => {
    expect(editedPicks([pick(0, { embarkedIn: 1 })], [pick(0, { startsIn: 'deep-strike' })])).toEqual([])
  })
})
