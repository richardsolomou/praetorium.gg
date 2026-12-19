import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { system, bookOf, points, card, withCards } from '../../server/catalogue.fixtures'
import { packRuntimeData } from '../../contracts/runtimeData'
import { catalogueEditionSchema } from '../../core/catalogueEdition'
import type { OfflineConstructionBase, OfflineConstructionSource } from '../../contracts/offlineReference'
import { calculateRosterAssessment, calculateRosterPrice } from '../../shared/pricing'
import { battleRules, constructionRead, loadLocalRules, localConstruction } from './construction'
import { buildConstruction } from './constructionSource'
import { RetiredRulesVersion } from './offlineRefusal'
import { NO_IMPORT_NAMES } from '../../shared/importNames'
import { datacardOf } from '../../shared/datasheetJoin'
import { datasheetIn } from '../../shared/catalogue'
import { attachmentErrors } from '../../core/attach'
import { vsRosterData } from '../../shared/vsDataLegality'
import { offlineRoster } from './offlineRoster.fixtures'
import { vsCurrentOf } from '../../shared/vsCurrent'
import { textFactsOfVsData } from '../../shared/vsDataEffects'
import type { LoadedCatalogue } from '../../shared/catalogueIndex'
import type { RosterPick } from '../../core/roster'
import { shareRuntimeData } from '../../contracts/sharedRuntimeData'
import type { RuntimeData } from '../../contracts/runtimeData'
import type { TerrainLayout } from '../../contracts/terrain'
import { PREVIOUS_TERRAIN_GEOMETRY_VERSION, TERRAIN_GEOMETRY_VERSION } from '../../contracts/terrainReference'
import type { BattleState } from '../../core/battle'

