import fs from 'node:fs'
import path from 'node:path'
import { vsPickIn } from '../src/core/vsPickUpgrade'
import type { RosterPick } from '../src/core/roster'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { vsDefinitionsOf, vsUnitIdOf } from '../src/shared/vsDataBuild'
import { vsShellIn, vsShellUnmapped } from '../src/shared/vsDataShell'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { savedLists, savedLoadouts } from './lib/vsDataRosterParity'

/**
 * What the options map's shell drops from players' VS Data picks, for the tree readers (the simulator, grades, datasheet
 * weapon counts): per list kind, rules version, book and entry, with model counts, the choices a pick lost when one choice
 * had no catalogue option (`vsShellSpreads` dropped the whole spread), those mapping each choice on its own restores, and
 * those that still can't map. Reads every saved list, fielded list, sealed entry and saved loadout of a production copy
 * (`scripts/fetchProductionCopy.ts`), each in its own rules version. Writes rows by IDs and names only, no list IDs.
 *
 *   pnpm exec tsx scripts/vsShellSpreadLoss.ts [catalogue directory] [list copy] [output]
 */
const directory = path.resolve(process.argv[2] ?? 'catalogue-data')
const listFile = path.resolve(process.argv[3] ?? 'data-dev/production-lists.ndjson.gz')
const output = path.resolve(process.argv[4] ?? 'data-dev/vs-shell-spread-loss.json')
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)

type Row = {
  kind: string
  edition: string
  book: string
  entryId: string
  unit: string
  picks: number
  models: number
  /** Picks that took a choice the map files beside one it doesn't, whose whole spread was dropped. */
  mixedPicks: number
  /** Each `option:choice` the tree lost, restored or still can't follow, by how many picks took it. */
  lostToday: Record<string, number>
  restored: Record<string, number>
  stillUnmapped: Record<string, number>
}
const rows = new Map<string, Row>()
const totals: Record<string, Record<string, number>> = {}
const add = (counts: Record<string, number>, key: string, n = 1) => (counts[key] = (counts[key] ?? 0) + n)

function measure(kind: string, catalogueId: string, picks: readonly RosterPick[]) {
  const loaded: LoadedCatalogue | null = editions.catalogueFor(catalogueId)
  const edition = loaded?.edition?.id ?? 'base'
  const total = (totals[`${kind} ${edition}`] ??= {})
  add(total, 'lists')
  const definitions = loaded && vsDefinitionsOf(loaded)
  if (!loaded || !definitions) return void add(total, 'lists not read')
  for (const pick of picks) {
    if (!pick.vs) continue
    add(total, 'VS picks')
    // A pick with its own catalogue choices (an imported one's) arms the tree with those, never the shell (`builtVsPick`).
    if (Object.keys(pick.choices ?? {}).length || Object.keys(pick.spreads ?? {}).length) {
      add(total, 'VS picks armed by their own choices')
      continue
    }
    const book = pick.catalogueId ?? catalogueId
    const unit = vsUnitIdOf(loaded, book, pick.entryId)
    const vs = unit ? vsPickIn(definitions, unit, pick.vs) : undefined
    if (!unit || !vs) {
      add(total, 'VS picks this VS Data does not hold')
      continue
    }
    const shell = vsShellIn(loaded, pick.entryId)
    if (!shell) {
      add(total, 'VS picks with no shell')
      continue
    }
    const taken = Object.entries(vs.options).flatMap(([option, choices]) =>
      Object.entries(choices).flatMap(([choice, count]) => (count > 0 ? [`${option}:${choice}`] : [])),
    )
    const unmapped = new Set(vsShellUnmapped(shell, vs.options).map(({ option, choice }) => `${option}:${choice}`))
    const key = `${kind}\t${edition}\t${book}\t${pick.entryId}`
    const row = (rows.get(key) ?? {
      kind,
      edition,
      book: loaded.index.catalogues.get(book)?.name ?? book,
      entryId: pick.entryId,
      unit: definitions.get('unit', unit)?.name ?? unit,
      picks: 0,
      models: 0,
      mixedPicks: 0,
      lostToday: {},
      restored: {},
      stillUnmapped: {},
    }) satisfies Row
    rows.set(key, row)
    row.picks++
    row.models += Object.values(vs.models).reduce((sum, n) => sum + n, 0)
    add(total, 'VS picks with a shell')
    if (!unmapped.size) continue
    const mapped = taken.filter((choice) => !unmapped.has(choice))
    for (const choice of unmapped) add(row.stillUnmapped, choice)
    if (!mapped.length) {
      // Nothing the map files was taken, so the tree followed none of the pick before and after alike.
      for (const choice of unmapped) add(row.lostToday, choice)
      add(total, 'VS picks taking only unmapped choices')
      continue
    }
    row.mixedPicks++
    add(total, 'VS picks losing their whole spread today')
    for (const choice of taken) add(row.lostToday, choice)
    for (const choice of mapped) add(row.restored, choice)
  }
}

for (const saved of await savedLists(listFile)) measure(saved.kind, saved.catalogueId, saved.picks)
for (const { catalogueId, picks } of await savedLoadouts(listFile)) measure('loadout', catalogueId, picks)

const affected = [...rows.values()]
  .filter((row) => Object.keys(row.stillUnmapped).length)
  .toSorted((a, b) => b.mixedPicks - a.mixedPicks || b.picks - a.picks)
fs.mkdirSync(path.dirname(output), { recursive: true })
fs.writeFileSync(output, JSON.stringify(affected, null, 1) + '\n', { mode: 0o600 })
console.log(Object.fromEntries(Object.entries(totals).toSorted(([a], [b]) => (a < b ? -1 : 1))))
console.log(
  `${affected.length} (kind, rules version, book, entry) rows with an unmapped choice; ` +
    `${affected.filter((row) => row.mixedPicks).length} lose a whole spread today; written to ${output}`,
)
