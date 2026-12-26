import fs from 'node:fs'
import path from 'node:path'
import { legacyIdsSchema } from '../../src/core/legacyIds'

const folder = path.join(import.meta.dirname, '../../catalogue/legacy-ids')
const byKey = (record: Record<string, string>) =>
  Object.fromEntries(Object.entries(record).toSorted(([left], [right]) => (left < right ? -1 : 1)))

/** Refuses to move an ID the map already holds. */
export function freezeLegacyIds(section: string, found: Iterable<readonly [string, string]>) {
  const file = path.join(folder, `${section}.json`)
  const frozen = legacyIdsSchema.parse(
    fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { format: 'praetorium.legacy-ids.v1', ids: {} },
  )
  for (const [id, current] of found) {
    const held = frozen.ids[id]
    if (held !== undefined && held !== current) throw new Error(`${section}: ${id} is frozen as ${held}; this run names it ${current}`)
    frozen.ids[id] = current
  }
  const written = { ...frozen, ids: byKey(frozen.ids) }
  fs.writeFileSync(file, `${JSON.stringify(written, null, 2)}\n`)
  console.log(`${Object.keys(written.ids).length} ${section} IDs frozen`)
}