const mocks = vi.hoisted(() => ({ reference: vi.fn(), device: vi.fn(), parts: new Map<string, unknown>(), read: vi.fn() }))
vi.mock('./runtime', async (original) => ({
  ...(await original<typeof import('./runtime')>()),
  referenceData: mocks.reference,
  partsReachable: () => false,
  subscribeReference: () => () => {},
}))
vi.mock('./referenceStore', () => ({ readPart: mocks.read }))
vi.mock('./constructionWorker', () => ({ deviceConstructionRead: mocks.device }))
beforeEach(() => {
  mocks.read.mockImplementation(async (asset: string) => {
    if (!mocks.parts.has(asset)) throw new Error('This part of the download is unavailable')
    return structuredClone(mocks.parts.get(asset))
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  mocks.device.mockReset()
  mocks.read.mockReset()
})

let downloads = 0
/** Saves construction data as a download publishes it: the current rules' catalogue and rules apart, other versions on their own. */
function saveDownload(base: OfflineConstructionSource, editions: (OfflineConstructionSource | OfflineConstructionBase)[] = []) {
  const { rules, ...catalogue } = base
  const revision = `download-${++downloads}`
  mocks.parts.clear()
  mocks.parts.set(`/${revision}/catalogue`, { ...catalogue, editions: editions.filter((edition) => 'base' in edition) })
  mocks.parts.set(`/${revision}/rules`, { revision: base.revision, rules })
  const named: Record<string, string> = {}
  for (const edition of editions)
    if (!('base' in edition)) mocks.parts.set((named[edition.edition!.id] = `/${revision}/${edition.edition!.id}`), edition)
  mocks.reference.mockReturnValue({
    version: 2,
    savedAt: 1,
    appRevision: 'app',
    download: {
      revision,
      construction: { catalogue: `/${revision}/catalogue`, rules: `/${revision}/rules`, editions: named },
      reference: { core: `/${revision}/core`, search: `/${revision}/search`, parts: {} },
    },
    editions: Object.keys(named),
  })
}

function source(cost: number, versioned = false): OfflineConstructionSource {
  const loaded = bookOf({ selectionEntries: [{ id: 'unit', name: 'Unit', type: 'model', costs: points(cost) }] })
  const rules = {
    factionKeys: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
    terrainLayouts: [],
    terrainTemplates: [],
  }
  return {
    version: 1,
    revision: versioned ? 'codex-revision' : 'base-revision',
    files: [
      system,
      {
        catalogue: {
          id: 'cat',
          name: 'Test catalogue',
          selectionEntries: [{ id: 'unit', name: 'Unit', type: 'model', costs: points(cost) }],
        },
      },
    ],
    datacards: packRuntimeData(loaded.datacards),
    mfm: packRuntimeData(null),
    vsRoster: packRuntimeData(offlineRoster()),
    rules: packRuntimeData(rules),
    ...(versioned
      ? {
          edition: catalogueEditionSchema.parse({
            id: 'codex',
            name: 'Codex',
            status: 'preview',
            catalogueIds: ['cat'],
            releases: [{ at: 1, status: 'preview' }],
          }),
        }
      : {}),
  }
}

it('keeps archived profile authority after a versioned offline reconstruction', () => {
  const saved = source(80, true)
  const loaded = bookOf({ selectionEntries: [{ id: 'unit', name: 'Unit', type: 'model' }] })
  loaded.datacards.factions.set(
    'test-catalogue',
    withCards(
      'Test catalogue',
      new Map([['Unit', card({ points: [{ models: '1', cost: '90', keyword: null, faction: null, detachment: null }] })]]),
    ),
  )
  saved.datacards = packRuntimeData(loaded.datacards)
  saved.datacardExcludedCatalogueIds = ['cat']
  const archived = buildConstruction(saved)
  const ordinary = buildConstruction({ ...saved, datacardExcludedCatalogueIds: undefined })
  expect({
    archived: datacardOf(archived.catalogue, 'codex~cat', 'unit'),
    ordinary: datacardOf(ordinary.catalogue, 'codex~cat', 'unit') !== null,
  }).toEqual({ archived: null, ordinary: true })
})

const assessedPoints = (selected: NonNullable<Awaited<ReturnType<typeof localConstruction>>>) =>
  calculateRosterAssessment(
    { catalogueId: 'codex~cat', detachmentIds: [], disposition: null, units: [{ entryId: 'unit' }], limit: 1000 },
    selected.catalogue,
    selected.rules,
  )?.points

it('uses the selected codex prices and legality without changing the base catalogue', async () => {
  saveDownload(source(80), [source(1001, true)])
  const selected = (await localConstruction('codex~cat'))!
  expect({
    points: assessedPoints(selected),
    edition: selected.catalogue.edition?.id,
    base: (await localConstruction('cat'))?.revision,
  }).toEqual({
    points: 1001,
    edition: 'codex',
    base: 'base-revision',
  })
})

it('reuses a selected source and replaces it after a reference refresh', async () => {
  saveDownload(source(80), [source(80, true)])
  const first = await localConstruction('codex~cat')
  expect(await localConstruction('codex~cat')).toBe(first)
  saveDownload(source(80), [source(90, true)])
  expect(await localConstruction('codex~cat')).not.toBe(first)
})

it('reconstructs a named base edition offline with stable caching and current prices', async () => {
  const edition = source(80, true).edition!
  saveDownload(source(80), [{ base: true, version: 1, revision: 'current', edition }])
  const selected = (await localConstruction('codex~cat'))!
  expect({
    points: assessedPoints(selected),
    revision: selected.revision,
    edition: selected.catalogue.edition?.id,
    cached: (await localConstruction('codex~cat')) === selected,
  }).toEqual({ points: 80, revision: 'current', edition: 'codex', cached: true })
})

it('reconstructs shared archived construction only when selected and keeps its own prices', async () => {
  const base = source(80)
  const archived = source(1001, true)
  const shared = {
    ...archived,
    files: archived.files.map((file, index) =>
      shareRuntimeData(file as unknown as RuntimeData, base.files[index] as unknown as RuntimeData, [String(index)]),
    ),
    datacards: shareRuntimeData(archived.datacards!, base.datacards!),
    mfm: shareRuntimeData(archived.mfm, base.mfm),
    rules: shareRuntimeData(archived.rules, base.rules),
  } as OfflineConstructionSource
  saveDownload(base, [shared])
  expect((await localConstruction('cat'))?.revision).toBe('base-revision')
  expect(mocks.read.mock.calls.map(([asset]) => asset)).not.toContain(mocks.reference().download.construction.editions.codex)
  const selected = (await localConstruction('codex~cat'))!
  expect({ points: assessedPoints(selected), cached: (await localConstruction('codex~cat')) === selected }).toEqual({
    points: 1001,
    cached: true,
  })
})

// The download still writes an empty cards part only for tabs on releases before F2-7c; a later one may drop it.
it('reads a download with no cards part, a shared rules version too', async () => {
  const { datacards: _baseCards, ...base } = source(80)
  const { datacards: _archivedCards, ...archived } = source(1001, true)
  const shared = {
    ...archived,
    files: archived.files.map((file, index) =>
      shareRuntimeData(file as unknown as RuntimeData, base.files[index] as unknown as RuntimeData, [String(index)]),
    ),
    mfm: shareRuntimeData(archived.mfm, base.mfm),
    rules: shareRuntimeData(archived.rules, base.rules),
  } as OfflineConstructionSource
  saveDownload(base, [shared])
  expect({
    base: (await localConstruction('cat'))?.revision,
    points: assessedPoints((await localConstruction('codex~cat'))!),
  }).toEqual({ base: 'base-revision', points: 1001 })
})

it('builds nothing from a shared source whose base reference is missing', async () => {
  saveDownload(source(80), [{ ...source(80, true), datacards: { $praetoriumBase: ['missing'] } }])
  expect(await localConstruction('codex~cat')).toBeNull()
})

it.each([PREVIOUS_TERRAIN_GEOMETRY_VERSION, TERRAIN_GEOMETRY_VERSION])(
  'loads terrain version %i for the offline battle’s matchup',
  async (version) => {
    saveDownload(source(80))
    const layout: TerrainLayout = {
      id: 'layout-a',
      name: 'Layout A',
      description: null,
      matchupId: 'purge-vs-take',
      variant: 1,
      deploymentId: 'deployment',
      pieces: [],
      geometry: { board: { width: 60, height: 44 }, areas: [] },
    }
    const download = mocks.reference().download
    const asset = `/${download.revision}/terrain`
    download.reference.parts['terrain:purge-vs-take,take-vs-purge'] = asset
    mocks.parts.set(asset, [
      { key: ['terrain-references', version, 'purge-vs-take', 'take-vs-purge'], data: { layouts: [layout], templates: [] } },
    ])
    const state = {
      players: [
        { id: 'one', side: 0, roster: { built: { disposition: 'purge' } } },
        { id: 'two', side: 1, roster: { built: { disposition: 'take' } } },
      ],
      sideDispositions: {},
      settings: { missionPackId: null },
      status: 'playing',
    } as unknown as BattleState
    const loaded = await battleRules(state)
    expect({
      layouts: loaded?.rules.terrainLayouts,
      revision: loaded?.revision,
    }).toEqual({
      layouts: [layout],
      revision: 'base-revision',
    })
  },
)

it('reads the battle rules again after a failed read instead of refusing every later command', async () => {
  saveDownload(source(80))
  const rules = mocks.reference().download.construction.rules
  const saved = mocks.parts.get(rules)
  mocks.parts.delete(rules)
  expect(await loadLocalRules()).toBeNull()
  mocks.parts.set(rules, saved)
  expect((await loadLocalRules())?.revision).toBe('base-revision')
})

it('refuses unavailable codexes offline instead of reading base rules or requesting the server', async () => {
  saveDownload(source(80))
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: false })
  const online = vi.fn()
  await expect(constructionRead('unitBattleDetails', { catalogueId: 'missing~cat', entryIds: [] }, online, 'missing~cat')).rejects.toThrow(
    RetiredRulesVersion,
  )
  expect(online).not.toHaveBeenCalled()
})

