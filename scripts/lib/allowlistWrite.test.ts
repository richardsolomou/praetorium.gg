import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { LegacySet } from '../../src/core/legacyIds'
import { allowlisted, allowlistSchema, writeAllowlisted } from './allowlistWrite'

const dominion = '1695-8d01-1159-9a13'
// The Dominion's flamer key, a hand correction the freezer keeps but refuses to derive: a fresh run lists it unmatched.
const flamer = 'f4c7-9742-3061-53a2/4230-7ed8-fd90-b9b6/277d-c75c-b09c-4dec|f7e0-497c-c3-ca00'
const handSet = {
  options: {
    'adepta-sororitas.dominion-squad.dominion-loadout': {
      'adepta-sororitas.dominion-squad.artificer-crafted-storm-bolter': -1,
      'adepta-sororitas.dominion-squad.ministorum-flamer': 1,
    },
  },
}
const plainFlamer = {
  options: { 'adepta-sororitas.dominion-squad.dominion-loadout': { 'adepta-sororitas.dominion-squad.ministorum-flamer': 1 } },
}
const banner = 'f4c7-9742-3061-53a2|f0bc-a7dc-a866-a19c'
const bannerValue = {
  options: { 'adepta-sororitas.dominion-squad.dominion-wargear': { 'adepta-sororitas.dominion-squad.simulacrum-imperialis': 1 } },
}
const unmatchedKey = 'f4c7-9742-3061-53a2|0000-0000-0000-0000'
const unit = 'adepta-sororitas.dominion-squad'
const movedTo = 'adepta-sororitas.sisters-dominion'
const baseValue = { options: { 'adepta-sororitas.dominion-squad.dominion-wargear': { 'adepta-sororitas.dominion-squad.bolt-pistol': 1 } } }
const fill = (key: string, value: object | null, entry = dominion) => ({ entry, key, value })

const frozen = { [dominion]: { unit, choices: { [flamer]: handSet }, unmatched: [banner] } }
const derived = { [dominion]: { unit, choices: { [banner]: bannerValue }, unmatched: [flamer, unmatchedKey] } }
const moved = { [dominion]: { ...derived[dominion], unit: movedTo } }
const bannerHeld = { [dominion]: { unit, choices: { [banner]: bannerValue }, unmatched: [flamer] } }
const movedKeeping = { [dominion]: { unit: movedTo, choices: { [banner]: bannerValue }, unmatched: [] } }
const baseUnmatched = { [dominion]: { unit, base: 'unmatched', choices: { [flamer]: handSet }, unmatched: [] } }
const opened = (value: unknown) => ({ [dominion]: { unit, base: baseValue, choices: { [flamer]: value }, unmatched: [] } })

describe('an allowlisted freeze', () => {
  it('writes a key the allowlist names with the value the run derives', () => {
    expect(allowlisted(frozen, derived, [fill(banner, bannerValue)]).units[dominion]!.choices[banner]).toEqual(bannerValue)
  })

  it('leaves a derived key the allowlist does not name unwritten', () => {
    expect(banner in allowlisted(frozen, derived, []).units[dominion]!.choices).toBe(false)
  })

  it('reports a derived key the allowlist does not name pending, with its value', () => {
    expect(allowlisted(frozen, derived, []).pending).toContain(`${dominion}\t${unit}\tkey added\t${banner}\t${JSON.stringify(bannerValue)}`)
  })

  // A guard: the freezer never changed a held value.
  it('keeps a hand-set value the fresh run cannot derive, listed or not', () => {
    for (const fills of [[], [fill(flamer, handSet)]]) {
      const written = allowlisted(frozen, derived, fills).units[dominion]!
      expect([written.choices[flamer], written.unmatched.includes(flamer)]).toEqual([handSet, false])
    }
  })

  it('refuses a listed key whose reviewed value the run no longer derives', () => {
    const { units, errors } = allowlisted(frozen, derived, [fill(banner, plainFlamer)])
    expect([banner in units[dominion]!.choices, errors.length]).toEqual([false, 1])
  })

  it.each([
    ['listed twice', [fill(banner, bannerValue), fill(banner, bannerValue)]],
    ['for an entry the run does not derive', [fill(banner, bannerValue, '0000-0000-0000-0000')]],
    ['for a key the run does not derive', [fill(`${banner}0`, bannerValue)]],
    ['for a key already written', [fill(flamer, handSet)]],
    ['for a key the run leaves unmatched', [fill(unmatchedKey, {})]],
    ['for a base the run does not open', [fill('base', null)]],
  ])('refuses a fill %s', (_, fills) => {
    expect(allowlisted(frozen, derived, fills).errors).toHaveLength(1)
  })

  it('reports a held value the run derives otherwise as a conflict, not a refused fill', () => {
    const { errors, conflicts } = allowlisted(
      bannerHeld,
      { [dominion]: { ...bannerHeld[dominion], choices: { [banner]: plainFlamer } } },
      [],
    )
    expect([errors.length, conflicts.length]).toEqual([0, 1])
  })

  // VS Data may field a unit otherwise than BSData under a held base, as Talonstrike Kill Team after a Deathwatch errata.
  it('keeps a held base the run derives unmatched, and reports one derived otherwise as a conflict', () => {
    const run = (base: unknown) => allowlisted(frozen, { [dominion]: { ...frozen[dominion], base } }, [])
    const unmatched = run('unmatched')
    expect([unmatched.conflicts, unmatched.kept.length, 'base' in unmatched.units[dominion]!]).toEqual([[], 1, false])
    expect(run(baseValue).conflicts).toHaveLength(1)
  })

  it('requires every fill to pin a value', () => {
    const unpinned = { format: 'praetorium.legacy-options-allowlist.v1', fills: [{ entry: dominion, key: 'base' }] }
    expect(allowlistSchema.safeParse(unpinned).success).toBe(false)
  })

  it('reads only fills with the fields the format names', () => {
    const extra = { format: 'praetorium.legacy-options-allowlist.v1', fills: [{ ...fill(banner, bannerValue), note: 'seen' }] }
    expect(allowlistSchema.safeParse(extra).success).toBe(false)
  })
})

