import fs from 'node:fs'
import { battleDigest } from '../core/battleDigest'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CanonicalCatalogue, CanonicalDatasheet } from '../contracts/catalogue'
import { shelfOf } from './catalogue.fixtures'
import { gladiusTaskForce, spaceMarines, VS_ONLY_RULES_VERSION, vsOnlySnapshot } from './vsOnly.fixtures'
import { catalogueEditionLoaders, ON_DEMAND_VERSIONS } from './catalogueEditions'
import { type CatalogueEdition, editionCatalogueId } from '../core/catalogueEdition'
import type { LoadedRules } from '../shared/rules'
import { ALICE, BOB, builtRoster, log } from '../core/battle.fixtures'
import { reduceBattle } from '../core/battle'
import { battleSummary } from '../shared/battleSummary'
import { completeSteps } from '../shared/steps'
import type { CatalogueRuntime } from './catalogueRuntime'
import { CANONICAL_CATALOGUE_COMPILER_VERSION, CANONICAL_CATALOGUE_FORMAT, editionCanonicalCataloguesPath } from './canonicalCatalogue'

const mocks = vi.hoisted(() => ({
  loadCatalogue: vi.fn(),
  /** The real loader, for a test that reads a snapshot on disk. */
  readCatalogue: undefined as unknown as typeof import('./catalogueIndex').loadCatalogue,
  compile: vi.fn(),
  packaged: vi.fn<(directory: string, key: string) => CanonicalCatalogue | null>(),
  /** The real per-key reader of a snapshot's packaged edition catalogues, which `packaged` delegates to by default. */
  readPackage: undefined as unknown as (directory: string, key: string) => CanonicalCatalogue | null,
  built: [] as string[],
  building: { now: 0, most: 0 },
  /** The rules every rules version loads: none, unless a test names a Detachment's reference home. */
  rules: null as LoadedRules | null,
}))
vi.mock('../shared/cataloguePicker', async (original) => {
  const picker = await original<typeof import('../shared/cataloguePicker')>()
  return {
    ...picker,
    unitSummaries: (...args: Parameters<typeof picker.unitSummaries>) => {
      mocks.built.push(`${args[2]?.factionCards ? 'reference' : 'picker'} ${args[1]}`)
      return picker.unitSummaries(...args)
    },
  }
})
vi.mock('./catalogueIndex', async (original) => {
  const actual = await original<typeof import('./catalogueIndex')>()
  mocks.readCatalogue = actual.loadCatalogue
  return {
    ...actual,
    loadCatalogue: mocks.loadCatalogue,
    *loadCatalogueSteps(...args: unknown[]) {
      mocks.building.most = Math.max(mocks.building.most, ++mocks.building.now)
      try {
        yield
        return mocks.loadCatalogue(...args)
      } finally {
        mocks.building.now--
      }
    },
  }
})
vi.mock('./rules', async (original) => ({
  ...(await original<typeof import('./rules')>()),
  loadRules: () => mocks.rules,
  *loadRulesSteps() {
    yield
    return mocks.rules
  },
}))
vi.mock('./canonicalCatalogue', async (original) => {
  const actual = await original<typeof import('./canonicalCatalogue')>()
  mocks.readPackage = actual.loadEditionCanonicalCatalogue
  return {
    ...actual,
    canonicalCatalogueFromSnapshotSteps: function* (...args: unknown[]) {
      yield
      return mocks.compile(...args)
    },
    loadEditionCanonicalCatalogue: mocks.packaged,
  }
})

let directory: string
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-edition-'))
  vi.clearAllMocks()
  mocks.rules = null
  mocks.packaged.mockReset().mockImplementation(mocks.readPackage)
})
afterEach(() => fs.rmSync(directory, { recursive: true, force: true }))

const books = (prefix = '') => {
  const parent = `${prefix}parent`,
    child = `${prefix}child`
  return shelfOf(
    {
      id: parent,
      name: 'Marines',
      selectionEntries: [{ id: 'leader', name: 'Leader', type: 'unit' }],
      sharedSelectionEntries: [
        {
          id: 'wrapper',
          name: 'Detachments',
          type: 'upgrade',
          selectionEntryGroups: [
            {
              id: 'options',
              selectionEntries: [{ id: 'shared-detachment', name: 'Shared detachment', type: 'upgrade' }],
            },
          ],
        },
      ],
    },
    {
      id: child,
      name: 'Chapter',
      selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }],
      catalogueLinks: [{ targetId: parent, importRootEntries: true }],
    },
  )
}