it('namespaces the catalogue used to discover detachments', () => {
  const saved = source(80, true)
  saved.files[1]!.catalogue!.sharedSelectionEntries = [
    {
      id: 'wrapper',
      name: 'Detachments',
      type: 'upgrade',
      selectionEntryGroups: [{ id: 'options', selectionEntries: [{ id: 'detachment-choice', name: 'Test detachment', type: 'upgrade' }] }],
    },
  ]
  const selected = buildConstruction(saved)
  expect(selected.catalogue.detachments.get('codex~cat')?.options.map((option) => option.id)).toEqual(['detachment-choice'])
})

it('uses connected reads when the server navigator has no connectivity property', async () => {
  mocks.reference.mockReturnValue(undefined)
  vi.stubGlobal('navigator', { userAgent: 'Node.js' })
  const online = vi.fn().mockResolvedValue('server')
  expect(await constructionRead('unitBattleDetails', { catalogueId: 'cat', entryIds: [] }, online)).toBe('server')
})

function connect() {
  vi.stubGlobal('window', {})
  vi.stubGlobal('navigator', { onLine: true })
}
const details = (online: () => Promise<unknown>, signal?: AbortSignal) =>
  constructionRead('unitBattleDetails', { catalogueId: 'cat', entryIds: [] }, online, 'cat', signal)

