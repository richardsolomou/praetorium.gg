import path from 'node:path'
import { parseArgs } from 'node:util'
import { currentCatalogueFamilyId } from '../src/core/retiredCatalogueIds'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import type { ImportNames } from '../src/shared/importNames'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { savedLists } from './lib/vsDataRosterParity'

/**
 * How the saved picks the current rules version cannot build would be named once it is the only one loaded: for every
 * list a production copy holds (saved rosters with their variants and archived lists, battles and sealed entries), each
 * pick the current catalogue leaves unbuilt or unoffered, sorted by where the price's name for it comes from (#2742's
 * order): the catalogue, the frozen names of the rules version the pick says it was saved in, the base names, the loaded
 * version's, earlier versions' that all agree, or none, leaving "A retired unit". Prints counts and the datasheets that
 * cause most of them, by ID; it writes nothing and prints no list, player or roster ID.
 *
 *   pnpm exec tsx scripts/measureRetiredNames.ts [catalogue directory] <production copy>
 */
const { positionals } = parseArgs({ allowPositionals: true })
const [directoryArgument, copyArgument] = positionals.length > 1 ? positionals : ['catalogue-data', positionals[0]]
if (!copyArgument) throw new Error('Usage: measureRetiredNames.ts [catalogue directory] <production copy>')
const directory = path.resolve(directoryArgument)
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)

const UNAVAILABLE = 'this saved datasheet is no longer available; choose a current unit'

type Source =
  | 'catalogue'
  | 'saved version'
  | 'base'
  | 'loaded version'
  | 'agreeing earlier versions'
  | 'retired: earlier versions disagree'
  | 'retired: no frozen name'

/** Where #2742's `savedDatasheetName` takes an unbuilt datasheet's name from, in its order. */
function nameSource(
  loaded: LoadedCatalogue,
  names: ImportNames['datasheetNames'] | undefined,
  entryId: string,
  rulesVersion?: string,
): Source {
  if (loaded.index.definitions.get(entryId)?.name) return 'catalogue'
  if (rulesVersion) {
    if (names?.get(`${rulesVersion}~${entryId}`)?.length) return 'saved version'
    if (names?.get(entryId)?.length) return 'base'
  } else {
    if (loaded.edition && names?.get(`${loaded.edition.id}~${entryId}`)?.length) return 'loaded version'
    if (names?.get(entryId)?.length) return 'base'
  }
  const named = new Set(
    [...(names ?? [])].flatMap(([id, spelled]) => (id.endsWith(`~${entryId}`) && spelled.length ? [spelled.at(-1)!] : [])),
  )
  return named.size === 1 ? 'agreeing earlier versions' : named.size ? 'retired: earlier versions disagree' : 'retired: no frozen name'
}

const counts = new Map<string, number>()
const count = (label: string, by = 1) => counts.set(label, (counts.get(label) ?? 0) + by)
const causes = new Map<string, { picks: number; lists: Set<string>; sources: Map<Source, number> }>()

for (const saved of await savedLists(path.resolve(copyArgument))) {
  count(`lists: ${saved.kind}`)
  // Once only the current rules version loads, every list is read on its book's current catalogue.
  const current = currentCatalogueFamilyId(saved.catalogueId)
  const loaded = editions.catalogueFor(current)
  const currentRules = editions.rulesFor(current)
  if (!loaded) {
    count(`lists with no current catalogue for their book: ${saved.kind}`)
    continue
  }
  let price = null
  try {
    price = calculateRosterPrice(savedRosterPriceInput({ ...saved, catalogueId: current }), loaded, currentRules)
  } catch {
    price = null
  }
  if (!price) {
    count(`lists the current rules cannot price: ${saved.kind}`)
    continue
  }
  const built = new Set(price.units.map((unit) => unit.key))
  const unoffered = new Set(price.errors.filter((error) => error.message === UNAVAILABLE).map((error) => error.entryId))
  // A list on a retired rules version names it in its book ID; a current one names none.
  const retiredList = saved.catalogueId.includes('~')
  const names = currentRules?.importNames?.datasheetNames
  let affected = false
  saved.picks.forEach((pick, index) => {
    if (built.has(index) && !unoffered.has(pick.entryId)) return
    affected = true
    const source = nameSource(loaded, names, pick.entryId, pick.rulesVersion)
    count(`picks: ${saved.kind}: ${source}`)
    count(`picks: ${source}`)
    // The converter keeps an unbuilt pick exactly as stored, so a catalogue pick from a retired list names no version.
    if (retiredList && !pick.rulesVersion) count('picks from a retired-version list that name no rules version')
    const cause = causes.get(pick.entryId) ?? { picks: 0, lists: new Set<string>(), sources: new Map<Source, number>() }
    cause.picks += 1
    cause.lists.add(`${saved.kind}:${saved.id}`)
    cause.sources.set(source, (cause.sources.get(source) ?? 0) + 1)
    causes.set(pick.entryId, cause)
  })
  if (affected) count(`lists with an unbuilt pick: ${saved.kind}`)
}

const top = [...causes]
  .toSorted(([, left], [, right]) => right.picks - left.picks)
  .slice(0, 25)
  .map(([entryId, { picks, lists, sources }]) => ({ entryId, picks, lists: lists.size, sources: Object.fromEntries(sources) }))
console.log(
  JSON.stringify(
    { counts: Object.fromEntries([...counts].toSorted(([left], [right]) => left.localeCompare(right))), datasheets: causes.size, top },
    null,
    2,
  ),
)
