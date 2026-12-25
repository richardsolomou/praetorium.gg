/**
 * Keeps the base rules version's entry in `src/shared/vsNativeUnits.json`, the units the builder adds as VS picks. A device
 * refuses an offline download of a released base the file doesn't name (`OutdatedDownload`), so a new MFM base needs its entry
 * in the release that makes it the base. A new entry takes every unit the release holds available, fielded and exact; an
 * existing one only loses units the release no longer offers.
 *
 *   pnpm exec tsx scripts/vsNativeUnits.ts --write|--check [--catalogue catalogue-data]
 */
import { baseVersionFile } from './lib/baseVersionFile'

const { rulesVersion, definitions, held: stored, save } = baseVersionFile('src/shared/vsNativeUnits.json', 'scripts/vsNativeUnits.ts')
const native = stored as Record<string, string[]>

const offered = new Set(
  definitions
    .all('unit')
    .filter((unit) => !definitions.unavailable.has(unit.id) && definitions.modelsOf(unit.id).length > 0 && unit.data.exact !== false)
    .map((unit) => unit.id),
)

const held = native[rulesVersion]
const units = (held ?? [...offered]).filter((unit) => offered.has(unit)).toSorted()

const dropped = (held ?? []).filter((unit) => !offered.has(unit))
const left = [...offered].filter((unit) => !units.includes(unit))
console.log(
  `${rulesVersion}: ${units.length} of the ${offered.size} units its release offers` +
    (held ? `, kept from the file` : `, new to the file`) +
    (dropped.length ? `; ${dropped.length} no longer offered: ${dropped.join(', ')}` : '') +
    (held && left.length ? `; ${left.length} offered units stay off it` : ''),
)

save({ ...native, [rulesVersion]: units })