function versions(catalogueIds: string[], promoted = false, runtime: CatalogueRuntime | null = null, onDemand = ON_DEMAND_VERSIONS) {
  const edition: CatalogueEdition = {
    id: 'codex',
    name: 'Codex',
    status: promoted ? 'released' : 'preview',
    default: promoted,
    catalogueIds,
    releases: [{ at: 1, status: promoted ? 'released' : 'preview' }],
  }
  fs.writeFileSync(
    path.join(directory, 'composition.json'),
    JSON.stringify({
      format: 'praetorium.catalogue-composition.v1',
      overlays: [],
      editions: [{ edition, sources: {}, overlays: [] }],
    }),
  )
  mocks.loadCatalogue.mockReturnValue({ ...books('codex~'), edition })
  const base = books()
  return catalogueEditionLoaders(
    directory,
    () => base,
    () => null,
    runtime,
    onDemand,
  )
}

it('resolves inherited detachment destinations without offering support books as selectable codexes', () => {
  // The rules name the shared Detachment under the parent alone, so that is its reference home.
  mocks.rules = {
    factionKeys: new Map(),
    factionNames: new Map(),
    factionIcons: new Map(),
    detachmentReferences: new Map([
      ['marines', new Map([['shared-detachment', { enhancements: 0, upgrades: 0, stratagems: 0, points: null, dispositions: [] }]])],
    ]),
    detachmentDetails: new Map(),
    dispositions: new Map(),
  } as Partial<LoadedRules> as LoadedRules
  const loaded = versions(['child'])
  const selected = loaded.factions()!.factions.find((faction) => faction.id === 'codex~child')!
  const destination = selected.detachments[0]!.referenceRoute!.catalogueId
  expect({
    destination,
    referenced: loaded.factionFor(destination)?.id,
    selectable: loaded.factions()!.factions.some((faction) => faction.id === 'codex~parent'),
  }).toEqual({ destination: 'codex~parent', referenced: 'codex~parent', selectable: false })
})

it('refuses exact support reads from unregistered codexes', () => {
  expect(versions(['child']).factionFor('missing~parent')).toBeNull()
})

it.each(['codex~child', 'chapter'])('compiles only the advertised factions for rules version %s', (id) => {
  const loaded = versions(['child'], true)
  mocks.compile.mockImplementation((catalogue) => ({
    datasheets: catalogue.factions.map((faction: { id: string; name: string }) => ({
      id: faction.id,
      catalogueId: faction.id,
      faction: faction.name,
    })),
    detachments: [],
    issues: [],
  }))
  expect(loaded.canonicalFor(id)!.datasheets.map((sheet) => sheet.catalogueId)).toEqual(['codex~child'])
})

it('compiles an exact support faction on demand after preparing the advertised rules', () => {
  const loaded = versions(['child'])
  mocks.compile.mockImplementation((catalogue) => ({
    datasheets: catalogue.factions.map((faction: { id: string; name: string }) => ({
      id: faction.id,
      catalogueId: faction.id,
      faction: faction.name,
    })),
    detachments: [],
    issues: [],
  }))
  loaded.canonicalFor('codex~child')
  expect(loaded.canonicalFor('codex~parent')!.datasheets.map((sheet) => sheet.catalogueId)).toEqual(['codex~parent'])
})

const compiledFactions = (catalogue: { factions: { id: string; name: string }[] }) => ({
  datasheets: catalogue.factions.map((faction) => ({ id: faction.id, catalogueId: faction.id, faction: faction.name })),
  detachments: [],
  issues: [],
})

it('serves other requests while compiling an exact support faction', async () => {
  const loaded = versions(['child'])
  const order: string[] = []
  mocks.compile.mockImplementation((catalogue) => {
    order.push('compiled')
    return compiledFactions(catalogue)
  })
  setImmediate(() => order.push('other request'))
  await loaded.canonicalForRequest('codex~parent')
  expect(order).toEqual(['other request', 'compiled'])
})

it('shares one compile between concurrent requests for the same support faction', async () => {
  const loaded = versions(['child'])
  mocks.compile.mockImplementation(compiledFactions)
  const [first, second] = await Promise.all([loaded.canonicalForRequest('codex~parent'), loaded.canonicalForRequest('codex~parent')])
  expect({ shared: first === second, compiles: mocks.compile.mock.calls.length }).toEqual({ shared: true, compiles: 1 })
})

it('compiles a support faction again after its compile failed', async () => {
  const loaded = versions(['child'])
  mocks.compile.mockImplementation(compiledFactions).mockImplementationOnce(() => {
    throw new Error('compile failed')
  })
  await expect(loaded.canonicalForRequest('codex~parent')).rejects.toThrow('compile failed')
  expect((await loaded.canonicalForRequest('codex~parent'))?.datasheets.map((sheet) => sheet.catalogueId)).toEqual(['codex~parent'])
})

