import { describe, expect, it, vi } from 'vitest'
import { legacyOptionSelections, type LegacyOptions } from '../../src/core/legacyIds'
import { vsDataDefinitions } from '../../src/core/vsDataConstruction'
import { checkVsUnit } from '../../src/core/vsDataRoster'
import { claimedRead, evenShare, isUneven, mostSharedWords, readsFromNone, soleRead, uniformReadable, uniformShareOf } from './optionShares'

const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
// A squad of two or three that VS Data arms with spears or, every one of them, axes, as Allarus Custodians are.
const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { host: record('Host', {}) },
    unit: { 'host.guard': record('Guard', { faction: 'host', keywords: ['INFANTRY'], sizes: [2, 3] }) },
    model: {
      'host.guard.guard': record('Guard', { unit: 'host.guard', min: 2, max: 3, wargear: { 'host.guard.spear': 1 } }),
    },
    'roster-option': {
      'host.guard.arms': record('Arms', {
        unit: 'host.guard',
        carrier: 'host.guard.guard',
        per: 'carrier',
        uniform: true,
        choose: { min: 0, max: 1 },
        replaces: { 'host.guard.spear': 1 },
        choices: ['host.guard.axe'],
      }),
    },
    wargear: { 'host.guard.spear': record('Spear', {}), 'host.guard.axe': record('Axe', {}) },
  },
})
const problemsOf = (options: Record<string, Record<string, number>>, models = 3) => {
  const found: string[] = []
  checkVsUnit(definitions, { unit: 'host.guard', models: { 'host.guard.guard': models }, options }, (code, message) =>
    found.push(`${code}: ${message}`),
  )
  return found
}
const axe = { 'host.guard.arms': { 'host.guard.axe': 1 } }
const oneAxe = new Map([
  ['axe', 1],
  ['spear', -1],
])
const changeOf = (selections: Record<string, Record<string, number>>) => {
  const n = selections['host.guard.arms']?.['host.guard.axe'] ?? 0
  return new Map([
    ['axe', n],
    ['spear', -n],
  ])
}

describe('uniformShareOf', () => {
  const share = (overrides: Partial<Parameters<typeof uniformShareOf>[0]> = {}) =>
    uniformShareOf({
      readable: true,
      places: 3,
      oneDelta: oneAxe,
      whole: () => ({ 'host.guard.arms': { 'host.guard.axe': 3 } }),
      changeOf,
      refusals: (selections) => problemsOf(selections),
      ...overrides,
    })

  it('reads one axe as a third of the squad’s, which VS Data refuses alone only for its unevenness', () => {
    expect(problemsOf(axe).length).toBeGreaterThan(0)
    expect(problemsOf(axe).every(isUneven)).toBe(true)
    expect(share()).toEqual(axe)
  })

  it('reads nothing at a size only the catalogue fields', () => {
    const whole = vi.fn(() => ({ 'host.guard.arms': { 'host.guard.axe': 4 } }))
    const refusals = vi.fn(() => [])
    expect(share({ readable: false, places: 4, whole, refusals })).toBeNull()
    expect(whole).not.toHaveBeenCalled()
    expect(refusals).not.toHaveBeenCalled()
  })

  it('reads nothing where VS Data accepts the share alone, or refuses it for more than unevenness', () => {
    expect(share({ refusals: () => [] })).toBeNull()
    expect(share({ refusals: () => ['option-uniform: x', 'option-cap: y'] })).toBeNull()
  })

  it('reads nothing where the share changes otherwise than one place’s choice does', () => {
    expect(share({ oneDelta: new Map([['axe', 1]]) })).toBeNull()
  })
})

describe('uniformReadable', () => {
  it('reads a size VS Data declares, the option fitting every place', () => {
    expect(uniformReadable([2, 4], 4, 4, 4)).toBe(true)
    expect(uniformReadable([2, 4], 4, 4, 5)).toBe(false)
  })

  it('reads no size between those VS Data declares, though its model counts reach it, so the share is never checked', () => {
    const whole = vi.fn(() => ({ 'host.guard.arms': { 'host.guard.axe': 3 } }))
    const refusals = vi.fn(() => ['option-uniform: x'])
    const readable = uniformReadable([2, 4], 3, 3, 3)
    expect(readable).toBe(false)
    expect(uniformShareOf({ readable, places: 3, oneDelta: oneAxe, whole, changeOf, refusals })).toBeNull()
    expect(whole).not.toHaveBeenCalled()
    expect(refusals).not.toHaveBeenCalled()
  })
})

