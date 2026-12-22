/** A device's downloads and their roster data. Imported only by tests. */

import type { OfflineConstructionSource } from '../../contracts/offlineReference'
import { packRuntimeData } from '../../contracts/runtimeData'
import { TREELESS_FILES } from '../../contracts/offlineReference'
import { vsRosterData } from '../../shared/vsDataLegality'
import type { VsLoaded } from '../../shared/vsLoaded'

/**
 * Roster data carrying its release's construction, as every download's does since its roster data carried it: one unit
 * for a book's `unit` datasheet, marked an exact copy, so the device reads the download (`readsVsData`).
 */
export function offlineRoster() {
  const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
  const roster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.unit': record('Unit', { faction: 'host', keywords: [], sizes: [1], exact: true }) },
        model: { 'host.unit.model': record('Unit', { unit: 'host.unit', min: 1, max: 1, wargear: {} }) },
      },
    },
    { books: {}, detachments: {}, units: { unit: 'host.unit' }, enhancements: {} },
    null,
    (id) => (id === 'unit' ? 'Unit' : undefined),
  )
  return { ...roster, rulesVersion: 'test' }
}

/**
 * A rules version's download as the service writes it (`constructionPart`): no tree (`TREELESS_FILES`), and the roster
 * data and points a release reads as (`vsOnlyLoaded`), each unit its release leaves unmarked marked an exact copy, so the
 * device reads the download (`readsVsData`). Its rules part is empty.
 */
export function treelessDownload({ vsRoster, vsPoints }: VsLoaded): OfflineConstructionSource {
  const { construction } = vsRoster!
  const units = Object.entries(construction.definitions.unit ?? {}).map(
    ([id, unit]) => [id, { ...unit, data: { exact: true, ...unit.data } }] as const,
  )
  const definitions = { ...construction.definitions, unit: Object.fromEntries(units) }
  return {
    version: 2,
    revision: 'vs-only-fixture',
    files: [...TREELESS_FILES],
    mfm: packRuntimeData(null),
    ...(vsPoints ? { vsPoints: packRuntimeData(vsPoints) } : {}),
    vsRoster: packRuntimeData({ ...vsRoster, construction: { ...construction, definitions } }),
    rules: packRuntimeData({}),
  }
}