it('keeps no support faction compile from a version that unloaded during it', () => {
  vi.useFakeTimers()
  const loaded = versions(['child'], false, null, { capacity: 2, idleMs: 1_000 })
  mocks.compile.mockImplementation((catalogue) => {
    vi.advanceTimersByTime(2_000)
    return compiledFactions(catalogue)
  })
  loaded.canonicalFor('codex~parent')
  vi.useRealTimers()
  expect(loaded.canonicalEntries().map(([key]) => key)).not.toContain('codex:codex~parent')
})

it('loads a named base edition from the root directory', () => {
  versions(['child'], true)
  const file = path.join(directory, 'composition.json')
  const composition = JSON.parse(fs.readFileSync(file, 'utf8'))
  composition.editions[0].base = true
  fs.writeFileSync(file, JSON.stringify(composition))
  mocks.loadCatalogue.mockClear()
  const selected = catalogueEditionLoaders(
    directory,
    () => books(),
    () => null,
  )
  selected.catalogueFor('codex~child')
  expect(mocks.loadCatalogue).toHaveBeenCalledWith(directory, composition.editions[0].edition, { snapshotDirectory: directory })
})

it('serves the books of a snapshot with no BSData tree under their rules version’s IDs', async () => {
  const snapshot = vsOnlySnapshot()
  try {
    mocks.loadCatalogue.mockImplementation(mocks.readCatalogue)
    const loaded = catalogueEditionLoaders(
      snapshot,
      () => mocks.readCatalogue(snapshot),
      () => null,
    )
    const own = editionCatalogueId(VS_ONLY_RULES_VERSION, spaceMarines.catalogueId)
    const { catalogue } = await loaded.forRequest(own)
    expect(catalogue?.detachments.get(own)?.options.map((option) => option.id)).toEqual([gladiusTaskForce.detachmentId])
  } finally {
    fs.rmSync(snapshot, { recursive: true, force: true })
  }
})

it('shares an edition load in progress with a request for it', async () => {
  const loaded = versions(['child'])
  mocks.loadCatalogue.mockClear()
  const pending = loaded.forRequest('codex~child')
  loaded.catalogueFor('codex~child')
  await pending
  expect(mocks.loadCatalogue).toHaveBeenCalledTimes(1)
})

it('unloads a version that is not the default once nobody has read it for the idle period', () => {
  vi.useFakeTimers()
  const loaded = versions(['child'], false, null, { capacity: 2, idleMs: 1_000 })
  mocks.loadCatalogue.mockClear()
  loaded.catalogueFor('codex~child')
  vi.advanceTimersByTime(2_000)
  loaded.catalogueFor('codex~child')
  vi.useRealTimers()
  expect(mocks.loadCatalogue).toHaveBeenCalledTimes(2)
})

it('lists a version that is not the default without keeping it loaded', () => {
  const loaded = versions(['child'])
  mocks.loadCatalogue.mockClear()
  const listed = loaded.factions()?.factions.some((faction) => faction.id === 'codex~child')
  loaded.catalogueFor('codex~child')
  expect({ listed, loads: mocks.loadCatalogue.mock.calls.length }).toEqual({ listed: true, loads: 2 })
})

it('serves other requests while loading an edition a request reads', async () => {
  const loaded = versions(['child'])
  const edition = mocks.loadCatalogue()
  const order: string[] = []
  mocks.loadCatalogue.mockImplementation(() => {
    order.push('loaded')
    return edition
  })
  setImmediate(() => order.push('other request'))
  await loaded.forRequest('codex~child')
  expect(order).toEqual(['other request', 'loaded'])
})

/** Three rules versions that are not the default, `a`, `b` and `c`, each with one book. */
function threeVersions(onDemand = ON_DEMAND_VERSIONS) {
  const editions = ['a', 'b', 'c'].map((id) => {
    const edition: CatalogueEdition = {
      id,
      name: id,
      status: 'preview',
      default: false,
      catalogueIds: ['child'],
      releases: [{ at: 1, status: 'preview' }],
    }
    return { edition, sources: {}, overlays: [] }
  })
  fs.writeFileSync(
    path.join(directory, 'composition.json'),
    JSON.stringify({ format: 'praetorium.catalogue-composition.v1', overlays: [], editions }),
  )
  mocks.loadCatalogue.mockImplementation((_directory: string, edition: CatalogueEdition) => ({ ...books(`${edition.id}~`), edition }))
  const base = books()
  return catalogueEditionLoaders(
    directory,
    () => base,
    () => null,
    null,
    onDemand,
  )
}

