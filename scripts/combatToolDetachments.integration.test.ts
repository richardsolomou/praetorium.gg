import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { compareEnhancements, optimizeCombatLoadout, simulateCombat } from '../src/server/combatTools'
import type { RosterPick } from '../src/core/roster'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { snapshotCombatSource } from './lib/snapshotCombatSource'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The combat tools read catalogues, saved rosters and reference units through the app; here the snapshot serves them.
const served = vi.hoisted(() => ({
  source: null as ReturnType<typeof snapshotCombatSource> | null,
  rosters: new Map<string, object>(),
}))
vi.mock('../src/server/app', () => ({
  app: () => ({
    catalogueFor: (id: string) => served.source!.catalogues.catalogueFor(id),
    rulesFor: (id: string) => served.source!.catalogues.rulesFor(id),
    combatUnitsFor: () => served.source!.catalogues.combatUnitsFor(),
    service: {
      rosterService: {
        rosterAccess: async (id: string) => (served.rosters.has(id) ? { roster: served.rosters.get(id), editable: false } : null),
      },
    },
  }),
}))
vi.mock('../src/server/referenceApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/referenceApi')>()),
  activeReferenceCorpus: async () => served.source!.corpus,
  currentFactionIds: () => served.source!.catalogues.currentFactionIds(),
}))
vi.mock('../src/server/servedVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/server/servedVsData')>()),
  servedVsDataUnits: (id: string) => served.source!.catalogues.vsDataUnits(id),
}))

const FURIOUS_ASSAULT = 'space-marines.assault-brethren.furious-assault-upgrade'
type Answer = { refused?: string[]; attacker?: { rules: { name: string }[]; units: { name: string; upgrade?: string }[] } }
type Side = Parameters<typeof simulateCombat>[0]['attacker']
const defender = { faction: 'Space Marines', unit: 'Intercessor Squad' }
const answer = async (attacker: Side) => (await simulateCombat({ attacker, defender })).structuredContent as Answer
type Compared = { without: object; enhancements: { bearer: string; enhancement: string; choice: string; option: string; upgrade?: true }[] }
type Optimized = {
  best: { units: { name: string; role: string; entry: number; choices?: Record<string, string> }[]; outcome: object }
}

