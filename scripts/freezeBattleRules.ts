import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { builtDetachments } from '../src/core/battle'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { currentBattleDetachmentIds } from '../src/core/retiredCatalogueIds'
import { commandSchema, frozenArmyRulesSchema } from '../src/core/commands'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { loadCatalogueHistory } from '../src/server/catalogueHistory'
import { catalogueRevision } from '../src/server/catalogueIndex'
import { catalogueLock } from '../src/server/catalogueSnapshot'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { callProduct } from '../src/server/product/dispatch'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { fieldedArmyVersion, frozenArmyRules } from '../src/shared/frozenArmyRules'
import { completeSteps } from '../src/shared/steps'
import { compositionBase, replacedRulesVersionIn, servedRevisionsIn } from './lib/battleFreeze'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { eq } from 'drizzle-orm'
import { connect, databaseUrl } from '../src/db/database'
import { battles, commands } from '../src/db/schema'

/**
 * Freezes onto every army a battle fielded on a retired rules version what the battle reads of that version, so it
 * opens as played once the version's catalogue is gone. Run it on the last snapshot that still holds those versions;
 * an army already frozen is left alone, so it can run again. Prints counts per rules version only, and exits non-zero
 * while any army is on a rules version the snapshot doesn't know or lacks its catalogue, or on a plain book ID priced on
 * a catalogue revision it can't place.
 *
 * Run it from a full checkout of the main-line commit production deploys, on production's live catalogue archive: an army
 * on a plain book ID is dated by its catalogue revision, which each pin in that history records with the base it served,
 * and which the archive's history ties to its pin for each refresh since (`servedRevisionsIn`).
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/freezeBattleRules.ts <catalogue directory>
 */
const [directory] = process.argv.slice(2)
if (process.argv.length !== 3 || !directory) throw new Error('Usage: DATABASE_URL=… freezeBattleRules.ts <catalogue directory>')
const database = connect(databaseUrl())

const composition = readCatalogueComposition(path.resolve(directory))
if (!composition) throw new Error(`No catalogue composition in ${directory}`)
// The rules versions that leave with this snapshot: every one retired, never the default the app serves.
const editionStatus = new Map(
  composition.editions.map(({ edition }) => [edition.id, edition.status === 'retired' && !edition.default ? 'retired' : 'served'] as const),
)
const defaultEdition = composition.editions.find(({ edition }) => edition.default)?.edition.id ?? 'current'
// The version the base replaced, and the revisions a server recorded before the release, a fallback for one no pin records.
const replaced = await replacedRulesVersionIn(database, composition.editions)
// Each pin's revision with the base it served, so an army on a plain book ID is dated by the catalogue it was priced on.
const root = path.join(import.meta.dirname, '..')
const checkoutBase = compositionBase(JSON.parse(fs.readFileSync(path.join(root, 'catalogue/composition.json'), 'utf8')))
const directoryBase = composition.editions.find(({ base }) => base)?.edition.id ?? null
// A base the snapshot doesn't hold reads as older than the one replaced, so a checkout ahead of the snapshot would misdate.
if (checkoutBase !== directoryBase)
  throw new Error(`The checkout's base is ${checkoutBase ?? 'unnamed'}, the catalogue directory's ${directoryBase ?? 'unnamed'}`)
// A branch's first-parent line skips the pins main merged in, so run only on a commit of main's own first-parent line.
const gitLines = (...args: string[]) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })
    .split('\n')
    .filter(Boolean)
if (!gitLines('rev-list', '--first-parent', 'origin/main').includes(gitLines('rev-parse', 'HEAD')[0] ?? ''))
  throw new Error("Run the freeze from a commit on origin/main's first-parent line: fetch it, then check out the deployed commit")
