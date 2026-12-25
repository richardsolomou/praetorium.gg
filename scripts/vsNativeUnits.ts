/**
 * Keeps the base rules version's entry in `src/shared/vsNativeUnits.json`, the units the builder adds as VS picks. A device
 * refuses an offline download of a released base the file doesn't name (`OutdatedDownload`), so a new MFM base needs its entry
 * in the release that makes it the base. A new entry takes every unit the release holds available, fielded and exact; an
 * existing one only loses units the release no longer offers.
 *
 *   pnpm exec tsx scripts/vsNativeUnits.ts --write|--check [--catalogue catalogue-data]
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueDataDirectory } from './lib/catalogueFiles'

const { values } = parseArgs({
  options: { catalogue: { type: 'string' }, write: { type: 'boolean', default: false }, check: { type: 'boolean', default: false } },
})
if (values.write === values.check) throw new Error('pass one of --write or --check')

const directory = values.catalogue ? path.resolve(values.catalogue) : catalogueDataDirectory()
const nativeFile = path.join(import.meta.dirname, '..', 'src', 'shared', 'vsNativeUnits.json')
const native = JSON.parse(fs.readFileSync(nativeFile, 'utf8')) as Record<string, string[]>

const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)
if (!base) throw new Error(`${directory} composes no base rules version`)
const rulesVersion = base.edition.id
// The file the snapshot's VS Data loaders read the base's construction from (`constructionIn`).
const constructionFile = path.join(directory, 'summaries', `${base.summaries ?? rulesVersion}.construction.json`)
if (!fs.existsSync(constructionFile)) throw new Error(`${constructionFile} is missing; sync or materialize the catalogue first`)
const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(constructionFile, 'utf8'))))

const offered = new Set(
  definitions
    .all('unit')
    .filter((unit) => !definitions.unavailable.has(unit.id) && definitions.modelsOf(unit.id).length > 0 && unit.data.exact !== false)
    .map((unit) => unit.id),
)

const held = native[rulesVersion]
const units = (held ?? [...offered]).filter((unit) => offered.has(unit)).toSorted()
const written = `${JSON.stringify({ ...native, [rulesVersion]: units }, null, 2)}\n`

const dropped = (held ?? []).filter((unit) => !offered.has(unit))
const left = [...offered].filter((unit) => !units.includes(unit))
console.log(
  `${rulesVersion}: ${units.length} of the ${offered.size} units its release offers` +
    (held ? `, kept from the file` : `, new to the file`) +
    (dropped.length ? `; ${dropped.length} no longer offered: ${dropped.join(', ')}` : '') +
    (held && left.length ? `; ${left.length} offered units stay off it` : ''),
)

if (values.write) fs.writeFileSync(nativeFile, written)
else if (fs.readFileSync(nativeFile, 'utf8') !== written) {
  console.error(`src/shared/vsNativeUnits.json differs for ${rulesVersion}; run pnpm exec tsx scripts/vsNativeUnits.ts --write`)
  process.exitCode = 1
}
