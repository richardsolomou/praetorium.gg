import { QueryClient, onlineManager } from '@tanstack/react-query'
import * as functions from '../../server/functions'
import { globalSearchQuery } from '../queries/references'
import { factionDatasheetsQuery } from '../queries/rosters'
import { referenceChangesQuery } from '../queries/changes'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { sliceAnswer, type OfflineReferenceData } from '../../contracts/offlineReference'
import type { GlobalSearchIndex } from '../../core/referenceSearch'
import {
  decodedPart,
  loadOfflineDatasheets,
  loadPart,
  loadSearch,
  MAX_DECODED_PARTS,
  offlineSearch,
  referenceRead,
  referenceData,
  referenceRestored,
  searchDownload,
  setPublishedReference,
} from './runtime'

const mocks = vi.hoisted(() => ({ parts: new Map<string, unknown>() }))
vi.mock('./referenceStore', () => ({
  readPart: async (asset: string) => {
    if (!mocks.parts.has(asset)) throw new Error('This part of the download is unavailable')
    return structuredClone(mocks.parts.get(asset))
  },
}))

const asset = (name: string) => `/assets/reference-${name}.bin`
const published = (revision: string) => ({ revision })
const search: GlobalSearchIndex = {
  factions: [],
  detachments: [],
  datasheets: ['Immortals', 'Necron Warriors'].map((name, at) => ({
    targetId: String(at),
    allied: false,
    name,
    fields: { name, keywords: ['Infantry'], abilities: [], weapons: [], weaponKeywords: [], wargear: [] },
    result: {
      id: `datasheet:necrons:${at ? 'warriors' : 'immortals'}`,
      group: 'Datasheets',
      label: name,
      detail: 'Necrons',
      href: `/factions/necrons/datasheets/${at}`,
    },
  })),
  missions: [],
  rules: [
    { search: 'moving 03', result: { id: 'moving', group: 'Rules', label: 'Moving', detail: 'Core rules', href: '/rules/core/moving' } },
  ],
}
const changes = [{ recordedAt: 1, change: { kind: 'datasheet-points', id: 'warriors' } }]
/** A download whose parts the device stores, named apart for a test that changes one. */
function download(name = 'test', searchIndex = search): OfflineReferenceData {
  mocks.parts.set(asset(`${name}-core`), [{ key: ['rule-section', 'core', 'moving'], data: { title: 'Moving' } }])
  mocks.parts.set(asset(`${name}-necrons`), [
    {
      key: ['faction-datasheets', 'necrons', ''],
      data: [
        { id: 'immortals', name: 'Immortals' },
        { id: 'warriors', name: 'Necron Warriors' },
      ],
    },
  ])
  mocks.parts.set(asset(`${name}-changes`), [{ key: ['reference-changes', 'datasheet', 'necrons', 'warriors'], data: changes }])
  mocks.parts.set(asset(`${name}-search`), searchIndex)
  return {
    version: 2,
    savedAt: 1,
    appRevision: 'app',
    editions: [],
    download: {
      revision: 'test',
      reference: {
        core: asset(`${name}-core`),
        search: asset(`${name}-search`),
        parts: { 'faction:necrons': asset(`${name}-necrons`), 'reference-changes': asset(`${name}-changes`) },
      },
      construction: { catalogue: asset('catalogue'), rules: asset('rules'), editions: {} },
    },
  }
}
const saved = download()
beforeEach(() => {
  vi.stubGlobal('window', { PraetoriumOffline: saved })
  vi.stubGlobal('navigator', { onLine: false })
})
const client = new QueryClient()
afterEach(() => {
  client.clear()
  setPublishedReference(null)
  onlineManager.setOnline(true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
it('reads a downloaded rule without contacting the service', async () => {
  const online = vi.fn(() => Promise.reject(new Error('Network unavailable')))
  expect(await referenceRead(['rule-section', 'core', 'moving'], online)).toEqual({ title: 'Moving' })
  expect(online).not.toHaveBeenCalled()
})
it('ignores the whole download an earlier native shell injects and uses the connected service', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: { encoding: 'gzip-base64-parts', reference: 'packed' } })
  vi.stubGlobal('navigator', { onLine: true })
  expect({
    held: referenceData(),
    read: await referenceRead(['rule-section', 'core', 'moving'], () => Promise.resolve('Live rule')),
  }).toEqual({ held: undefined, read: 'Live rule' })
})

