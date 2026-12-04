import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { legacyOptionsSchema, type LegacyOptions } from '../src/core/legacyIds'
import { editionDirectory, readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { optionLoadouts, type Ruling, stillConfirmed } from './lib/optionLoadouts'
import { vsOfferCoverage } from './lib/vsOfferCoverage'

/**
 * The loadout gate for `catalogue/legacy-ids/options.json`, report-only (`optionLoadouts` says how a key is read):
 * prints the mapped keys whose VS Data reading differs from BSData's gear, with both loadouts, and the keys whose
 * option or choice passes a group a pick must make among several options that names no default, which the builder
 * fills with its first, so the reading stands for a guess, unless `options-confirmed.json` records it confirmed and
 * `stillConfirmed` holds, and the recorded confirmations whose key is no longer mapped or unsure. It also reads each
 * mapped `base` for BSData's first fielding at every size and prints the bases that differ, unless `RULED` keeps the
 * difference. Last, it counts the release's option choices a VS pick can take on some pick VS Data's checker accepts,
 * and that `vsUnitChoices` offers on that pick (`vsOfferCoverage`), not that a player reaches that pick through the
 * builder's edits, with the number of choices each unit can't take, isn't offered or wasn't searched to the end
 * (unknown), in ID order, so two pins' reports compare line by line.
 *
 *   pnpm exec tsx scripts/checkOptionLoadouts.ts [catalogue directory] [options file] [confirmations file]
 */
const directory = path.resolve(process.argv[2] ?? 'catalogue-data')
const file = path.resolve(process.argv[3] ?? 'catalogue/legacy-ids/options.json')
const entries: LegacyOptions = legacyOptionsSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).units
const confirmationsFile = path.resolve(process.argv[4] ?? 'catalogue/legacy-ids/options-confirmed.json')
const confirmations = z
  .object({
    format: z.literal('praetorium.legacy-options-confirmed.v1'),
    units: z.record(z.string(), z.record(z.string(), z.record(z.string(), z.string()))),
  })
  .parse(JSON.parse(fs.readFileSync(confirmationsFile, 'utf8'))).units
const sorted = (keys: string[]) => keys.every((key, i) => i === 0 || keys[i - 1]! < key)
for (const [mapKey, keys] of [['', confirmations], ...Object.entries(confirmations)] as const)
  if (!sorted(Object.keys(keys))) throw new Error(`${confirmationsFile}: ${mapKey || 'units'} is not sorted by key`)
const edition = readCatalogueComposition(directory)?.editions.find((candidate) => candidate.base)
if (!edition) throw new Error(`${directory} has no base edition`)
const loaded = loadCatalogue(editionDirectory(directory, edition), edition.edition)
if (!loaded) throw new Error(`${edition.edition.id} has no catalogue`)
const definitions = vsDefinitionsOf(loaded)
if (!definitions) throw new Error(`${edition.edition.id} has no VS Data definitions`)
const { read, unsure, confirm, readBase } = optionLoadouts(loaded.index, definitions)

/** Base differences where VS Data is right and BSData wrong, each with the card that shows it (build and names only). */
const RULED: Ruling[] = []

const tally = { match: 0, fielded: 0, unread: 0, differs: 0, copies: 0 }
const bases = { match: 0, unread: 0, differs: 0, ruled: 0 }
const differingBases: string[] = []
const differing: string[] = []
const guessed: string[] = []
let confirmed = 0
const stale = new Set(Object.entries(confirmations).flatMap(([mapKey, keys]) => Object.keys(keys).map((key) => `${mapKey}\t${key}`)))
for (const [mapKey, entry] of Object.entries(entries)) {
  if (mapKey.includes('~')) continue
  if (entry.base !== 'unmatched') {
    const reading = readBase(entry, mapKey, RULED)
    bases[reading.status]++
    if (reading.status === 'differs')
      differingBases.push(
        [
          reading.status,
          entry.unit,
          mapKey,
          `${reading.size} models`,
          reading.detail,
          `VS Data: ${reading.vs}`,
          `BSData: ${reading.bsdata}`,
        ].join('\t'),
      )
  }
  for (const [key, translation] of Object.entries(entry.choices)) {
    if (!('options' in translation)) continue
    if (unsure(key)) {
      const recorded = confirmations[mapKey]?.[key]
      stale.delete(`${mapKey}\t${key}`)
      const { reading, firstFills } = recorded ? confirm(entry, mapKey, key) : { reading: { status: 'unread' as const }, firstFills: {} }
      if (stillConfirmed(recorded, reading, firstFills)) confirmed++
      else guessed.push([entry.unit, mapKey, key, ...(recorded ? ['recorded, but no longer confirmed'] : [])].join('\t'))
    }
    const reading = read(entry, mapKey, key)
    tally[reading.status]++
    if (reading.status === 'copies')
      differing.push(
        [
          'copies',
          entry.unit,
          mapKey,
          key,
          `${reading.size} models`,
          'a single pick on an entry of several copies, which the reader applies once',
        ].join('\t'),
      )
    else if (reading.status === 'differs')
      differing.push(
        [reading.status, entry.unit, mapKey, key, `${reading.size} models`, `VS Data: ${reading.vs}`, `BSData: ${reading.bsdata}`].join(
          '\t',
        ),
      )
  }
}
const checked = tally.match + tally.fielded + tally.unread + tally.differs + tally.copies
console.log(
  `${checked} mapped keys: ${tally.match} matching, ${tally.fielded} the fielding's own option (read with the base), ${tally.unread} unread, ${tally.differs} differing, ${tally.copies} a single pick the reader applies once for several copies`,
)
for (const line of differing) console.log(line)
console.log(
  `${bases.match + bases.unread + bases.differs + bases.ruled} mapped bases: ${bases.match} matching at every size, ${bases.unread} unread, ${bases.differs} differing, ${bases.ruled} ruled`,
)
for (const line of differingBases) console.log(line)
console.log(`${guessed.length} unsure, passing a required group with no default (${confirmed} more confirmed)`)
for (const line of guessed) console.log(line)
console.log(`${stale.size} confirmations for keys no longer mapped or unsure`)
for (const line of stale) console.log(line)
const coverage = vsOfferCoverage(definitions)
console.log(
  'Option choices takeable on some pick VS Data accepts and offered by vsUnitChoices on it (not proof a player reaches that pick through builder edits):',
)
console.log(
  `${coverage.choices} option choices on ${coverage.units} units: ${coverage.takeable} takeable, ${coverage.offered} of them offered, ${coverage.untakeable.length} not takeable from a first fielding's model mix, ${coverage.unknown.length} unknown (search cut short), ${coverage.unoffered.length} takeable but not offered`,
)
const perUnit = (keys: readonly string[]) => {
  const counts = new Map<string, number>()
  for (const key of keys) {
    const option = key.slice(0, key.indexOf(' '))
    const unit = definitions.get('roster-option', option)?.data.unit ?? option
    counts.set(unit, (counts.get(unit) ?? 0) + 1)
  }
  return [...counts]
}
for (const [unit, count] of perUnit(coverage.untakeable)) console.log(`not takeable\t${unit}\t${count}`)
for (const [unit, count] of perUnit(coverage.unknown)) console.log(`unknown\t${unit}\t${count}`)
for (const [unit, count] of perUnit(coverage.unoffered)) console.log(`not offered\t${unit}\t${count}`)
