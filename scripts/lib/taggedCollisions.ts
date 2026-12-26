import fs from 'node:fs'
import path from 'node:path'
import { vsDataConstructionSchema, vsDataDefinitions } from '../../src/core/vsDataConstruction'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { idsIn } from '../../src/shared/vsDataPoints'
import rawDatasheetNames from '../../catalogue/legacy-ids/datasheet-names.json' with { type: 'json' }

const frozenNames: Record<string, string[] | undefined> = rawDatasheetNames.names

/** Reads more than lists do (unit IDs no release defines), so it can only refuse a collision no list reads, never admit one. */
export function collisionVersions(directory: string) {
  const composition = readCatalogueComposition(directory)
  if (!composition) throw new Error(`${directory} has no catalogue composition`)
  return composition.editions.map((entry) => {
    const version = entry.base ? null : entry.edition.id
    if (!loadCatalogue(editionDirectory(directory, entry), entry.edition)) throw new Error(`${entry.edition.id} has no catalogue`)
    const file = path.join(directory, 'summaries', `${entry.summaries ?? entry.edition.id}.construction.json`)
    if (!fs.existsSync(file)) throw new Error(`${entry.edition.id} has no construction file`)
    const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))))
    return {
      version,
      name: (datasheet: string) => (frozenNames[`${version}~${datasheet}`] ?? frozenNames[datasheet])?.join(' '),
      current: (unit: string) => definitions.current(unit),
    }
  })
}

/**
 * Finds the keys where a `[Legends]` or `[Crucible]` datasheet reads as an untagged one's unit; a tag alone decides nothing,
 * since older versions' tags and flags disagree both ways. `unnamed` keys have no datasheet name, so the rule can't judge them.
 */
export function taggedCollisions(units: Readonly<Record<string, string>>, versions: ReturnType<typeof collisionVersions>) {
  const unnamed: string[] = []
  const collisions = versions.flatMap(({ version, name, current }) => {
    const read = [...idsIn(units, version)].flatMap(([key, unit]) => {
      const stored = version && units[`${version}~${key}`] !== undefined ? `${version}~${key}` : key
      const named = name(key.slice(key.indexOf('/') + 1))
      if (!named) unnamed.push(`${version ?? 'current'} ${stored}`)
      return named ? [{ version, key: stored, unit: current(unit), name: named, tagged: /\[(legends|crucible)\]/i.test(named) }] : []
    })
    const untagged = new Set(read.flatMap(({ tagged, unit }) => (tagged ? [] : [unit])))
    return read.filter(({ tagged, unit }) => tagged && untagged.has(unit))
  })
  return { collisions, unnamed }
}