it('keeps only the parts read last decoded, however many a page reads', async () => {
  const assets = Array.from({ length: MAX_DECODED_PARTS + 1 }, (_, at) => asset(`bounded-${at}`))
  for (const part of assets) mocks.parts.set(part, [])
  for (const part of assets) await loadPart(part)
  expect(assets.map((part) => decodedPart(part) !== undefined)).toEqual([false, ...assets.slice(1).map(() => true)])
})
it('reports missing saved data rather than hanging on a network request', async () => {
  await expect(referenceRead(['rule-section', 'core', 'missing'], () => Promise.resolve('Network'))).rejects.toThrow(
    'unavailable in the saved download',
  )
})
it('reads the current rules version’s units for a list that names that version, and no newer version’s', async () => {
  const edition = (id: string, current: boolean) => ({ id: `${id}~necrons`, edition: { id, default: current } })
  mocks.parts.set(asset('units-index'), [{ key: ['faction-index'], data: { factions: [edition('mfm-2', true), edition('mfm-1', false)] } }])
  mocks.parts.set(asset('units-current'), [{ key: ['rule-units', null], data: 'current units' }])
  mocks.parts.set(asset('units-older'), [{ key: ['rule-units', 'mfm-1'], data: 'older units' }])
  const held = download('units')
  vi.stubGlobal('window', {
    PraetoriumOffline: {
      ...held,
      download: {
        ...held.download,
        reference: {
          ...held.download.reference,
          core: asset('units-index'),
          parts: { 'rule-units:current': asset('units-current'), 'rule-units:mfm-1': asset('units-older') },
        },
      },
    },
  })
  const read = (version: string) =>
    referenceRead(['rule-units', version], () => Promise.reject(new Error('Network unavailable'))).catch((error: Error) => error.message)
  expect(await Promise.all(['mfm-2', 'mfm-1', 'mfm-3'].map(read))).toEqual([
    'current units',
    'older units',
    'This reference is unavailable in the saved download. Connect and refresh the reference.',
  ])
})
it('joins units the download sliced across parts, in their order, and asks the service when a slice is missing', async () => {
  const units = {
    units: { warriors: { id: 'necrons.warriors' }, immortals: { id: 'necrons.immortals' }, lychguard: { id: 'necrons.lychguard' } },
    abilities: { 'necrons.reanimation': 'Reanimation', 'necrons.command': 'Command' },
    aliases: {},
  }
  const slices = sliceAnswer(units, 2)
  mocks.parts.set(asset('sliced-index'), [{ key: ['faction-index'], data: { factions: [] } }])
  for (const [at, slice] of slices.entries()) mocks.parts.set(asset(`sliced-${at}`), [{ key: ['rule-units', null], data: slice }])
  const held = download('sliced')
  const stub = (parts: Record<string, string>) =>
    vi.stubGlobal('window', {
      PraetoriumOffline: {
        ...held,
        download: { ...held.download, reference: { ...held.download.reference, core: asset('sliced-index'), parts } },
      },
    })
  const read = () =>
    referenceRead<typeof units | string>(['rule-units', null], () => Promise.reject(new Error('Network unavailable'))).catch(
      (error: Error) => error.message,
    )
  stub({ 'rule-units:current/0': asset('sliced-0'), 'rule-units:current/1': asset('sliced-1') })
  const joined = (await read()) as typeof units
  expect(joined).toEqual(units)
  expect(Object.keys(joined.units)).toEqual(['warriors', 'immortals', 'lychguard'])
  // A page that asks for one part gets it from the same slices, which every saved download holds the units in.
  const part = (name: string) => referenceRead(['rule-units', null, name], () => Promise.reject(new Error('Network unavailable')))
  expect(await part('necrons')).toEqual(units)
  expect(await part('orks')).toEqual({ units: {}, abilities: {}, aliases: {} })
  expect(await part('index')).toEqual({ ...units, abilities: {} })
  stub({ 'rule-units:current/0': asset('sliced-0'), 'rule-units:current/1': asset('sliced-missing') })
  expect(await read()).toBe('This reference is unavailable in the saved download. Connect and refresh the reference.')
})
it('loads an uncached reference from the service while connected', async () => {
  vi.stubGlobal('navigator', { onLine: true })
  expect(await referenceRead(['detachment-rules', 'necrons', ['Uncached combination']], () => Promise.resolve('Live rules'))).toBe(
    'Live rules',
  )
})
it('uses the current service while connected', async () => {
  vi.stubGlobal('window', {})
  expect(await referenceRead(['rule-section', 'core', 'moving'], () => Promise.resolve('Live rule'))).toBe('Live rule')
})
it('uses current hosted faction data even when the native shell injected an older download', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  expect(await referenceRead(['rule-section', 'core', 'moving'], () => Promise.resolve('Current rule'))).toBe('Current rule')
})
it('uses the native shell’s saved reference when the hosted read fails', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  expect(await referenceRead(['rule-section', 'core', 'moving'], () => Promise.reject(new Error('Unreachable')))).toEqual({
    title: 'Moving',
  })
})
it('filters downloaded datasheets through the existing search field', async () => {
  expect(await loadOfflineDatasheets('necrons', 'Warriors')).toEqual([{ id: 'warriors', name: 'Necron Warriors' }])
})
it('finds rules through the shared public search', async () => {
  await loadSearch()
  expect(offlineSearch('moving')?.map((result) => result.href)).toEqual(['/rules/core/moving'])
})

it('finds a downloaded datasheet by keyword with the same match reasons as online', async () => {
  expect((await loadOfflineDatasheets('necrons', 'Infantry'))?.map((unit) => unit.matchReasons)).toEqual([
    [{ kind: 'keyword', value: 'Infantry' }],
    [{ kind: 'keyword', value: 'Infantry' }],
  ])
})

