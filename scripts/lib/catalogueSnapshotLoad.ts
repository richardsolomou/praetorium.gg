import path from 'node:path'
import { remember } from '../../src/core/collections'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { loadRules } from '../../src/server/rules'

export function loadSnapshot(directory: string) {
  const catalogue = loadCatalogue(directory)
  if (!catalogue) throw new Error(`Catalogue unavailable: ${directory}`)
  // Partly matched VS Data datasheets are decided on first read (`vsShellIn`), since deciding all up front would cost each
  // loading process seconds.
  return { catalogue, rules: loadRules(directory, { catalogue }) }
}

export function loadSnapshotWithRules(directory: string) {
  const { catalogue, rules } = loadSnapshot(directory)
  if (!rules) throw new Error(`Rules unavailable: ${directory}`)
  return { catalogue, rules }
}

const sharedSnapshots = new Map<string, ReturnType<typeof loadSnapshotWithRules>>()

/** For integration suites sharing a test worker: every reader must treat it as read-only. */
export function sharedSnapshot(directory: string) {
  const resolved = path.resolve(directory)
  return remember(sharedSnapshots, resolved, () => loadSnapshotWithRules(resolved))
}
