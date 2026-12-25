/**
 * Writes or checks the base rules version's list in `catalogue/defined-entries.json`, the datasheets and Enhancement
 * options VS Data's loaders name (the keys of the frozen units and Enhancements maps) that the version defines, from its
 * VS Data release in the snapshot. A frozen name stands for an entry only in a version that lists it (`frozenNameIn`), so
 * a base without a list reads no datasheet as a VS Data unit, and a new MFM base needs its list in the release that makes
 * it the base.
 *
 * The release defines an entry the base reads, by its plain key in the frozen ID maps (`idsIn`), as a unit the release
 * defines or marks unavailable, as `vsRosterData` reads one, or as an Enhancement it defines; an entry no frozen name
 * stands for has no name to gate and is left out. A list keeps every entry it holds, and a base new to the file starts
 * from every other version's, since the base's names also read the picks saved on earlier versions (`savedVersionsIn`),
 * whose datasheets its release may no longer define. Other versions' lists stay as they are. `--check` fails where the
 * file differs from what `--write` would make it.
 *
 *   pnpm exec tsx scripts/definedEntries.ts --write|--check [--catalogue catalogue-data]
 */
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import rawEnhancements from '../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import rawUnits from '../catalogue/legacy-ids/units.json' with { type: 'json' }
import { legacyIdsSchema } from '../src/core/legacyIds'
import { vsDataConstructionSchema, vsDataDefinitions } from '../src/core/vsDataConstruction'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { definedEntriesSchema, legacyImportIds } from '../src/server/legacyNames'
import { frozenNameOf } from '../src/shared/frozenNames'
import { datasheetOf, idsIn } from '../src/shared/vsDataPoints'
import { catalogueDataDirectory } from './lib/catalogueFiles'

const { values } = parseArgs({
  options: { catalogue: { type: 'string' }, write: { type: 'boolean', default: false }, check: { type: 'boolean', default: false } },
})
if (values.write === values.check) throw new Error('pass one of --write or --check')

const directory = values.catalogue ? path.resolve(values.catalogue) : catalogueDataDirectory()
const definedFile = path.join(import.meta.dirname, '..', 'catalogue', 'defined-entries.json')
const file = definedEntriesSchema.parse(JSON.parse(fs.readFileSync(definedFile, 'utf8')))

const base = readCatalogueComposition(directory)?.editions.find((entry) => entry.base)
if (!base) throw new Error(`${directory} composes no base rules version`)
const rulesVersion = base.edition.id
// The file the snapshot's VS Data loaders read the base's construction from (`constructionIn`).
const constructionFile = path.join(directory, 'summaries', `${base.summaries ?? rulesVersion}.construction.json`)
if (!fs.existsSync(constructionFile)) throw new Error(`${constructionFile} is missing; sync or materialize the catalogue first`)
const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(constructionFile, 'utf8'))))

// The base reads the plain keys alone (`idsIn` with no edition), each a datasheet, or `<book>/<datasheet>`, to its unit,
// and `<Detachment>/<option>` to its Enhancement.
const read = [
  ...[...idsIn(legacyIdsSchema.parse(rawUnits).ids, null)].flatMap(([key, saved]) => {
    const unit = definitions.current(saved)
    return definitions.get('unit', unit) || definitions.unavailable.has(unit) ? [datasheetOf(key)] : []
  }),
  ...[...idsIn(legacyIdsSchema.parse(rawEnhancements).ids, null)].flatMap(([key, enhancement]) =>
    definitions.get('enhancement', enhancement) ? [key.slice(key.indexOf('/') + 1)] : [],
  ),
]
const nameOf = frozenNameOf(legacyImportIds, new Set(read), rulesVersion)
const released = new Set(read.filter((id) => nameOf(id)))
const nameless = new Set(read.filter((id) => !nameOf(id)))

const held = file.versions[rulesVersion]
const others = Object.entries(file.versions).flatMap(([version, ids]) => (version === rulesVersion ? [] : ids))
const kept = [...new Set(held ?? others)].filter((id) => !released.has(id))
const listed = [...new Set([...released, ...kept])].toSorted()
const versions = Object.fromEntries(
  Object.entries({ ...file.versions, [rulesVersion]: listed }).toSorted(([left], [right]) => (left < right ? -1 : 1)),
)
const written = `${JSON.stringify({ ...file, versions }, null, 2)}\n`

const heldIds = new Set(held)
const added = listed.filter((id) => !heldIds.has(id))
const named = frozenNameOf(legacyImportIds, new Set(listed), rulesVersion)
const each = (ids: readonly string[]) => (ids.length && ids.length <= 20 ? `: ${ids.map((id) => `${id} (${named(id)})`).join(', ')}` : '')
console.log(
  `${rulesVersion}: ${listed.length} entries, ${released.size} its release defines` +
    (held ? `; ${added.length} new to its list${each(added)}` : `, new to the file`) +
    (kept.length ? `; ${kept.length} kept that it defines none of, which earlier versions' picks may read${each(kept)}` : '') +
    (nameless.size ? `; ${nameless.size} keys no frozen name stands for left out` : ''),
)

if (values.write) fs.writeFileSync(definedFile, written)
else if (fs.readFileSync(definedFile, 'utf8') !== written) {
  console.error(`catalogue/defined-entries.json differs for ${rulesVersion}; run pnpm exec tsx scripts/definedEntries.ts --write`)
  process.exitCode = 1
}
