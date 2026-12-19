import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { rosterSummary, unitOptionsFor } from '../src/server/rosterTools'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { snapshotCombatSource } from './lib/snapshotCombatSource'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// check_roster and get_unit_options read catalogues and reference units through the app; here the snapshot serves them.
const served = vi.hoisted(() => ({ source: null as ReturnType<typeof snapshotCombatSource> | null }))
vi.mock('../src/server/app', () => ({
  app: () => ({
    catalogueFor: (id: string) => served.source!.catalogues.catalogueFor(id),
    rulesFor: (id: string) => served.source!.catalogues.rulesFor(id),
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

type Options = { structuredContent: { units: { name: string; transport?: string }[] } }

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('what the agent tools say of transport capacity', () => {
  let embarked: (passenger: string) => Promise<string[]>

  beforeAll(() => {
    const { catalogue, rules } = sharedSnapshot(directory)
    served.source = snapshotCombatSource(directory, catalogue, rules)
    const sororitas = [...catalogue.index.catalogues.values()].find((book) => book.name === 'Imperium - Adepta Sororitas')!.id
    const units = pickerUnitsFor(catalogue, rules, sororitas, '')
    const entryOf = (name: string) => units.find((unit) => unit.name === name)!.id
    embarked = async (passenger) => {
      const picks = [{ entryId: entryOf('Immolator') }, { entryId: entryOf(passenger), embarkedIn: 0 }]
      const summary = await rosterSummary({
        name: 'Saved',
        catalogueId: sororitas,
        detachmentIds: [],
        disposition: null,
        limit: 2_000,
        picks,
      })
      return summary!.problems
    }
  }, 300_000)

  it('gives what each transport carries in get_unit_options', { timeout: 120_000 }, async () => {
    const carried = async (faction: string, unit: string) =>
      ((await unitOptionsFor({ faction, units: [{ unit }], battleSize: 2_000 })) as Options).structuredContent.units[0]!.transport
    expect(await carried('Space Marines', 'Rhino')).toMatch(/^Carries 12 ADEPTUS ASTARTES INFANTRY models\./)
    expect(await carried('Adepta Sororitas', 'Immolator')).toMatch(/^Carries 6 ADEPTA SORORITAS INFANTRY models\./)
    expect(await carried('Adepta Sororitas', 'Battle Sisters Squad')).toBeUndefined()
  })

  it('flags a unit that starts embarked in a transport too small for it in check_roster', { timeout: 120_000 }, async () => {
    expect(await embarked('Battle Sisters Squad')).toContain(
      "Battle Sisters Squad (entry 2) can't start embarked as saved: this transport can carry at most 6 models",
    )
    expect((await embarked('Canoness')).filter((problem) => problem.includes('embarked'))).toEqual([])
  })
})
