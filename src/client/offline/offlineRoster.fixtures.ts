/**
 * Roster data carrying its release's construction, as every download's does since its roster data carried it: one unit
 * for a book's `unit` datasheet, marked an exact copy, so the device reads the download (`readsVsData`). Imported only by
 * tests.
 */

import { vsRosterData } from '../../shared/vsDataLegality'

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