describe('a slotted group', () => {
  const slots = { arms: [{ option: 'arm', own: 'plasma', takes: { vulcan: 'vulcan' } }] }
  const armKey = 'arms|vulcan'
  const armValue = { options: { arm: { vulcan: 1 } } }
  const slottedFrozen = { [dominion]: { unit, choices: {}, unmatched: [], slots } }
  const keyed = { [dominion]: { unit, choices: { [armKey]: armValue }, unmatched: [] } }

  it('refuses a listed key of a frozen slotted group, so the group never holds both', () => {
    const run = allowlisted(slottedFrozen, keyed, [fill(armKey, armValue)])
    expect([armKey in run.units[dominion]!.choices, run.units[dominion]!.slots, run.errors.length]).toEqual([false, slots, 1])
  })
})

describe('a set group', () => {
  const sets = { arms: [{ held: { vulcan: 2 }, options: { arm: { 'two-vulcans': 1 } } }] }
  const slots = { arms: [{ option: 'arm', own: 'plasma', takes: { vulcan: 'vulcan' } }] }
  const armKey = 'arms|vulcan'
  const armValue = { options: { arm: { vulcan: 1 } } }

  it('refuses a listed key of a group frozen with sets', () => {
    const frozenSets = { [dominion]: { unit, choices: {}, unmatched: [], sets } }
    const run = allowlisted(frozenSets, { [dominion]: { unit, choices: { [armKey]: armValue }, unmatched: [] } }, [fill(armKey, armValue)])
    expect([armKey in run.units[dominion]!.choices, run.units[dominion]!.sets, run.errors.length]).toEqual([false, sets, 1])
  })

  it('refuses listed sets for a group frozen with slots, so a group is read whole one way', () => {
    const frozenSlots = { [dominion]: { unit, choices: {}, unmatched: [], slots } }
    const run = allowlisted(frozenSlots, { [dominion]: { unit, choices: {}, unmatched: [], sets } }, [
      { entry: dominion, key: 'sets:arms', value: sets.arms },
    ])
    expect([run.units[dominion]!.sets, run.errors]).toEqual([undefined, [`${dominion} sets:arms: refused while slots:arms is frozen`]])
  })

  // As Incubi: one shrine token was mapped key by key, and two are one VS Data choice of their own.
  const tokenKey = 'tokens|token'
  const tokenRows: LegacySet[] = [
    { held: {}, options: {} },
    { held: { token: 1 }, options: { wargear: { token: 1 } } },
    { held: { token: 2 }, options: { wargear: { 'two-tokens': 1 } } },
  ]
  const tokenSets = { tokens: tokenRows }
  const mappedAs = (value: object) => ({ [dominion]: { unit, choices: { [tokenKey]: value }, unmatched: [] } })
  const setsFill = { entry: dominion, key: 'sets:tokens', value: tokenRows }
  const derivedSets = { [dominion]: { unit, choices: {}, unmatched: [], sets: tokenSets } }

  it('takes over the mapped keys of a group where each reads as the row holding it alone', () => {
    const run = allowlisted(mappedAs({ options: { wargear: { token: 1 } } }), derivedSets, [setsFill])
    expect([run.units[dominion]!.choices, run.units[dominion]!.sets, run.errors, run.kept]).toEqual([{}, tokenSets, [], []])
  })

  it('refuses sets for a group whose mapped key reads otherwise than its row', () => {
    const otherwise = { options: { 'other-wargear': { token: 1 } } }
    const run = allowlisted(mappedAs(otherwise), derivedSets, [setsFill])
    expect([run.units[dominion]!.choices, run.units[dominion]!.sets, run.errors.length]).toEqual([{ [tokenKey]: otherwise }, undefined, 1])
  })
})

