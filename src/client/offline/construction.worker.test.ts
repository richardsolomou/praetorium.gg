import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { packRuntimeData } from '../../contracts/runtimeData'
import type { ConstructionWorkerAnswer, ConstructionWorkerRequest } from './construction.worker'
import { offlineRoster } from './offlineRoster.fixtures'

const mocks = vi.hoisted(() => ({
  part: vi.fn(),
  candidates: vi.fn(),
  read: vi.fn(),
  source: vi.fn(),
  steps: vi.fn(),
  build: vi.fn(),
}))

vi.mock('./referenceStore', () => ({ readPart: mocks.part }))
vi.mock('../../shared/combatLoadouts', () => ({ combatLoadoutCandidates: mocks.candidates }))
vi.mock('./constructionSource', async (actual) => ({
  loadConstructionData: (await actual<typeof import('./constructionSource')>()).loadConstructionData,
  OutdatedDownload: (await actual<typeof import('./constructionSource')>()).OutdatedDownload,
  constructionSource: mocks.source,
  buildConstruction: mocks.build,
  runConstructionRead: mocks.read,
}))
vi.mock('../../shared/pickerUnits', () => ({ pickerConstruction: mocks.steps }))
vi.mock('../../shared/rosterTelemetry', async (actual) => ({
  ...(await actual<typeof import('../../shared/rosterTelemetry')>()),
  rosterPricedProperties: () => ({ unit_count: 1 }),
}))

let posted: ConstructionWorkerAnswer[]
let handle: (request: ConstructionWorkerRequest) => Promise<unknown>