describe('a group only three models field, read from none', () => {
  const group = 'composition/three/arms'
  const entry: LegacyOptions[string] = {
    unit: 'host.guard',
    choices: { [`${group}|spear`]: { options: {} }, [`${group}|axe`]: { options: axe } },
    unmatched: [],
  }
  const built = [{ key: group, room: 3, chosen: 'spear' }]
  const read = (held: Record<string, number>) => legacyOptionSelections(entry, { spreads: { [group]: held } }, () => 0, built)!.selections

  it('reads every axe a squad of three holds', () => {
    expect(read({ spear: 0, axe: 3 })).toEqual({ 'host.guard.arms': { 'host.guard.axe': 3 } })
    expect(problemsOf(read({ spear: 0, axe: 3 }))).toEqual([])
    expect(read({ spear: 3, axe: 0 })).toEqual({})
  })

  it('leaves a mixed pick to the catalogue, VS Data refusing it only for its unevenness', () => {
    const problems = problemsOf(read({ spear: 2, axe: 1 }))
    expect(problems.length).toBeGreaterThan(0)
    expect(problems.every(isUneven)).toBe(true)
  })
})

describe('readsFromNone', () => {
  const group = {
    key: 'composition/ten/weapon',
    chosen: 'bolter',
    options: [
      { id: 'bolter', count: 2 },
      { id: 'cannon', count: 0 },
    ],
  }

  it('reads a group the first fielding lacks, full of its ordinary option', () => {
    expect(readsFromNone(group, 2, { choices: [] })).toBe(true)
  })

  it('reads no group the first fielding holds, nor one partly held or holding another option', () => {
    expect(readsFromNone(group, 2, { choices: [{ key: group.key }] })).toBe(false)
    expect(readsFromNone(group, 3, { choices: [] })).toBe(false)
    expect(
      readsFromNone(
        {
          ...group,
          options: [
            { id: 'bolter', count: 1 },
            { id: 'cannon', count: 1 },
          ],
        },
        2,
        { choices: [] },
      ),
    ).toBe(false)
  })
})

describe('soleRead', () => {
  const sergeant = { 'unit.sergeant-pistol': { 'unit.plasma-pistol': 1 } }

  it('gives a choice to the model the catalogue names where only it can read it', () => {
    expect(
      soleRead(
        [
          { models: ['sergeant'], read: sergeant },
          { models: ['trooper'], read: null },
        ],
        ['sergeant'],
      ),
    ).toEqual(sergeant)
  })

  it('keeps a choice the whole squad can take off any one model', () => {
    expect(
      soleRead(
        [
          { models: ['sergeant'], read: sergeant },
          { models: ['trooper'], read: { 'unit.trooper-pistol': { 'unit.plasma-pistol': 1 } } },
        ],
        ['sergeant'],
      ),
    ).toBeNull()
  })

  it('gives a choice to no model the catalogue doesn’t name', () => {
    expect(
      soleRead(
        [
          { models: ['sergeant'], read: null },
          { models: ['trooper'], read: sergeant },
        ],
        ['sergeant'],
      ),
    ).toBeNull()
  })
})

describe('claimedRead', () => {
  const sergeant = { 'unit.sergeant-pistol': { 'unit.plasma-pistol': 1 } }
  const reads = [
    { models: ['sergeant'], read: sergeant },
    { models: ['trooper'], read: null },
  ]

  it('gives a key to the first claim that alone reads it', () => {
    expect(claimedRead(reads, [['trooper'], ['sergeant']], false)).toEqual(sergeant)
  })

  it('gives a collective group’s key to no model, though one alone reads it and the catalogue names it', () => {
    expect(claimedRead(reads, [['sergeant'], ['sergeant']], true)).toBeNull()
  })
})

describe('evenShare', () => {
  it('reads a whole group swap as one place’s', () => {
    expect(evenShare({ spear: { axe: 3 } }, 3)).toEqual({ spear: { axe: 1 } })
  })

  it('refuses a swap the places do not share evenly', () => {
    expect(evenShare({ spear: { axe: 3 }, wargear: { banner: 1 } }, 3)).toBeNull()
  })
})

describe('mostSharedWords', () => {
  const models = [
    { id: 'stalker', name: 'Deathwatch Veteran with Stalker Bolt Rifle, Bolt Pistol and Knives and Fists' },
    { id: 'gravis', name: 'Gravis Veteran' },
    { id: 'sergeant', name: 'Kill Team Sergeant' },
  ]

  it('narrows a tie to the model sharing the most words', () => {
    expect(mostSharedWords(models, 'Deathwatch Veteran w/ stalker bolt rifle', ['stalker', 'gravis'])).toEqual(['stalker'])
  })

  it('leaves a tie that shares as many words', () => {
    expect(mostSharedWords(models, 'Veteran Sergeant', ['gravis', 'sergeant'])).toBeUndefined()
  })
})
