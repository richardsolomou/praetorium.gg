import path from 'node:path'
import { z } from 'zod'
import { builtDetachments } from '../src/core/battle'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { commandSchema, frozenArmyRulesSchema } from '../src/core/commands'
import { boundedBytes } from '../src/server/boundedBody'
import { readCatalogueComposition } from '../src/server/catalogueComposition'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { vsDataSummariesSteps } from '../src/server/vsDataSummaries'
import { spacetimeDatabaseUrl } from '../src/server/spacetime'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { fieldedArmyVersion, frozenArmyRules } from '../src/shared/frozenArmyRules'
import { completeSteps } from '../src/shared/steps'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { requiredEnv } from './lib/requiredEnv'

/**
 * Freezes onto every army a battle fielded on a retired rules version what the battle reads of that version, so it
 * opens as played once the version's catalogue is gone. Run it on the last snapshot that still holds those versions;
 * an army already frozen is left alone, so it can run again. Prints counts per rules version only, and exits non-zero
 * while any army is on a rules version the snapshot doesn't know or lacks its catalogue.
 *
 *   pnpm exec tsx scripts/freezeBattleRules.ts <catalogue directory> <database>
 */
const [directory, database] = process.argv.slice(2)
if (process.argv.length !== 4 || !directory || !database) throw new Error('Usage: freezeBattleRules.ts <catalogue directory> <database>')
const url = requiredEnv('SPACETIME_URL')
const ownerToken = requiredEnv('SPACETIME_OWNER_TOKEN')
const operatorToken = requiredEnv('SPACETIME_OPERATOR_TOKEN')
const access: Record<string, string> = process.env.SPACETIME_ACCESS_CLIENT_ID
  ? {
      'CF-Access-Client-Id': process.env.SPACETIME_ACCESS_CLIENT_ID,
      'CF-Access-Client-Secret': requiredEnv('SPACETIME_ACCESS_CLIENT_SECRET'),
    }
  : {}
const endpoint = spacetimeDatabaseUrl({ url, database }, '/sql')

async function send(target: URL, body: string, token: string, contentType: string): Promise<unknown> {
  const response = await fetch(target, {
    method: 'POST',
    redirect: 'error',
    headers: { ...access, authorization: `Bearer ${token}`, 'content-type': contentType },
    body,
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error(`Battle freeze failed with HTTP ${response.status}`)
  return JSON.parse((await boundedBytes(response, 32_000_000, 'Battle freeze response exceeds 32 MB')).toString('utf8'))
}

const rows = async <Row extends z.ZodType>(sql: string, row: Row) =>
  z
    .array(z.object({ rows: z.array(row) }))
    .length(1)
    .parse(await send(endpoint, sql, ownerToken, 'text/plain'))[0]!.rows

const battleId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const composition = readCatalogueComposition(path.resolve(directory))
if (!composition) throw new Error(`No catalogue composition in ${directory}`)
// The rules versions that leave with this snapshot: every one retired, never the default the app serves.
const editionStatus = new Map(
  composition.editions.map(({ edition }) => [edition.id, edition.status === 'retired' && !edition.default ? 'retired' : 'served'] as const),
)
const defaultEdition = composition.editions.find(({ edition }) => edition.default)?.edition.id ?? 'current'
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
for (const [id] of await rows('SELECT id FROM battles', z.tuple([battleId]))) {
  let froze = false
  const commands = await rows(
    `SELECT seq, at, body FROM commands WHERE battleId = '${id}'`,
    z.tuple([z.number(), z.coerce.number(), z.string()]),
  )
  for (const [seq, at, body] of commands) {
    const parsed = commandSchema.safeParse(JSON.parse(body))
    if (!parsed.success || parsed.data.kind !== 'attach-roster') continue
    const { built, frozenRules } = parsed.data.roster
    if (!built) continue
    const version = fieldedArmyVersion(built, at, editionStatus)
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
    await editions.loadForRequest(fielded)
    const faction = editions.factionFor(fielded)
    const catalogue = editions.catalogueFor(fielded)
    const rules = editions.rulesFor(fielded)
    const data = catalogue && rules ? battleDetachmentData(catalogue, rules, fielded) : null
    if (!faction || !data) {
      count(edition, 'unresolved')
      continue
    }
    const detachments = builtDetachments(built).map((detachment) => detachment.name)
    const frozen = frozenArmyRulesSchema.parse(frozenArmyRules(faction, selectedBattleDetachmentData(data, detachments)))
    const answer = await send(
      new URL(`/v1/database/${database}/call/freeze_army_rules`, endpoint),
      JSON.stringify([id, seq, JSON.stringify(frozen)]),
      operatorToken,
      'application/json',
    )
    if (!z.object({ changed: z.boolean() }).parse(JSON.parse(z.string().parse(answer))).changed) continue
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