it.each(['PraetoriumOffline', 'PraetoriumReferenceCache'])(
  'matches a datasheet by its ability name alone in the faction filter, as online, with %s',
  async (key) => {
    const index = structuredClone(search)
    index.datasheets[0]!.fields.abilityDescriptions = [{ name: 'Reanimation', description: 'Each destroyed model returns.' }]
    vi.stubGlobal('window', { [key]: download(`ability-${key}`, index) })
    expect(await loadOfflineDatasheets('necrons', 'returns')).toEqual([])
  },
)

it('runs saved search in an already open hosted page after connectivity is lost', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  onlineManager.setOnline(false)
  expect((await client.query(globalSearchQuery('moving'))).map((result) => result.href)).toEqual(['/rules/core/moving'])
})
it('runs a saved datasheet filter in an already open hosted page after connectivity is lost', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  onlineManager.setOnline(false)
  expect((await client.query(factionDatasheetsQuery('necrons', 'Warriors'))).map((unit) => unit.name)).toEqual(['Necron Warriors'])
})

it('keeps private search results available online when public reference data is saved', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  const results = [{ id: 'roster:1', group: 'Your rosters' as const, label: 'My army', detail: 'Necrons', href: '/rosters/1' }]
  vi.spyOn(functions, 'globalSearch').mockResolvedValue(results)
  expect(await client.query(globalSearchQuery('army'))).toEqual(results)
})

it('finds a saved roster and battle through the normal search without a connection', async () => {
  vi.stubGlobal('navigator', { onLine: false })
  client.setQueryData(['me'], { id: 'alice' })
  client.setQueryData(
    ['saved-roster-summaries'],
    [{ id: 'army', name: 'Warriors army', catalogueId: 'necrons', detachmentIds: [], limit: 2000 }],
  )
  client.setQueryData(['battles'], {
    pages: [{ battles: [{ token: 'game', status: 'playing', players: ['Alice', 'Warriors opponent'], armies: [], mission: null }] }],
  })
  expect(
    (await client.query(globalSearchQuery('Warriors'))).filter((result) => result.group.startsWith('Your ')).map((result) => result.href),
  ).toEqual(['/rosters/army', '/battles/game'])
})
it('keeps public search usable when connectivity is reported but the service is unreachable', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  vi.spyOn(functions, 'globalSearch').mockRejectedValue(new Error('Service unreachable'))
  expect((await client.query(globalSearchQuery('moving'))).map((result) => result.href)).toEqual(['/rules/core/moving'])
})

it('reads a download the service still publishes without contacting the service', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  setPublishedReference(published('test'))
  expect(await referenceRead(['rule-section', 'core', 'moving'], () => Promise.resolve('Live rule'))).toEqual({ title: 'Moving' })
})
it('reads from the service once it publishes another revision', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  setPublishedReference(published('newer'))
  expect(await referenceRead(['rule-section', 'core', 'moving'], () => Promise.resolve('Live rule'))).toBe('Live rule')
})
it('lists a current download’s datasheets itself, but asks the service to search what their abilities do', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  setPublishedReference(published('test'))
  const names = async (query: string) => (await client.query(factionDatasheetsQuery('necrons', query))).map((unit) => unit.name)
  const live = vi.spyOn(functions, 'factionDatasheets').mockResolvedValue([{ id: 'live', name: 'Live Warriors' }] as never)
  expect(await names('')).toContain('Necron Warriors')
  expect(live).not.toHaveBeenCalled()
  expect(await names('Warriors')).toEqual(['Live Warriors'])
  live.mockRejectedValue(new Error('Service unreachable'))
  expect(await names('Necron')).toContain('Necron Warriors')
})
it('reads a current download’s datasheet changes without contacting the service', async () => {
  vi.stubGlobal('window', { PraetoriumReferenceCache: saved })
  vi.stubGlobal('navigator', { onLine: true })
  setPublishedReference(published('test'))
  vi.spyOn(functions, 'referenceChanges').mockResolvedValue([])
  expect(await client.query(referenceChangesQuery({ kind: 'datasheet', faction: 'necrons', slug: 'warriors' }))).toEqual(changes)
})
it('searches the download together with the player’s own loaded lists', async () => {
  await loadSearch()
  expect(
    searchDownload('Warriors', undefined, {
      owner: { id: 'alice' },
      rosters: [{ id: 'army', name: 'Warriors army', catalogueId: 'necrons', detachmentIds: [], limit: 2000 }] as never,
      battles: undefined,
    })?.map((result) => result.href),
  ).toEqual(['/rosters/army', '/factions/necrons/datasheets/1'])
})

it('has a first tap wait for the saved download to be put back, though never for one that is not', async () => {
  vi.stubGlobal('window', {})
  vi.useFakeTimers()
  const settled = vi.fn()
  void referenceRestored().then(settled)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(settled).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2_000)
  expect(settled).toHaveBeenCalledOnce()
  vi.resetModules()
  const page = await import('./runtime')
  void page.referenceRestored().then(settled)
  page.savedReferenceLookedFor()
  await vi.advanceTimersByTimeAsync(0)
  expect(settled).toHaveBeenCalledTimes(2)
  vi.useRealTimers()
})
