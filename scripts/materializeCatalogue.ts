import path from 'node:path'
import { parseArgs } from 'node:util'
import { catalogueSources, disabledCatalogueSources, SNAPSHOT_SOURCE_NAMES } from '../src/server/catalogueSources'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { materializeCatalogue } from './lib/catalogueMaterialize'
import { loadCatalogueCredentials } from './lib/catalogueCredentials'

const { values } = parseArgs({
  options: { source: { type: 'string' }, 'without-stored-editions': { type: 'boolean' }, 'base-only': { type: 'boolean' } },
})
const { source } = values
// Retired editions pinned to a published snapshot only come from the private store, so a build without its credentials leaves them out.
const withoutStored = values['without-stored-editions'] === true
// The base rules version alone, without the overlays onto any disabled source: every other version copies the base's
// definitions, points and datacards, so this is how a build without those sources (CATALOGUE_DISABLED_SOURCES) composes.
const baseOnly = values['base-only'] === true
if (source !== undefined && !SNAPSHOT_SOURCE_NAMES.includes(source as (typeof SNAPSHOT_SOURCE_NAMES)[number])) {
  throw new Error(`expected --source ${SNAPSHOT_SOURCE_NAMES.join('|')}`)
}
const configured = readCatalogueComposition(path.resolve('catalogue'))
const disabled = disabledCatalogueSources()
const composition =
  configured && baseOnly
    ? {
        ...configured,
        overlays: configured.overlays.filter((overlay) => !disabled.has(overlay.source)),
        editions: configured.editions.filter((edition) => edition.base),
      }
    : configured && withoutStored
      ? { ...configured, editions: configured.editions.filter((edition) => !edition.snapshot) }
      : configured
if (!source && composition?.editions.some((edition) => edition.snapshot)) loadCatalogueCredentials(path.resolve('.'))
const directory = process.env.CATALOGUE_DIR ?? path.resolve('.output', ...(source ? ['catalogue-sources', source] : ['catalogue-data']))
await materializeCatalogue(directory, catalogueSources, {
  source: source as (typeof SNAPSHOT_SOURCE_NAMES)[number] | undefined,
  report: console.log,
  composition,
})
console.log(directory)