it('builds one version at a time and shares a build between its readers', async () => {
  const loaded = threeVersions()
  mocks.loadCatalogue.mockClear()
  mocks.building.most = 0
  const read = await Promise.all(['a~child', 'a~child', 'b~child', 'c~child'].map((id) => loaded.forRequest(id)))
  expect({
    versions: read.map((each) => each.catalogue?.edition?.id),
    shared: read[0]!.catalogue === read[1]!.catalogue,
    loads: mocks.loadCatalogue.mock.calls.length,
    together: mocks.building.most,
  }).toEqual({ versions: ['a', 'a', 'b', 'c'], shared: true, loads: 3, together: 1 })
})

it('reads only the packaged reference of the version asked for, past the cap', () => {
  const loaded = threeVersions({ capacity: 2, idleMs: Infinity })
  const compiled = {
    format: CANONICAL_CATALOGUE_FORMAT,
    compilerVersion: CANONICAL_CATALOGUE_COMPILER_VERSION,
    revisions: {},
    datasheets: [],
    detachments: [],
    ruleDocuments: [],
    issues: [],
  }
  const file = editionCanonicalCataloguesPath(directory)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // An entry no read asks for that no longer parses, which a reader of the whole package would fail on.
  fs.writeFileSync(
    file,
    JSON.stringify({
      catalogues: { 'a:': compiled, 'b:': compiled, 'c:': compiled, 'stale:': { ...compiled, datasheets: 'unparseable' } },
    }),
  )
  for (const id of ['a~child', 'b~child', 'c~child']) loaded.canonicalFor(id)
  expect({
    read: mocks.packaged.mock.calls.map(([, key]) => key),
    held: loaded.canonicalEntries().map(([key]) => key),
    compiled: mocks.compile.mock.calls.length,
  }).toEqual({ read: ['a:', 'b:', 'c:'], held: ['b:', 'c:'], compiled: 0 })
})

/** What the serving construction built, in order, with the `codex` edition promoted to the default or not. */
function builtServing(promoted: boolean) {
  const runtime = { read: (key: string) => (key === 'shells' ? { base: {}, editions: {} } : new Map()) }
  const loaded = versions(['child'], promoted, runtime as unknown as CatalogueRuntime)
  const edition = mocks.loadCatalogue()
  mocks.loadCatalogue.mockReset().mockImplementation(() => {
    mocks.built.push('edition codex')
    return edition
  })
  mocks.built.length = 0
  completeSteps(loaded.construction())
  return mocks.built
}

it('loads an edition, then every reference list, before building pickers', () => {
  expect(builtServing(true).slice(0, 4)).toEqual(['edition codex', 'reference child', 'reference parent', 'reference codex~child'])
})

it('leaves an edition that is not the default out of the serving build', () => {
  expect(builtServing(false).filter((built) => built.includes('codex'))).toEqual([])
})

it('keeps saved catalogue IDs on their rules when another version becomes the default', () => {
  const loaded = versions(['parent'], true)
  expect({ saved: loaded.factionFor('parent')?.id, current: loaded.factionFor('marines')?.id }).toEqual({
    saved: 'parent',
    current: 'codex~parent',
  })
})

it('preserves base relationship destinations across all factions after codex promotion', () => {
  const loaded = versions(['parent'], true)
  const relationship = { kind: 'leader' as const, name: 'Leader', entryId: 'leader', route: { catalogueId: 'marines', slug: 'leader' } }
  const sheets = ['parent', 'child'].map(
    (catalogueId) =>
      ({
        catalogueId,
        faction: catalogueId === 'parent' ? 'Marines' : 'Chapter',
        referenceRoute: { catalogueId: catalogueId === 'parent' ? 'marines' : 'chapter', slug: 'unit' },
        attachments: [relationship],
        leaders: [relationship],
        supporters: [relationship],
      }) as CanonicalDatasheet,
  )
  const primary = { datasheets: sheets, detachments: [], issues: [], revisions: {}, ruleDocuments: [] } as unknown as CanonicalCatalogue
  mocks.compile.mockReturnValue({ ...primary, datasheets: [] })
  const result = loaded.canonicalCatalogue(primary)!
  expect(
    result.datasheets.map((sheet) => ({
      route: sheet.referenceRoute,
      destinations: [sheet.attachments, sheet.leaders, sheet.supporters].flat().map((entry) => entry.route?.catalogueId),
    })),
  ).toEqual([
    { route: { catalogueId: 'parent', slug: 'unit' }, destinations: ['parent', 'parent', 'parent'] },
    { route: { catalogueId: 'chapter', slug: 'unit' }, destinations: ['parent', 'parent', 'parent'] },
  ])
})

