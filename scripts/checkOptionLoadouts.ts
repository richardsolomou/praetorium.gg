import fs from 'node:fs'
import path from 'node:path'
import { type CatalogueIndex, type Definition, definitionAndTarget, resolve } from '../src/core/catalogue'
import { childrenOf, requiredCount } from '../src/core/definitions'
import { legacyOptionSelections, legacyOptionsSchema, type LegacyOptions } from '../src/core/legacyIds'
import { buildUnit, type CatalogueUnit } from '../src/core/roster'
import { wargearOf } from '../src/core/wargear'
import { editionDirectory, readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogue } from '../src/server/catalogueIndex'
import { vsModels } from '../src/shared/importedVsPicks'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { datasheetOf } from '../src/shared/vsDataPoints'
import { vsKnownWargear, vsSpelling, vsWargear } from '../src/shared/wargearSpellings'
import type { VsDataDefinitions } from '../src/core/vsDataConstruction'

/**
 * The loadout gate for `catalogue/legacy-ids/options.json`, report-only: a mapped key whose choice is in its datasheet's
 * first fielding passes, as the reader counts its spreads from there; any other is read through the map for a BSData pick
 * that takes it, its choice opened by the option above it, and the VS Data wargear that reading gives is compared with
 * BSData's for the same pick, through the reviewed spellings. Prints each key that differs, with both loadouts; a pick
 * the map leaves unread falls back to the catalogue, so it passes. A key is also reported as unsure where taking its
 * option, or reaching its choice, passes a group a pick must make (at least one) that names no default: the builder
 * fills it with whichever option comes first, so the reading stands for a guess.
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
const { index } = loaded

type Bag = Map<string, number>
const add = (bag: Bag, name: string, n: number) => {
  const total = (bag.get(name) ?? 0) + n
  if (total) bag.set(name, total)
  else bag.delete(name)
}
const written = (bag: Bag) =>
  [...bag]
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, n]) => `${n}x ${name}`)
    .join(', ')

function bsdataBag(built: CatalogueUnit, known: ReadonlySet<string>, catalogue: CatalogueIndex) {
  const bag: Bag = new Map()
  for (const { name, count } of wargearOf(built.selection, catalogue)) add(bag, vsSpelling(name, known), count)
  return bag
}

function vsBag(vs: VsDataDefinitions, unit: string, models: Record<string, number>, selections: Record<string, Record<string, number>>) {
  const options: Record<string, Record<string, number>> = {}
  for (const part of [vs.get('unit', unit)?.data.defaults ?? {}, selections])
    for (const [option, chosen] of Object.entries(part))
      for (const [wargear, n] of Object.entries(chosen)) (options[option] ??= {})[wargear] = (options[option]?.[wargear] ?? 0) + n
  const bag: Bag = new Map()
  for (const [name, n] of vsWargear(vs, { unit, models, options })) add(bag, name, n)
  return bag
}

/** A group a pick must make among several options that names no default, which the builder fills with the first. */
const guessing = (definition: Definition) =>
  resolve(definition, index).type === undefined &&
  requiredCount(definition, index) >= 1 &&
  childrenOf(definition, index).length > 1 &&
  !definitionAndTarget(definition, index).some((held) => 'defaultSelectionEntryId' in held && held.defaultSelectionEntryId)
/** Whether an entry holds such a group, at any depth. */
const holdsGuess = (definition: Definition, depth = 0): boolean =>
  depth < 4 && childrenOf(definition, index).some(({ definition: child }) => guessing(child) || holdsGuess(child, depth + 1))

let checked = 0
const unsure: string[] = []
let first = 0
let unread = 0
const failing: string[] = []
for (const [mapKey, entry] of Object.entries(entries)) {
  if (mapKey.includes('~')) continue
  const entryId = datasheetOf(mapKey)
  for (const [key, translation] of Object.entries(entry.choices)) {
    if (!('options' in translation) || !Object.keys(translation.options).length) continue
    const option = index.definitions.get(key.slice(key.lastIndexOf('|') + 1))
    const above = key
      .slice(0, key.lastIndexOf('|'))
      .split('/')
      .slice(0, -1)
      .flatMap((id) => index.definitions.get(id) ?? [])
    if ((option && holdsGuess(option)) || above.some(guessing)) unsure.push([entry.unit, mapKey, key].join('\t'))
  }
  if (entry.base === 'unmatched') continue
  const base = index.definitions.has(entryId) ? buildUnit(entryId, index) : null
  if (!base) continue
  const firstKeys = new Set(base.choices.map((choice) => choice.key))
  const known = vsKnownWargear(definitions, entry.unit)
  for (const [key, translation] of Object.entries(entry.choices)) {
    if (!('options' in translation)) continue
    checked++
    const choiceKey = key.slice(0, key.lastIndexOf('|'))
    const optionId = key.slice(key.lastIndexOf('|') + 1)
    if (firstKeys.has(choiceKey)) {
      first++
      continue
    }
    // The pick that opens the choice: the first fielding's option whose path the choice lies under.
    const opener = base.choices
      .flatMap((choice) => choice.options.map((option) => ({ choice, option })))
      .find(({ choice, option }) => choiceKey.startsWith(`${choice.key}/${option.id}/`))
    const choices: Record<string, string> = opener ? { [opener.choice.key]: opener.option.id } : {}
    const opened = opener ? buildUnit(entryId, index, undefined, choices) : null
    const choice = opened?.choices.find((candidate) => candidate.key === choiceKey)
    if (!opened || !choice) {
      unread++
      continue
    }
    const spreads: Record<string, Record<string, number>> = {}
    if (choice.room === 1) choices[choiceKey] = optionId
    else {
      const counts = Object.fromEntries(choice.options.map(({ id, count }) => [id, count]))
      const held = Object.values(counts).reduce((total, n) => total + n, 0)
      const given = held >= choice.room ? choice.options.find(({ id, count }) => id !== optionId && count > 0) : undefined
      if (given) counts[given.id]!--
      counts[optionId] = (counts[optionId] ?? 0) + 1
      spreads[choiceKey] = counts
    }
    const pick = buildUnit(entryId, index, undefined, choices, Object.keys(spreads).length ? { spreads } : undefined)
    const read =
      pick &&
      legacyOptionSelections(
        entry,
        { choices, spreads },
        (group, option) => base.choices.find((held) => held.key === group)?.options.find((held) => held.id === option)?.count ?? 0,
      )
    // VS Data fields the unit at the pick's size, as the importer counts its models.
    const models = pick && vsModels(definitions, entry.unit, new Map(), pick.size.models)
    if (!pick || !read || !models) {
      unread++
      continue
    }
    const bsdata = bsdataBag(pick, known, index)
    const vs = vsBag(definitions, entry.unit, models, read.selections)
    if (written(bsdata) !== written(vs))
      failing.push([entry.unit, mapKey, key, `VS Data: ${written(vs)}`, `BSData: ${written(bsdata)}`].join('\t'))
  }
}
console.log(
  `${checked} mapped keys: ${first} in the first fielding, ${checked - first - unread - failing.length} opened and matching, ${unread} opened and unread, ${failing.length} differing`,
)
for (const line of failing) console.log(line)
console.log(`${unsure.length} unsure, passing a required group with no default`)
for (const line of unsure) console.log(line)