// Sanguinary Guard in a Blood Angels list, which takes Assault Brethren's Furious Assault upgrade, as the live run fielded them.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the Detachments and upgrades a simulated side fields', () => {
  let angels: string
  let guard: RosterPick
  let detachmentIdOf: (name: string) => string
  let entryOf: (name: string) => string
  let vsPickOf: (name: string) => RosterPick
  const named = (side: Partial<Side>) => answer({ faction: 'Blood Angels', unit: 'Sanguinary Guard', ...side })
  const rules = async (detachments: string[]) => (await named({ detachments })).attacker!.rules.map((rule) => rule.name)
  /** A public roster of these picks that buys these Detachments, by its id: a Strike Force one unless `format` says otherwise. */
  const stored = (id: string, detachments: string[], picks: RosterPick[], format: { limit?: number; waivedRules?: string[] } = {}) => {
    served.rosters.set(id, {
      name: 'Saved',
      catalogueId: angels,
      detachmentIds: detachments.map(detachmentIdOf),
      disposition: null,
      limit: 2000,
      picks,
      prep: null,
      ...format,
    })
    return id
  }
  /** The Guard holding Furious Assault, fielded from a public roster that buys these Detachments in this `format`. */
  const saved = async (detachments: string[], format: Parameters<typeof stored>[3] = {}) =>
    answer({
      roster: stored(
        // A new id each, as a roster id holds at most 64 characters, too few to name every Detachment and format.
        `saved-guard-${served.rosters.size}`,
        detachments,
        [{ ...guard, vs: { ...guard.vs!, enhancement: FURIOUS_ASSAULT } }],
        format,
      ),
      entry: 1,
    })
  /** Assault Intercessors led by a Captain, saved by catalogue choices or VS Data IDs, the squad holding `upgrade` if given. */
  const led = (format: 'catalogue' | 'vs', upgrade?: { choice: string; option: string }): RosterPick[] => {
    const [squad, captain] = ['Assault Intercessor Squad', 'Captain'].map((name) =>
      format === 'vs' ? vsPickOf(name) : { entryId: entryOf(name) },
    ) as [RosterPick, RosterPick]
    const held = !upgrade
      ? squad
      : squad.vs
        ? { ...squad, vs: { ...squad.vs, enhancement: upgrade.option } }
        : { ...squad, choices: { [upgrade.choice]: upgrade.option } }
    return [held, { ...captain, attachedTo: 0 }]
  }
  const compared = async (picks: RosterPick[]) =>
    (await compareEnhancements({ attacker: { roster: stored('led', ['Assault Brethren'], picks), entry: 1 }, defender, mode: 'melee' }))
      .structuredContent as Compared

  beforeAll(() => {
    const { catalogue, rules: loadedRules } = sharedSnapshot(directory)
    served.source = snapshotCombatSource(directory, catalogue, loadedRules)
    angels = [...catalogue.index.catalogues.values()].find((book) => book.name === 'Imperium - Adeptus Astartes - Blood Angels')!.id
    detachmentIdOf = (name) => catalogue.detachments.get(angels)!.options.find((option) => option.name === name)!.id
    const units = pickerUnitsFor(catalogue, loadedRules, angels, '')
    entryOf = (name) => units.find((unit) => unit.name === name)!.id
    vsPickOf = (name) => ({
      entryId: entryOf(name),
      vs: vsFirstPickOf(catalogue, { catalogueId: angels, detachmentIds: [] }, entryOf(name))!,
    })
    guard = vsPickOf('Sanguinary Guard')
  }, 300_000)

  it('fields the rules of every Detachment the side names', { timeout: 60_000 }, async () => {
    expect(await rules(['Assault Brethren'])).not.toContain('Judgement of the Golden Host')
    expect(await rules(['Encarmine Speartip'])).not.toContain('Gene-wrought Might')
    expect(await rules(['Assault Brethren', 'Encarmine Speartip'])).toEqual(
      expect.arrayContaining(['Gene-wrought Might', 'Judgement of the Golden Host']),
    )
  })

  it('refuses two Detachments a list can take only one of, naming both, whether named or saved', { timeout: 60_000 }, async () => {
    const refusal = ["A list can't take both Assault Brethren and Tactical Brethren: it takes one Doctrines Detachment."]
    expect((await named({ detachments: ['Assault Brethren', 'Tactical Brethren'] })).refused).toEqual(refusal)
    expect((await saved(['Assault Brethren', 'Tactical Brethren'])).refused).toEqual(refusal)
  })

  it('refuses Detachments that cost more Detachment points than the side may spend', { timeout: 60_000 }, async () => {
    // Gladius Task Force costs 3 DP and Assault Brethren 1: no battle size allows 4, nor a Strike Force roster's own 3.
    const refusal = ['This combination costs 4 DP. Multiple detachments can cost up to 3 DP total.']
    expect((await named({ detachments: ['Gladius Task Force', 'Assault Brethren'] })).refused).toEqual(refusal)
    expect((await saved(['Gladius Task Force', 'Assault Brethren'])).refused).toEqual(refusal)
  })

  // Three Detachments of 1 DP each: within a Strike Force's 3 DP, over an Incursion's 2.
  const threeDetachments = ['Encarmine Speartip', 'Assault Brethren', 'Ironstorm Spearhead']

  it('holds a saved roster to the Detachment points of its own battle size', { timeout: 60_000 }, async () => {
    expect((await saved(threeDetachments, { limit: 1000 })).refused).toEqual([
      'This combination costs 3 DP. Multiple detachments can cost up to 2 DP total.',
    ])
  })

  it('simulates a saved roster over its Detachment points where its rules waive them', { timeout: 60_000 }, async () => {
    const result = await saved(['Gladius Task Force', 'Assault Brethren'], { waivedRules: ['detachment-points'] })
    expect(result).toMatchObject({ attacker: { units: [{ name: 'Sanguinary Guard', upgrade: 'Furious Assault' }] } })
    expect(result.refused).toBeUndefined()
  })

  it('names the upgrade a unit holds, and refuses one its Detachments do not offer', { timeout: 60_000 }, async () => {
    const vs = { ...guard.vs!, enhancement: FURIOUS_ASSAULT }
    expect((await named({ detachments: ['Encarmine Speartip', 'Assault Brethren'], vs })).attacker?.units[0]).toMatchObject({
      name: 'Sanguinary Guard',
      upgrade: 'Furious Assault',
    })
    expect((await named({ detachment: 'Encarmine Speartip', vs })).refused).toEqual([
      expect.stringMatching(/^Sanguinary Guard cannot take \S+ in this side's Detachments, so it would be left out\./),
    ])
  })

  it('names the upgrade a saved unit holds, and refuses one its roster no longer buys', { timeout: 60_000 }, async () => {
    expect((await saved(['Encarmine Speartip', 'Assault Brethren'])).attacker?.units[0]).toMatchObject({ upgrade: 'Furious Assault' })
    expect((await saved(['Encarmine Speartip'])).refused).toEqual([
      expect.stringMatching(/^Sanguinary Guard cannot take \S+ in this side's Detachments.* check_roster flags it in the saved roster\.$/),
    ])
  })

  // An upgrade is the unit's one Enhancement, so the squad's must come off before its Captain takes another.
  for (const format of ['catalogue', 'vs'] as const)
    it(
      `compares a bodyguard's upgrade with its leader's enhancements, never fielding both (${format} picks)`,
      { timeout: 120_000 },
      async () => {
        const plain = await compared(led(format))
        const furious = plain.enhancements.find(
          (row) => row.bearer === 'Assault Intercessor Squad' && row.enhancement === 'Furious Assault',
        )
        expect(furious).toMatchObject({ upgrade: true, detachment: 'Assault Brethren' })
        // Marked by its own record, also where a catalogue choice offers it beside the Captain's Enhancements.
        const offeredFurious = plain.enhancements.filter((row) => row.enhancement.startsWith('Furious Assault'))
        expect(offeredFurious.map((row) => ({ bearer: row.bearer, upgrade: row.upgrade }))).toEqual(
          offeredFurious.map((row) => ({ bearer: row.bearer, upgrade: true })),
        )
        expect(await compared(led(format, furious))).toEqual(plain)
      },
    )

  it(
    'searches a saved unit at a later entry with its leader, as simulate_combat then fields what it found',
    { timeout: 120_000 },
    async () => {
      const [squad, captain] = led('catalogue') as [RosterPick, RosterPick]
      const picks = [{ entryId: entryOf('Intercessor Squad') }, squad, { ...captain, attachedTo: 1 }]
      const found = (await optimizeCombatLoadout({ attacker: { roster: stored('later', [], picks), entry: 2 }, defender, mode: 'melee' }))
        .structuredContent as Optimized
      expect(found.best.units).toMatchObject([
        { name: 'Assault Intercessor Squad', role: 'unit', entry: 2 },
        { name: 'Captain', role: 'attached', entry: 3 },
      ])
      const fielded = picks.map((pick, index) => {
        const unit = found.best.units.find((candidate) => candidate.entry === index + 1)
        return unit?.choices ? { ...pick, choices: unit.choices } : pick
      })
      const result = await simulateCombat({ attacker: { roster: stored('later-found', [], fielded), entry: 2 }, defender })
      expect((result.structuredContent as { melee: object }).melee).toMatchObject(found.best.outcome)
    },
  )
})