it('answers from the device without asking the server once the device has prepared the read', async () => {
  connect()
  mocks.device.mockReturnValue(Promise.resolve('device'))
  const online = vi.fn()
  expect({ answer: await details(online), asked: online.mock.calls.length }).toEqual({ answer: 'device', asked: 0 })
})

it('asks only the server while the device has not prepared the read', async () => {
  connect()
  mocks.device.mockReturnValue(null)
  expect(await details(() => Promise.resolve('server'))).toBe('server')
})

it('asks the server when the device fails to answer', async () => {
  connect()
  mocks.device.mockReturnValue(Promise.reject(new Error('worker failed')))
  expect(await details(() => Promise.resolve('server'))).toBe('server')
})

it('stops waiting for the device when the read is cancelled', async () => {
  connect()
  mocks.device.mockReturnValue(new Promise(() => {}))
  const controller = new AbortController()
  const answer = details(vi.fn(), controller.signal)
  controller.abort(new Error('left the page'))
  await expect(answer).rejects.toThrow('left the page')
})

it('does not ask the server for a cancelled read the device failed', async () => {
  connect()
  const controller = new AbortController()
  const failed = Promise.reject(new Error('worker failed'))
  mocks.device.mockReturnValue(failed)
  const online = vi.fn()
  const answer = details(online, controller.signal)
  // The failure settles the read first; the page leaves before the read falls back to the server.
  void failed.catch(() => controller.abort(new Error('left the page')))
  await expect(answer).rejects.toThrow('left the page')
  expect(online).not.toHaveBeenCalled()
})

it('waits longer for the server when the device has no downloaded rules to answer with', async () => {
  connect()
  mocks.reference.mockReturnValue(undefined)
  mocks.device.mockReturnValue(null)
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  try {
    await details(() => Promise.resolve('server'))
    expect(timeout.mock.calls[0]).toEqual([30_000])
  } finally {
    timeout.mockRestore()
  }
})

it('keeps exports on the server, which records them, while the device could answer', async () => {
  connect()
  mocks.device.mockReturnValue(Promise.resolve('device'))
  const online = vi.fn().mockResolvedValue('server')
  expect(await constructionRead('exportRoster', {} as never, online, 'cat')).toBe('server')
})

it('prints the stat lines VS Data gives the datasheet, as the server does', () => {
  const saved = source(80)
  saved.files[1]!.catalogue!.selectionEntries = [
    {
      id: 'unit',
      name: 'Unit',
      type: 'model',
      profiles: [{ id: 'unit-profile', name: 'Unit', typeName: 'Unit', characteristics: [{ name: 'T', $text: '4' }] }],
    },
  ]
  const vsProfiles = {
    units: { unit: 'test.unit' },
    lines: { 'test.unit': { models: ['Unit'], unit: [{ name: 'Unit', values: { toughness: '5' } }], weapons: [] } },
  }
  const { catalogue } = buildConstruction({ ...saved, vsProfiles: packRuntimeData(vsProfiles) })
  expect(datasheetIn(catalogue, 'cat', 'unit')?.profiles[0]?.values).toEqual([{ name: 'T', value: '5' }])
})

