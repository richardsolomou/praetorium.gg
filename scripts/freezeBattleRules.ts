import path from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { builtDetachments } from '../src/core/battle'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { currentBattleDetachmentIds } from '../src/core/retiredCatalogueIds'
import { commandSchema, frozenArmyRulesSchema } from '../src/core/commands'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { callProduct } from '../src/server/product/dispatch'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { fieldedArmyVersion, frozenArmyRules } from '../src/shared/frozenArmyRules'
import { completeSteps } from '../src/shared/steps'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { eq } from 'drizzle-orm'
import { connect, databaseUrl } from '../src/db/database'
import { battles, commands } from '../src/db/schema'

/**
 * Freezes onto every army a battle fielded on a retired rules version what the battle reads of that version, so it
 * opens as played once the version's catalogue is gone. Run it on the last snapshot that still holds those versions;
 * an army already frozen is left alone, so it can run again. Prints counts per rules version only, and exits non-zero
 * while any army is on a rules version the snapshot doesn't know or lacks its catalogue. Once a new base replaced a
 * version, `--base-live-at` takes when the deploy that serves it finished (milliseconds since the epoch): an army on a
 * plain book ID fielded before then, on any catalogue but this snapshot's, played the version it replaced. Run it on the
 * snapshot that deploy serves, before another catalogue is published.
 *
 *   DATABASE_URL=… pnpm exec tsx scripts/freezeBattleRules.ts <catalogue directory> [--base-live-at <ms>]
 */
const usage = 'Usage: DATABASE_URL=… freezeBattleRules.ts <catalogue directory> [--base-live-at <ms>]'
const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'base-live-at': { type: 'string' } } })
const [directory] = positionals
if (positionals.length !== 1 || !directory) throw new Error(usage)
const database = connect(databaseUrl())

const composition = readCatalogueComposition(path.resolve(directory))
if (!composition) throw new Error(`No catalogue composition in ${directory}`)
// The rules versions that leave with this snapshot: every one retired, never the default the app serves.
const editionStatus = new Map(
  composition.editions.map(({ edition }) => [edition.id, edition.status === 'retired' && !edition.default ? 'retired' : 'served'] as const),
)
const defaultEdition = composition.editions.find(({ edition }) => edition.default)?.edition.id ?? 'current'
// The version the base replaced: retired as the base was released, so an army on a plain book ID before then played it.
const baseReleased = composition.editions.find((entry) => entry.base)?.edition.releases.find(({ status }) => status === 'released')?.at
const replacedEdition = composition.editions.find(
  ({ edition }) => edition.status === 'retired' && baseReleased !== undefined && edition.releases.at(-1)?.at === baseReleased,
)?.edition
const baseLiveAt = values['base-live-at'] === undefined ? undefined : Number(values['base-live-at'])
// The release time is set at merge, before the deploy serves the new base, so only the deploy's end bounds the old one.
if (replacedEdition && !(baseLiveAt !== undefined && Number.isSafeInteger(baseLiveAt) && baseLiveAt >= baseReleased!))
  throw new Error(`${usage}: ${replacedEdition.id} was replaced, so pass when the deploy serving the new base finished`)
type Counts = { frozen: number; plainFrozen: number; alreadyFrozen: number; unresolved: number; current: number }
const byEdition = new Map<string, Counts>()
const count = (edition: string, key: keyof Counts) => {
  const counts = byEdition.get(edition) ?? { frozen: 0, plainFrozen: 0, alreadyFrozen: 0, unresolved: 0, current: 0 }
  counts[key]++
  byEdition.set(edition, counts)
}
const totals = { battles: 0, stratagems: 0, summarized: 0 }
// The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
const snapshot = loadSnapshot(path.resolve(directory))
const editions = catalogueEditionLoaders(
  path.resolve(directory),
  () => snapshot.catalogue,
  () => snapshot.rules,
)
// Only the current version's summaries outlast the drop; a frozen card without one shows its name, cost and timing.
const lastingSummaries = completeSteps(vsDataSummariesSteps(path.resolve(directory), []))?.unitsIn(null).abilities ?? {}
for (const { id } of await database.select({ id: battles.id }).from(battles)) {
  let froze = false
  const log = await database
    .select({ seq: commands.seq, at: commands.at, body: commands.body })
    .from(commands)
    .where(eq(commands.battleId, id))
  for (const { seq, at: storedAt, body } of log) {
    const at = Number(storedAt)
    const parsed = commandSchema.safeParse(JSON.parse(body))
    if (!parsed.success || parsed.data.kind !== 'attach-roster') continue
    const { built, frozenRules } = parsed.data.roster
    if (!built) continue
    // The new base's revision as this snapshot's servers price the book, which an army they fielded records.
    const replaced = replacedEdition && {
      edition: replacedEdition.id,
      until: baseLiveAt!,
      revision: (await editions.forRequest(built.catalogueId)).catalogue?.index.revision ?? '',
    }
    const version = fieldedArmyVersion(built, at, editionStatus, replaced)
    if (version.kind !== 'retired') {
      const named = catalogueEditionId(built.catalogueId) ?? defaultEdition
      count(named, version.kind === 'current' ? 'current' : 'unresolved')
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
// An army left unfrozen loses its rules when its version leaves, so the run fails rather than letting the drop go ahead.
if ([...byEdition.values()].some((counts) => counts.unresolved > 0)) process.exitCode = 1
await database.$client.end({ timeout: 5 })
