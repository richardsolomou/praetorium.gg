import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ruleSummaryFinder } from './referenceSummaries'
import type { CanonicalCatalogue } from '../contracts/catalogue'
import { combatUnitsFor } from '../shared/combatUnits'
import type { ReferenceCorpus } from './referenceCorpus'
import type { LoadedRules } from '../shared/rules'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { intercessorSquad, joinedRecords, spaceMarines, squadProfileRecords, vsOnlyLoaded, vsOnlyProfiled } from './vsOnly.fixtures'

// The Intercessor Squad on a rules version VS Data alone reads, in an army whose rule Vigil VS Data holds no record of yet.
const vigil = `${spaceMarines.faction}.vigil`
const released = vsOnlyLoaded(
  joinedRecords(squadProfileRecords, {
    definitions: { faction: { [spaceMarines.faction]: { name: 'Adeptus Astartes', data: { formatVersion: 2, armyRules: [vigil] } } } },
  }),
)
const loaded = vsOnlyProfiled({
  ...released,
  vsRoster: { ...released.vsRoster!, abilities: { records: { byId: {}, bySheet: {} }, names: { [vigil]: 'Vigil' } } },
})
// A rules version with nothing filed: the army's rules are VS Data's records alone.
const rules: LoadedRules = {
  factionKeys: new Map(),
  factionParents: new Map(),
  byDetachment: new Map(),
  detachmentReferences: new Map(),
  detachmentDetails: new Map(),
  factionNames: new Map(),
  factionIcons: new Map(),
  core: [],
  ruleDocuments: [],
  coreDetails: [],
  secondaries: [],
  primaries: [],
  missions: new Map(),
  missionTwists: new Map(),
  fixedSecondaryCaps: new Map(),
  dispositions: new Map(),
  dispositionDetails: [],
  deployments: [],
  terrainLayouts: [],
  terrainTemplates: [],
  dataslate: null,
}
const document = {
  id: 'datasheet:space-marines:intercessor-squad',
  kind: 'datasheet' as const,
  title: 'Intercessor Squad',
  faction: 'Space Marines',
  url: '/factions/space-marines/datasheets/intercessor-squad',
  sections: [],
  revisions: { datacards: 'revision' },
  attribution: ['Community data'],
}
const corpus: ReferenceCorpus = {
  catalogue: {
    format: 'praetorium.canonical-catalogue.v1',
    compilerVersion: 1,
    revisions: { datacards: 'revision' },
    datasheets: [
      {
        id: intercessorSquad.entryId,
        slug: 'intercessor-squad',
        name: 'Intercessor Squad',
        catalogueId: spaceMarines.catalogueId,
        faction: 'Space Marines',
        referenceRoute: { catalogueId: 'space-marines', slug: 'intercessor-squad' },
      },
    ],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  } as unknown as CanonicalCatalogue,
  documents: [document],
  byId: new Map([[document.id, document]]),
  revision: 'snapshot',
  summaries: ruleSummaryFinder(null),
}

const { reference } = vi.hoisted(() => ({ reference: { corpus: null as ReferenceCorpus | null } }))
vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => reference.corpus,
  currentFactionIds: async () => new Set([spaceMarines.catalogueId]),
}))
const list = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
const SAVED_ROSTER = 'saved-roster'
const savedRoster = {
  ...list,
  name: 'Saved',
  disposition: null,
  limit: 2000,
  picks: [{ entryId: intercessorSquad.entryId, vs: vsFirstPickOf(loaded, list, intercessorSquad.entryId)! }],
  prep: null,
}
const PRIVATE_ROSTER = 'private-roster'
const OWNER = 'owner'
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async () => loaded,
    rulesFor: async () => rules,
    combatUnitsFor: async () => combatUnitsFor(loaded, null),
    service: {
      rosterService: { rosterAccess: async (id: string) => (id === SAVED_ROSTER ? { roster: savedRoster } : null) },
      sealedEventService: {
        ownRoster: async (userId: string, id: string) => (userId === OWNER && id === PRIVATE_ROSTER ? savedRoster : null),
      },
    },
  }),
}))

// Served VS Data's units are read from the release on disk, which this rules version is not.
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

import { simulateCombat } from './combatTools'

beforeEach(() => {
  reference.corpus = corpus
})

const squad = { faction: 'Space Marines', unit: 'Intercessor Squad' }

it('refuses while reference data is unavailable', async () => {
  reference.corpus = null
  expect(await simulateCombat({ attacker: squad, defender: squad })).toMatchObject({ isError: true })
})

describe('the rules of a unit', () => {
  it('reports an army rule VS Data has no record of as not calculated, marked as unrecorded', async () => {
    const result = await simulateCombat({ attacker: squad, defender: squad })
    const { attacker } = result.structuredContent as { attacker: { notCalculated: { name: string; unrecorded?: true }[] } }
    expect(attacker.notCalculated.find((rule) => rule.name === 'Vigil')).toMatchObject({ unrecorded: true })
  })
})

it('keeps the odds and what they leave out in a brief answer, without the choices, wargear or link', async () => {
  const pair = { attacker: squad, defender: squad }
  const full = (await simulateCombat(pair)).structuredContent as Record<string, Record<string, unknown>>
  const brief = (await simulateCombat({ ...pair, brief: true })).structuredContent as Record<string, Record<string, unknown>>

  for (const phase of ['shooting', 'melee', 'shootingThenMelee']) {
    const { status, expectedModelsDestroyed, expectedWoundsLost, destroyedChance } = full[phase]!
    expect(status).toBe('estimated')
    expect(brief[phase]).toEqual({ status, expectedModelsDestroyed, expectedWoundsLost, destroyedChance })
  }
  expect(brief.attacker).toEqual({
    units: [{ name: 'Intercessor Squad', models: 5, loadout: 'default' }],
    notCalculated: expect.arrayContaining(['Vigil']),
  })
  expect(brief).not.toHaveProperty('simulatorUrl')
})

describe('a unit of a saved roster', () => {
  it('refuses naming the unit beside the roster', async () => {
    const result = await simulateCombat({ attacker: { roster: SAVED_ROSTER, entry: 1, unit: 'Intercessor Squad' }, defender: squad })
    expect(result).toMatchObject({ isError: true })
  })

  it('reads a private roster for its owner alone, answering anyone else as for a missing roster', async () => {
    const side = { roster: PRIVATE_ROSTER, entry: 1 }
    const owned = await simulateCombat({ attacker: side, defender: squad }, async () => OWNER)
    expect(owned.structuredContent).toMatchObject({ attacker: { units: [{ name: 'Intercessor Squad', entry: 1 }] } })
    const [stranger, unsigned, missing] = await Promise.all([
      simulateCombat({ attacker: side, defender: squad }, async () => 'stranger'),
      simulateCombat({ attacker: side, defender: squad }),
      simulateCombat({ attacker: { roster: 'no-such-roster', entry: 1 }, defender: squad }, async () => OWNER),
    ])
    expect(stranger).toMatchObject({ isError: true, _meta: { 'gg.praetorium/errorType': 'not_found' } })
    expect([stranger, unsigned]).toEqual([missing, missing])
  })
})
