import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { simulateCombat } from '../src/server/combatTools'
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
const answer = async (attacker: Side) =>
  (await simulateCombat({ attacker, defender: { faction: 'Space Marines', unit: 'Intercessor Squad' } })).structuredContent as Answer

// Sanguinary Guard in a Blood Angels list, which takes Assault Brethren's Furious Assault upgrade, as the live run fielded them.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('the Detachments and upgrades a simulated side fields', () => {
  let angels: string
  let guard: RosterPick
  let detachmentIdOf: (name: string) => string
  const named = (side: Partial<Side>) => answer({ faction: 'Blood Angels', unit: 'Sanguinary Guard', ...side })
  const rules = async (detachments: string[]) => (await named({ detachments })).attacker!.rules.map((rule) => rule.name)
  /** The Guard holding Furious Assault, fielded from a public roster that buys these Detachments. */
  const saved = async (detachments: string[]) => {
    const id = `saved-guard-${detachments.join('-')}`
    served.rosters.set(id, {
      name: 'Saved',
      catalogueId: angels,
      detachmentIds: detachments.map(detachmentIdOf),
      disposition: null,
      limit: 2000,
      picks: [{ ...guard, vs: { ...guard.vs!, enhancement: FURIOUS_ASSAULT } }],
      prep: null,
    })
    return answer({ roster: id, entry: 1 })
  }

  beforeAll(() => {
    const { catalogue, rules: loadedRules } = sharedSnapshot(directory)
    served.source = snapshotCombatSource(directory, catalogue, loadedRules)
    angels = [...catalogue.index.catalogues.values()].find((book) => book.name === 'Imperium - Adeptus Astartes - Blood Angels')!.id
    detachmentIdOf = (name) => catalogue.detachments.get(angels)!.options.find((option) => option.name === name)!.id
    const entryId = pickerUnitsFor(catalogue, loadedRules, angels, '').find((unit) => unit.name === 'Sanguinary Guard')!.id
    guard = { entryId, vs: vsFirstPickOf(catalogue, { catalogueId: angels, detachmentIds: [] }, entryId)! }
  }, 300_000)

  it('fields the rules of every Detachment the side names', { timeout: 60_000 }, async () => {
    expect(await rules(['Assault Brethren'])).not.toContain('Judgement of the Golden Host')
    expect(await rules(['Encarmine Speartip'])).not.toContain('Gene-wrought Might')
    expect(await rules(['Assault Brethren', 'Encarmine Speartip'])).toEqual(
      expect.arrayContaining(['Gene-wrought Might', 'Judgement of the Golden Host']),
    )
  })

  it('refuses two Detachments a list can take only one of, naming both', { timeout: 60_000 }, async () => {
    expect((await named({ detachments: ['Assault Brethren', 'Tactical Brethren'] })).refused).toEqual([
      "A list can't take both Assault Brethren and Tactical Brethren: it takes one Doctrines Detachment.",
    ])
  })

  it('refuses Detachments that cost more Detachment points than the side may spend', { timeout: 60_000 }, async () => {
    // Gladius Task Force costs 3 DP and Assault Brethren 1: no battle size allows 4, nor a Strike Force roster's own 3.
    const refusal = ['This combination costs 4 DP. Multiple detachments can cost up to 3 DP total.']
    expect((await named({ detachments: ['Gladius Task Force', 'Assault Brethren'] })).refused).toEqual(refusal)
    expect((await saved(['Gladius Task Force', 'Assault Brethren'])).refused).toEqual(refusal)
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
})
