import fs from 'node:fs'
import path from 'node:path'
import { targetOf } from '../../src/core/catalogue'
import { vsDataConstructionSchema, vsDataDefinitions } from '../../src/core/vsDataConstruction'
import { editionDirectory, readCatalogueComposition } from '../../src/server/catalogueComposition'
import { loadCatalogue } from '../../src/server/catalogueIndex'
import { idsIn } from '../../src/shared/vsDataPoints'
import rawDatasheetNames from '../../catalogue/legacy-ids/datasheet-names.json' with { type: 'json' }

const frozenNames: Record<string, string[] | undefined> = rawDatasheetNames.names

/**
 * Every rules version of a catalogue snapshot as `taggedCollisions` reads it: a datasheet's name from the version's
 * catalogue, else as `datasheet-names.json` froze it, and a unit ID through its release's replacements, as lists read it.
 * It reads more than lists do (custodes-11e through the release it folds into, though that gives it no roster, and unit
 * IDs no release defines), so it can only refuse a collision no list reads, never admit one.
 */
export function collisionVersions(directory: string) {
  const composition = readCatalogueComposition(directory)
  if (!composition) throw new Error(`${directory} has no catalogue composition`)
  return composition.editions.map((entry) => {
    const version = entry.base ? null : entry.edition.id
    const index = loadCatalogue(editionDirectory(directory, entry), entry.edition)?.index
    if (!index) throw new Error(`${entry.edition.id} has no catalogue`)
    const file = path.join(directory, 'summaries', `${entry.summaries ?? entry.edition.id}.construction.json`)
    if (!fs.existsSync(file)) throw new Error(`${entry.edition.id} has no construction file`)
    const definitions = vsDataDefinitions(vsDataConstructionSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))))
    return {
      version,
      // Not `nameOf`, which falls back to the ID: a datasheet named nowhere in the catalogue reads its frozen name.
      name: (datasheet: string) => {
        const definition = index.definitions.get(datasheet)
        return (
          (definition && (definition.name ?? targetOf(definition, index.definitions).name)) ??
          (frozenNames[`${version}~${datasheet}`] ?? frozenNames[datasheet])?.join(' ')
        )
      },
      current: (unit: string) => definitions.current(unit),
    }
  })
}

/**
 * The keys, as stored, through which a datasheet BSData names `[Legends]` or `[Crucible]` reads as the unit an untagged
 * datasheet of the same rules version reads as, under every key a list of the version reads (`idsIn`, a book's key
 * alike). A tag alone decides nothing more: in older rules versions BSData's tags and VS Data's flags disagree both
 * ways. `unnamed` lists the keys no datasheet of their version is named for, which the rule can't judge.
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