describe('a moved entry', () => {
  it('keeps the frozen entry when a held value does not derive on the new unit', () => {
    expect(allowlisted(frozen, moved, [fill('entry', { unit: movedTo })]).units[dominion]).toEqual(frozen[dominion])
  })

  it('refuses a listed move while a held value conflicts', () => {
    expect(allowlisted(frozen, moved, [fill('entry', { unit: movedTo })]).errors).toHaveLength(1)
  })

  it('reports the held value that blocks the move', () => {
    expect(allowlisted(frozen, moved, []).pending.some((line) => line.includes(`${flamer} frozen as ${JSON.stringify(handSet)}`))).toBe(
      true,
    )
  })

  // As Big 'Ed Bossbunka, an entry read by its sets alone.
  const shootaRows: LegacySet[] = [
    { held: { shoota: 1 }, options: {} },
    { held: { shoota: 2 }, options: { wargear: { 'big-shoota': 1 } } },
  ]
  const setsHeld = { [dominion]: { unit, choices: {}, unmatched: [], sets: { shootas: shootaRows } } }

  it('refuses a listed move while a frozen set group derives otherwise on the new unit', () => {
    const missingRow = { [dominion]: { unit: movedTo, choices: {}, unmatched: [], sets: { shootas: shootaRows.slice(0, 1) } } }
    const run = allowlisted(setsHeld, missingRow, [fill('entry', { unit: movedTo })])
    expect([run.units[dominion], run.errors.length]).toEqual([setsHeld[dominion], 1])
  })

  it('moves with its set groups where each derives the same on the new unit', () => {
    const same = { [dominion]: { unit: movedTo, choices: {}, unmatched: [], sets: { shootas: shootaRows } } }
    expect(allowlisted(setsHeld, same, [fill('entry', { unit: movedTo })]).units[dominion]).toEqual(same[dominion])
  })

  it('moves with every held value and unmatched key where each held value derives the same', () => {
    expect(allowlisted(bannerHeld, movedKeeping, [fill('entry', { unit: movedTo })]).units[dominion]).toEqual({
      unit: movedTo,
      choices: { [banner]: bannerValue },
      unmatched: [flamer],
    })
  })
})

describe('an opened base', () => {
  it('stays unmatched while a held key derives otherwise with it', () => {
    expect(allowlisted(baseUnmatched, opened(plainFlamer), [fill('base', baseValue)]).units[dominion]!.base).toBe('unmatched')
  })

  it('is pinned as null where it needs no selections', () => {
    const none = { [dominion]: { unit, choices: { [flamer]: handSet }, unmatched: [] } }
    expect('base' in allowlisted(baseUnmatched, none, [fill('base', null)]).units[dominion]!).toBe(false)
  })

  it('is written where every held key derives the same with it', () => {
    expect(allowlisted(baseUnmatched, opened(handSet), [fill('base', baseValue)]).units[dominion]!.base).toEqual(baseValue)
  })
})

describe('writing from the allowlist file', () => {
  const run = (
    fills: unknown[],
    frozenMap: Parameters<typeof allowlisted>[0],
    derivedMap: Parameters<typeof allowlisted>[1],
    write = true,
  ) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'allowlist-'))
    const file = path.join(directory, 'options.json')
    const allowlistFile = path.join(directory, 'options-allowlist.json')
    fs.writeFileSync(file, 'frozen\n')
    fs.writeFileSync(allowlistFile, JSON.stringify({ format: 'praetorium.legacy-options-allowlist.v1', fills }))
    const { conflicts, written } = writeAllowlisted({ file, allowlistFile, frozen: frozenMap, derived: derivedMap, write })
    const text = fs.readFileSync(file, 'utf8')
    fs.rmSync(directory, { recursive: true })
    return { text, conflicts, written }
  }

  it('writes the fills the file lists', () => {
    expect(JSON.parse(run([fill(banner, bannerValue)], frozen, derived).text).units[dominion].choices[banner]).toEqual(bannerValue)
  })

  it('writes nothing without --write', () => {
    expect(run([fill(banner, bannerValue)], frozen, derived, false).text).toBe('frozen\n')
  })

  it('writes nothing when a listed move conflicts with a held value', () => {
    expect(run([fill('entry', { unit: movedTo })], frozen, moved).text).toBe('frozen\n')
  })

  it('writes nothing when a listed base conflicts with a held key', () => {
    expect(run([fill('base', baseValue)], baseUnmatched, opened(plainFlamer)).text).toBe('frozen\n')
  })

  it('writes nothing when a listed value differs from the one the run derives', () => {
    expect(run([fill(banner, plainFlamer)], frozen, derived).text).toBe('frozen\n')
  })

  it('writes nothing and reports the conflict when a held value is derived otherwise', () => {
    const derivedOtherwise = { [dominion]: { ...bannerHeld[dominion], choices: { [banner]: plainFlamer } } }
    const { text, conflicts, written } = run([], bannerHeld, derivedOtherwise)
    expect([text, conflicts.length, written]).toEqual(['frozen\n', 1, false])
  })
})
