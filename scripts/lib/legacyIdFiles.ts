import fs from 'node:fs'
import path from 'node:path'
import { legacyIdsSchema } from '../../src/core/legacyIds'

const folder = path.join(import.meta.dirname, '../../catalogue/legacy-ids')
const byKey = <Value>(record: Record<string, Value>) =>
  Object.fromEntries(Object.entries(record).toSorted(([left], [right]) => (left < right ? -1 : 1)))

/**
 * Adds IDs to a frozen map in `catalogue/legacy-ids/` and writes it, keeping the allegiances it holds and refusing to move
 * an ID it already holds.
 */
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
  const allegiances = frozen.allegiances ?? {}
  // A rules version's own key reads its bare ID where it holds none of its own.
  for (const id of Object.keys(allegiances))
    if (frozen.ids[id] === undefined && frozen.ids[id.slice(id.indexOf('~') + 1)] === undefined)
      throw new Error(`${section}: ${id} has an allegiance but no ID`)
  const written = {
    ...frozen,
    ids: byKey(frozen.ids),
    ...(Object.keys(allegiances).length ? { allegiances: byKey(allegiances) } : {}),
  }
  fs.writeFileSync(file, `${JSON.stringify(written, null, 2)}\n`)
  console.log(`${Object.keys(written.ids).length} ${section} IDs frozen`)
}