beforeEach(async () => {
  vi.resetModules()
  posted = []
  mocks.part.mockImplementation(async (asset: string) => {
    if (!(asset in PARTS)) throw new Error('This part of the download is unavailable')
    return structuredClone(PARTS[asset])
  })
  mocks.source.mockReturnValue({ revision: 'base' })
  mocks.read.mockReturnValue('answer')
  mocks.steps.mockImplementation(function* () {})
  mocks.build.mockImplementation(() => ({ catalogue: {}, rules: {} }))
  const scope: {
    onmessage?: (event: { data: ConstructionWorkerRequest }) => Promise<unknown>
    postMessage: (answer: ConstructionWorkerAnswer) => void
  } = {
    postMessage: (answer) => posted.push(answer),
  }
  vi.stubGlobal('self', scope)
  await import('./construction.worker')
  handle = (request) => scope.onmessage!({ data: request })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const source = { id: 'download', parts: { catalogue: '/catalogue', rules: '/rules', editions: { mfm: '/mfm' } } }
const PARTS: Record<string, unknown> = {
  // Its roster data carries the release's construction, marking its exact copies, as every current download's does.
  '/catalogue': {
    version: 1,
    revision: 'base',
    files: [],
    datacards: {},
    mfm: null,
    vsRoster: { construction: { definitions: { unit: { u: { name: 'U', data: { exact: true } } } } } },
    editions: [],
  },
  '/rules': { revision: 'base', rules: {} },
}
const prepare = (catalogueId = 'cat') =>
  handle({ kind: 'prepare', source, catalogueId, units: true, keys: ['build:', `units:${catalogueId}`] })
/** A read after its preparation, which is when the page sends one; answers before it are dropped. */
const read = async (name: Extract<ConstructionWorkerRequest, { kind: 'read' }>['name'] = 'unitBattleDetails') => {
  await prepare()
  posted = []
  return handle({ kind: 'read', id: 1, name, data: {}, catalogueId: 'cat' })
}

it('answers a read from the downloaded construction data', async () => {
  await read()
  expect(posted).toEqual([{ id: 1, value: 'answer' }])
})

it('reports a read the rules cannot answer without giving up on the download', async () => {
  mocks.read.mockImplementation(() => {
    throw new Error('Unknown datasheet')
  })
  await read()
  expect(posted).toEqual([{ id: 1, error: 'Unknown datasheet' }])
})

it('gives up on a download whose current rules it cannot read', async () => {
  mocks.part.mockRejectedValue(new Error('offline'))
  await prepare()
  expect(posted.some((answer) => 'unavailable' in answer)).toBe(true)
})

it('gives up on a download from before the current rules version’s VS Data carried its construction', async () => {
  const edition = { id: 'mfm', name: 'MFM', status: 'released', catalogueIds: ['cat'], releases: [{ at: 1, status: 'released' }] }
  const catalogue = {
    ...(PARTS['/catalogue'] as object),
    vsRoster: undefined,
    editions: [{ base: true, version: 1, revision: 'base', edition }],
  }
  mocks.part.mockImplementation(async (asset: string) => structuredClone(asset === '/catalogue' ? catalogue : PARTS[asset]))
  await prepare()
  expect(posted.some((answer) => 'unavailable' in answer)).toBe(true)
})

it('keeps the download for the current rules when another rules version cannot be read', async () => {
  await prepare('mfm~cat')
  expect(posted).toEqual([{ unprepared: ['build:', 'units:mfm~cat'] }])
})

it('streams a loadout search a batch at a time, as the page asks', async () => {
  mocks.candidates.mockImplementation(async function* () {
    yield { candidates: [], built: 1, scheduled: 1, done: false }
  })
  await prepare()
  posted = []
  await handle({
    kind: 'search',
    id: 2,
    source,
    input: { catalogueId: 'cat', picks: [{ entryId: 'unit' }], pickIndex: 0 },
    catalogueId: 'cat',
  })
  await handle({ kind: 'next', id: 2 })
  expect(posted).toEqual([
    { id: 2, batch: { candidates: [], built: 1, scheduled: 1, done: false } },
    { id: 2, done: true },
  ])
})

it('reports a loadout search that cannot finish', async () => {
  mocks.candidates.mockReturnValue({ next: () => Promise.reject(new Error('The full search could not finish.')) })
  await prepare()
  posted = []
  await handle({
    kind: 'search',
    id: 2,
    source,
    input: { catalogueId: 'cat', picks: [{ entryId: 'unit' }], pickIndex: 0 },
    catalogueId: 'cat',
  })
  expect(posted).toEqual([{ id: 2, error: 'The full search could not finish.' }])
})

it('reports the keys it prepared once a faction is ready', async () => {
  await prepare()
  expect(posted.filter((answer) => 'prepared' in answer)).toEqual([{ prepared: ['build:', 'units:cat'] }])
})

it('reports how long a rules version took to load and build, once per cold build', async () => {
  // The real source selection and builder, over a catalogue they can build. Reading each of the two parts and the build
  // each move the clock on, so only a timing that spans all three reads 4.4 s.
  const actual = await vi.importActual<typeof import('./constructionSource')>('./constructionSource')
  const files = [{ gameSystem: { id: 'gs', name: 'Test', costTypes: [{ id: 'pts', name: 'pts' }] } }]
  let clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  const decode = mocks.part.getMockImplementation()!
  mocks.part.mockImplementation(async (asset: string, limit: number) => {
    clock += 1000
    const decoded = await decode(asset, limit)
    return asset === source.parts.catalogue ? { ...decoded, files, vsRoster: packRuntimeData(offlineRoster()) } : decoded
  })
  mocks.source.mockImplementation(actual.constructionSource)
  mocks.build.mockImplementation(
    (saved: Parameters<typeof actual.buildConstruction>[0], data: Parameters<typeof actual.buildConstruction>[1]) => {
      const construction = actual.buildConstruction(saved, data)
      clock += 2400
      return construction
    },
  )
  await prepare()
  await prepare('other')
  expect(posted.filter((answer) => 'built' in answer)).toEqual([{ built: 4400, catalogueId: 'cat' }])
})

it('reports a preparation it could not finish without giving up on the download', async () => {
  mocks.source.mockReturnValue(undefined)
  await prepare('mfm~cat')
  expect(posted).toEqual([{ unprepared: ['build:', 'units:mfm~cat'] }])
})

it('sends the event the server records for a read, with how long the device took', async () => {
  await read('priceRoster')
  expect(posted[0]).toMatchObject({ event: { name: 'roster_priced', properties: { unit_count: 1, duration_ms: expect.any(Number) } } })
})