function namedBase(rules: LoadedRules | null = null) {
  versions(['parent'], true)
  const file = path.join(directory, 'composition.json')
  const composition = JSON.parse(fs.readFileSync(file, 'utf8'))
  composition.editions[0].base = true
  fs.writeFileSync(file, JSON.stringify(composition))
  return catalogueEditionLoaders(
    directory,
    () => books(),
    () => rules,
  )
}

it('offers a named base once and opens it by default without losing exact saved IDs', () => {
  const loaded = namedBase()
  expect({
    offered: loaded.factions()!.factions.map(({ id }) => id),
    default: loaded.resolve('marines'),
    saved: loaded.factionFor('parent')?.id,
    savedLabel: loaded.factionFor('parent')?.edition?.name,
  }).toEqual({ offered: ['child', 'codex~parent'], default: 'codex~parent', saved: 'parent', savedLabel: 'Codex' })
})

it('includes unqualified frozen army IDs in the battle index without duplicating selectable rules', () => {
  const loaded = namedBase()
  expect({
    battles: loaded.battleFactions().map(({ id }) => id),
    selectable: loaded.factions()!.factions.map(({ id }) => id),
  }).toEqual({ battles: ['child', 'codex~parent', 'parent'], selectable: ['child', 'codex~parent'] })
})

it.each([undefined, { id: 'old', name: 'Previous rules', status: 'retired' as const }])(
  'restores a frozen army faction icon while preserving its recorded rules: %j',
  (edition) => {
    const loaded = namedBase({
      factionIcons: new Map([['marines', '/marines.svg']]),
      detachmentReferences: new Map(),
      detachmentDetails: new Map(),
    } as Partial<LoadedRules> as LoadedRules)
    const command = builtRoster('Marines', ['Leader'])
    if (command.kind !== 'attach-roster' || !command.roster.built) throw new Error('Missing built roster fixture')
    command.roster.built.catalogueId = 'parent'
    command.roster.built.edition = edition
    const history = {
      battle: { token: 'old-battle', createdAt: 0 },
      players: [
        { id: ALICE, name: 'Alice', automated: false },
        { id: BOB, name: 'Bob', automated: false },
      ],
      log: log([ALICE, command]),
    }
    const summary = battleSummary(
      history,
      battleDigest(reduceBattle([ALICE, BOB], history.log), history.log),
      null,
      null,
      new Map(loaded.battleFactions().map((faction) => [faction.id, faction])),
    )
    expect(summary.factions).toEqual([
      { slug: 'marines', displayName: 'Marines', icon: '/api/faction-icons/marines', edition: edition ?? null },
      null,
    ])
  },
)

it('does not duplicate named base datasheets in the combined reference', () => {
  const loaded = namedBase()
  const primary = {
    datasheets: [{ catalogueId: 'parent', faction: 'Marines', attachments: [], leaders: [], supporters: [] }],
    detachments: [],
    issues: [],
  } as unknown as CanonicalCatalogue
  mocks.compile.mockReturnValue({ ...primary, datasheets: [{ ...primary.datasheets[0], catalogueId: 'codex~parent' }] })
  expect(loaded.canonicalCatalogue(primary)!.datasheets.map(({ catalogueId }) => catalogueId)).toEqual(['codex~parent'])
})

it('retains exact root canonical reads after removing its selectable duplicate', () => {
  const loaded = namedBase()
  mocks.compile.mockImplementation((catalogue) => ({
    datasheets: catalogue.factions.map((faction: { id: string }) => ({ catalogueId: faction.id })),
    detachments: [],
    issues: [],
  }))
  expect(loaded.canonicalFor('parent')?.datasheets.map(({ catalogueId }) => catalogueId)).toEqual(['parent'])
})

it('reads an edition the snapshot compiled instead of compiling it at startup', () => {
  const loaded = versions(['child'])
  const packaged = { datasheets: [], detachments: [], issues: [] } as unknown as CanonicalCatalogue
  mocks.packaged.mockImplementation((_directory, key) => (key === 'codex:' ? packaged : null))
  expect({ read: loaded.canonicalFor('codex~child'), compiled: mocks.compile.mock.calls.length }).toEqual({ read: packaged, compiled: 0 })
})

it('names every edition catalogue it holds as the snapshot packages them', () => {
  const loaded = versions(['child'])
  mocks.compile.mockReturnValue({ datasheets: [], detachments: [], issues: [] })
  loaded.canonicalFor('codex~child')
  expect(loaded.canonicalEntries().map(([key]) => key)).toEqual(['codex:'])
})