// A live catalogue's history holds the revisions it served before this one; an unchanged refresh records none.
const history = loadCatalogueHistory(path.resolve(directory)) ?? []
const served = servedRevisionsIn(
  root,
  history.map(({ revisions }) => revisions),
)
type Counts = { frozen: number; plainFrozen: number; alreadyFrozen: number; unresolved: number; current: number }
const byEdition = new Map<string, Counts>()
const count = (edition: string, key: keyof Counts) => {
  const counts = byEdition.get(edition) ?? { frozen: 0, plainFrozen: 0, alreadyFrozen: 0, unresolved: 0, current: 0 }
  counts[key]++
  byEdition.set(edition, counts)
}
const totals = { battles: 0, stratagems: 0, summarized: 0 }
// The catalogue revisions of armies on a plain book ID that neither a pin nor a server-timed record places.
const unplaced = new Set<string>()
// The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
const snapshot = loadSnapshot(path.resolve(directory))
// A directory built from no pin, such as a live catalogue, adds its own revision.
const directoryRevision = snapshot.catalogue.index.revision
if (!served.has(directoryRevision)) served.set(directoryRevision, directoryBase)
console.log(
  `catalogue directory ${path.resolve(directory)}: revision ${directoryRevision}, ${directoryRevision === catalogueRevision(catalogueLock.revisions) ? "this checkout's pin" : "not this checkout's pin"}; ${history.length} history entries; ${served.size} revisions placed`,
)
const editions = catalogueEditionLoaders(
  path.resolve(directory),
  () => snapshot.catalogue,
  () => snapshot.rules,
)
// Only the current version's summaries outlast the drop; a frozen card without one shows its name, cost and timing.
const lastingSummaries = completeSteps(vsDataSummariesSteps(path.resolve(directory), []))?.unitsIn(null).abilities ?? {}
for (const { id } of await database.select({ id: battles.id }).from(battles)) {
  let froze = false
  const log = await database.select({ seq: commands.seq, body: commands.body }).from(commands).where(eq(commands.battleId, id))
  for (const { seq, body } of log) {
    const parsed = commandSchema.safeParse(JSON.parse(body))
    if (!parsed.success || parsed.data.kind !== 'attach-roster') continue
    const { built, frozenRules } = parsed.data.roster
    if (!built) continue
    const version = fieldedArmyVersion(built, editionStatus, replaced, served)
    if (version.kind !== 'retired') {
      const named = catalogueEditionId(built.catalogueId)
      if (version.kind === 'unknown' && !named) unplaced.add(built.revision)
      count(named ?? defaultEdition, version.kind === 'current' ? 'current' : 'unresolved')
      continue
    }
    const fielded = version.catalogueId
    const edition = catalogueEditionId(fielded)!
    froze = true
    if (frozenRules) {
      count(edition, 'alreadyFrozen')
      continue
    }
    const faction = await editions.factionForRequest(fielded)
    const { catalogue, rules } = await editions.forRequest(fielded)
    const data = catalogue && rules ? battleDetachmentData(catalogue, rules, fielded) : null
    if (!faction || !data) {
      count(edition, 'unresolved')
      continue
    }
    const detachments = builtDetachments(built).map((detachment) => detachment.name)
    // The stored selections as every battle reader of the pool reads them, so each bought Detachment freezes its VS Data
    // record's Stratagems as the battle offered them.
    const { detachmentIds } = currentBattleDetachmentIds(built)
    const frozen = frozenArmyRulesSchema.parse(frozenArmyRules(faction, selectedBattleDetachmentData(data, detachments, detachmentIds)))
    const answer = await callProduct(database, () => {}, 'freeze_army_rules', [id, seq, JSON.stringify(frozen)])
    if (!z.object({ changed: z.boolean() }).parse(answer).changed) continue
    count(edition, catalogueEditionId(built.catalogueId) ? 'frozen' : 'plainFrozen')
    totals.stratagems += frozen.stratagems.length
    totals.summarized += frozen.stratagems.filter((stratagem) => stratagem.vsDataId && lastingSummaries[stratagem.vsDataId]).length
  }
  if (froze) totals.battles++
}
for (const [edition, counts] of [...byEdition].sort(([left], [right]) => left.localeCompare(right)))
  console.log(
    `${edition}: ${counts.frozen} frozen, ${counts.plainFrozen} frozen from a plain book ID, ${counts.alreadyFrozen} already frozen, ${counts.unresolved} unresolved, ${counts.current} left as current`,
  )
console.log(
  `${totals.battles} battles on a retired rules version; ${totals.summarized} of ${totals.stratagems} newly frozen Stratagems keep a summary after the drop`,
)
for (const revision of [...unplaced].sort()) console.log(`unplaced catalogue revision: ${revision}`)
// An army left unfrozen loses its rules when its version leaves, so the run fails rather than letting the drop go ahead.
if ([...byEdition.values()].some((counts) => counts.unresolved > 0)) process.exitCode = 1
await database.$client.end({ timeout: 5 })
