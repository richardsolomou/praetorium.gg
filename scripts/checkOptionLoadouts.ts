import fs from 'node:fs'
import path from 'node:path'
import { legacyOptionsSchema, type LegacyOptions } from '../src/core/legacyIds'
import { editionDirectory, readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { optionLoadouts } from './lib/optionLoadouts'

/**
 * The loadout gate for `catalogue/legacy-ids/options.json`, report-only (`optionLoadouts` says how a key is read):
 * prints the mapped keys whose VS Data reading differs from BSData's gear, with both loadouts, and the keys whose
 * option or choice passes a group a pick must make among several options that names no default, which the builder
 * fills with its first, so the reading stands for a guess.
 *
 *   pnpm exec tsx scripts/checkOptionLoadouts.ts [catalogue directory] [options file]
 */
const directory = path.resolve(process.argv[2] ?? 'catalogue-data')
const file = path.resolve(process.argv[3] ?? 'catalogue/legacy-ids/options.json')
const entries: LegacyOptions = legacyOptionsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).units
const edition = readCatalogueComposition(directory).editions.find((candidate) => candidate.base)!
const loaded = loadCatalogue(editionDirectory(directory, edition), edition.edition)
if (!loaded) throw new Error(`${edition.edition.id} has no catalogue`)
const definitions = vsDefinitionsOf(loaded)
if (!definitions) throw new Error(`${edition.edition.id} has no VS Data definitions`)
const { read, unsure } = optionLoadouts(loaded.index, definitions)

const tally = { first: 0, match: 0, unread: 0, differs: 0, 'core-count': 0 }
const differing: string[] = []
const guessed: string[] = []
for (const [mapKey, entry] of Object.entries(entries)) {
  if (mapKey.includes('~')) continue
  for (const [key, translation] of Object.entries(entry.choices)) {
    if (!('options' in translation)) continue
    if (Object.keys(translation.options).length && unsure(key)) guessed.push([entry.unit, mapKey, key].join('\t'))
    if (entry.base === 'unmatched') continue
    const reading = read(entry, mapKey, key)
    tally[reading.status]++
    if (reading.status === 'differs' || reading.status === 'core-count')
      differing.push([reading.status, entry.unit, mapKey, key, `VS Data: ${reading.vs}`, `BSData: ${reading.bsdata}`].join('\t'))
  }
}
const checked = tally.first + tally.match + tally.unread + tally.differs + tally['core-count']
console.log(
  `${checked} mapped keys: ${tally.first} in the first fielding, ${tally.match} opened and matching, ${tally.unread} opened and unread, ${tally.differs} differing, ${tally['core-count']} differing only by the core's collective count`,
)
for (const line of differing) console.log(line)
console.log(`${guessed.length} unsure, passing a required group with no default`)
for (const line of guessed) console.log(line)
