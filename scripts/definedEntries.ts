/**
 * Lists in `catalogue/defined-entries.json` the frozen names the base rules version's VS Data release defines, since a frozen
 * name stands only in a version listing it (`frozenNameIn`). A new MFM base needs its list in the release that makes it the
 * base; it starts from every other version's, whose picks it must still read (`savedVersionsIn`).
 *
 *   pnpm exec tsx scripts/definedEntries.ts --write|--check [--catalogue catalogue-data]
 */
import rawEnhancements from '../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import rawUnits from '../catalogue/legacy-ids/units.json' with { type: 'json' }
import { legacyIdsSchema } from '../src/core/legacyIds'
import { definedEntriesSchema, legacyImportIds } from '../src/server/legacyNames'
import { frozenNameOf } from '../src/shared/frozenNames'
import { datasheetOf, idsIn } from '../src/shared/vsDataPoints'
import { baseVersionFile } from './lib/baseVersionFile'

const { rulesVersion, definitions, held: stored, save } = baseVersionFile('catalogue/defined-entries.json', 'scripts/definedEntries.ts')
const file = definedEntriesSchema.parse(stored)

// With no edition the maps give plain keys: a datasheet or `<book>/<datasheet>`, and `<Detachment>/<option>`.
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

save({ ...file, versions })