it('lets a unit join the hosts VS Data gives it, as the server does', () => {
  const saved = source(80)
  saved.files[1]!.catalogue!.selectionEntries = [
    { id: 'lord', name: 'Lord', type: 'model' },
    { id: 'squad', name: 'Squad', type: 'unit' },
  ]
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: {
          'host.lord': record('Lord', { faction: 'host', keywords: [], sizes: [1] }),
          'host.squad': record('Squad', { faction: 'host', keywords: [], sizes: [5] }),
        },
        attachment: { 'host.lord': record('Lord', { unit: 'host.lord', leads: ['host.squad'] }) },
      },
    },
    { books: {}, detachments: {}, units: { lord: 'host.lord', squad: 'host.squad' }, enhancements: {} },
    null,
    (id) => ({ lord: 'Lord', squad: 'Squad' })[id],
  )
  const { catalogue } = buildConstruction({ ...saved, vsRoster: packRuntimeData(vsRoster) })
  expect(attachmentErrors([{ entryId: 'lord', attachedTo: 1 }, { entryId: 'squad' }], catalogue.index)).toEqual([])
})

it("judges a list's attachments and the place each unit takes in the unit it joins as the server does", () => {
  // A Chronomancer leads by its record, and Murdermind's fact names the Destroyers' Support role, which the device reads
  // from the facts its download holds, as the server reads them from its release.
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const units: Record<string, [string, string[]]> = {
    'host.lord': ['Lord', ['CHARACTER', 'INFANTRY']],
    'host.chronomancer': ['Chronomancer', ['CHARACTER', 'INFANTRY', 'CRYPTEK']],
    'host.apothecary': ['Apothecary', ['CHARACTER', 'INFANTRY']],
    'host.destroyers': ['Lokhust Destroyers', ['INFANTRY']],
    'host.warriors': ['Necron Warriors', ['INFANTRY']],
  }
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: Object.fromEntries(
          Object.entries(units).map(([id, [name, keywords]]) => [id, record(name, { faction: 'host', keywords, sizes: [1] })]),
        ),
        model: Object.fromEntries(
          Object.entries(units).map(([id, [name]]) => [`${id}.model`, record(name, { unit: id, min: 1, max: 1, wargear: {} })]),
        ),
        detachment: { 'host.cursed-legion': record('Cursed Legion', { faction: 'host' }) },
        attachment: {
          'host.lord': record('Lord', { unit: 'host.lord', leads: ['host.destroyers'] }),
          'host.chronomancer': record('Chronomancer', { unit: 'host.chronomancer', leads: ['host.warriors'] }),
          'host.apothecary': record('Apothecary', { unit: 'host.apothecary', supports: ['host.destroyers'] }),
        },
        enhancement: {
          'host.cursed-legion.murdermind': record('Murdermind', {
            detachment: 'host.cursed-legion',
            type: 'model',
            eligibility: { anyOf: [{ keywords: ['CRYPTEK'] }] },
          }),
        },
      },
    },
    { books: { cat: 'host' }, detachments: { 'cursed-legion': 'host.cursed-legion' }, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const served = {
    ...vsRoster,
    rulesVersion: 'mfm-1-6',
    facts: {
      'ability:host.cursed-legion.murdermind': textFactsOfVsData({ attachment: { units: ['Lokhust Destroyers'], role: 'supports' } }),
    },
  }
  const book = bookOf({})
  const server: LoadedCatalogue = {
    ...book,
    index: { ...book.index, attachments: served.attachments, attachmentHosts: served.attachmentHosts },
    vsRoster: served,
    vs: vsCurrentOf(served, 'mfm-1-6'),
  }
  // The download as the device saves it: this rules version is the base one, released, as a published download names it.
  const saved = { ...source(80), vsRoster: packRuntimeData(served) }
  const edition = catalogueEditionSchema.parse({
    id: 'mfm-1-6',
    name: 'mfm-1-6',
    status: 'released',
    catalogueIds: ['cat'],
    releases: [{ at: 1, status: 'released' }],
  })
  const { catalogue: device } = buildConstruction(saved, { ...saved, editions: [{ base: true, version: 1, revision: 'base', edition }] })
  const picked = (unit: string, attachedTo?: number, enhancement?: string): RosterPick => ({
    entryId: `vs:${unit}`,
    ...(attachedTo === undefined ? {} : { attachedTo }),
    vs: { models: { [`${unit}.model`]: 1 }, options: {}, ...(enhancement ? { enhancement } : {}) },
  })
  const mind = 'host.cursed-legion.murdermind'
  const lists = [
    [picked('host.destroyers'), picked('host.chronomancer', 0, mind), picked('host.apothecary', 0)],
    [picked('host.destroyers'), picked('host.lord', 0), picked('host.chronomancer', 0, mind)],
    [picked('host.destroyers'), picked('host.chronomancer', 0)],
    [picked('host.warriors'), picked('host.chronomancer', 0)],
  ]
  const verdicts = (loaded: LoadedCatalogue) =>
    lists.map((picks) => {
      const priced = calculateRosterPrice(
        { catalogueId: 'cat', detachmentIds: ['cursed-legion'], disposition: null, waivedRules: ['warlord'], limit: 2000, units: picks },
        loaded,
        null,
      )
      return {
        errors: (priced?.errors ?? []).map((error) => error.message).filter((message) => /^(cannot|must be attached)/.test(message)),
        roles: priced?.units.map((unit) => unit.joinRole ?? null),
      }
    })
  const onServer = verdicts(server)
  expect(onServer.map((verdict) => verdict.errors)).toEqual([
    ['cannot support Lokhust Destroyers, which is already supported by Chronomancer'],
    [],
    ['cannot be attached to Lokhust Destroyers'],
    [],
  ])
  expect(verdicts(device)).toEqual(onServer)
})

