import path from 'node:path'
import { z } from 'zod'
import { builtDetachments } from '../src/core/battle'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { commandSchema, frozenArmyRulesSchema } from '../src/core/commands'
import { boundedBytes } from '../src/server/boundedBody'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import { spacetimeDatabaseUrl } from '../src/server/spacetime'
import { battleDetachmentData, selectedBattleDetachmentData } from '../src/shared/battleDetachmentData'
import { frozenArmyRules } from '../src/shared/frozenArmyRules'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { requiredEnv } from './lib/requiredEnv'

/**
 * Freezes onto every army a battle fielded on a retired rules version what the battle reads of that version, so it
 * opens as played once the version's catalogue is gone. Run it on the last snapshot that still holds those versions;
 * an army already frozen is left alone, so it can run again. Prints counts only.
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
const totals = { battles: 0, armies: 0, frozen: 0, alreadyFrozen: 0, unresolved: 0, stratagems: 0, summarized: 0 }
// The loaders alone, not the app, whose start sends reminders and notices from whatever database it is pointed at.
const snapshot = loadSnapshot(path.resolve(directory))
const editions = catalogueEditionLoaders(
  path.resolve(directory),
  () => snapshot.catalogue,
  () => snapshot.rules,
)
for (const [id] of await rows('SELECT id FROM battles', z.tuple([battleId]))) {
  let retired = false
  for (const [seq, body] of await rows(`SELECT seq, body FROM commands WHERE battleId = '${id}'`, z.tuple([z.number(), z.string()]))) {
    const parsed = commandSchema.safeParse(JSON.parse(body))
    if (!parsed.success || parsed.data.kind !== 'attach-roster') continue
    const { built, frozenRules } = parsed.data.roster
    // A list kept on its rules version names it in its catalogue ID; one on the current version does not.
    if (!built || catalogueEditionId(built.catalogueId) === null) continue
    retired = true
    totals.armies++
    if (frozenRules) {
      totals.alreadyFrozen++
      continue
    }
    await editions.loadForRequest(built.catalogueId)
    const faction = editions.factionFor(built.catalogueId)
    const catalogue = editions.catalogueFor(built.catalogueId)
    const rules = editions.rulesFor(built.catalogueId)
    const data = catalogue && rules ? battleDetachmentData(catalogue, rules, built.catalogueId) : null
    if (!faction || !data) {
      totals.unresolved++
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
    if (z.object({ changed: z.boolean() }).parse(JSON.parse(z.string().parse(answer))).changed) totals.frozen++
    totals.stratagems += frozen.stratagems.length
    totals.summarized += frozen.stratagems.filter((stratagem) => stratagem.vsDataId).length
  }
  if (retired) totals.battles++
}
console.log(
  `${totals.battles} battles on a retired rules version: ${totals.frozen} armies frozen, ${totals.alreadyFrozen} already frozen, ${totals.unresolved} whose catalogue this snapshot lacks, of ${totals.armies}; ${totals.summarized} of ${totals.stratagems} newly frozen Stratagems keep a summary`,
)