it('reads each rules version by VS Data IDs, as the server does', () => {
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: { faction: { host: { name: 'Host', data: { formatVersion: 2 } } } },
    },
    { books: { cat: 'host' }, detachments: {}, units: {}, enhancements: {} },
    null,
    () => undefined,
  )
  const edition = (id: string, status: 'released' | 'preview' = 'released') => ({
    id,
    name: id,
    status,
    default: false,
    catalogueIds: [],
    releases: [],
  })
  const marked = (status: 'released' | 'preview') =>
    ({ editions: [{ base: true, version: 1, revision: 'base', edition: edition('mfm-1-6', status) }] }) as never
  const data = marked('released')
  const { catalogue } = buildConstruction({ ...source(80), vsRoster: packRuntimeData({ ...vsRoster, rulesVersion: 'mfm-1-6' }) }, data)
  expect([catalogue.vs?.rulesVersion, catalogue.vs?.saved.faction('cat'), catalogue.vs?.definitions.get('faction', 'host')?.name]).toEqual([
    'mfm-1-6',
    'host',
    'Host',
  ])

  // Every rules version a download holds reads its own release, base or not, and a base still in preview too, named or
  // not, as a rules version without one is not offered.
  const read = (id: string | null, base = data) =>
    buildConstruction(
      { ...source(80), ...(id ? { edition: edition(id) } : {}), vsRoster: packRuntimeData({ ...vsRoster, rulesVersion: id ?? 'mfm-1-6' }) },
      base,
    ).catalogue.vs?.rulesVersion
  expect([read('mfm-1-6'), read('earlier'), read('mfm-1-6', marked('preview')), read(null, marked('preview'))]).toEqual([
    'mfm-1-6',
    'earlier',
    'mfm-1-6',
    'mfm-1-6',
  ])
})

it('names imported entries from the frozen import names part', () => {
  const saved = source(80)
  const entryNames = new Map([['unit', ['Frozen Unit']]])
  const { rules } = buildConstruction({
    ...saved,
    rules: packRuntimeData({ importNames: { ...NO_IMPORT_NAMES } }),
    importEntryNames: packRuntimeData(entryNames),
  })
  expect(rules.importNames?.entryNames).toEqual(entryNames)
})
