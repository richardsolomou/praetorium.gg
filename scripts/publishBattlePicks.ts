import { hash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { battlePicksKey, battlePicksSchema, savedPicksPinSchema } from '../src/core/savedPicks'
import { canonicalJson } from '../src/core/text'
import { objectsIn, privateR2Client } from '../src/server/r2Client'
import { BATTLE_PICKS_RUN, battlePicksRunSchema } from './lib/savedPicksRun'

/**
 * Publishes one set of a battle translator run (`scripts/translateBattlePicks.ts`) beside the published battle
 * translations: strict, or with `--accept` naming exactly the changes the run accepted. Every army published before keeps
 * its translation while the run reads it as the publish did, since a battle's log never changes and players have read
 * it, and the run adds the armies it newly kept. One a catalogue update reads otherwise (a retired ID) is no longer
 * served its old translation (`servedBattleLog`), so the run's, gated against today's read, replaces it. They go to the players' private bucket as `battle-picks/<sha256>.json`, or to a local stack's object store
 * (`PRAETORIUM_LOCAL_DEV`, `LOCAL_OBJECT_DIR`), and `src/shared/battlePicks.pin.json` pins them with the run's `copiedAt`.
 *
 *   pnpm exec tsx scripts/publishBattlePicks.ts [battle translator run] [--accept <check or field>]...
 */
const { values, positionals } = parseArgs({ options: { accept: { type: 'string', multiple: true } }, allowPositionals: true })
const pinFile = path.join(import.meta.dirname, '../src/shared/battlePicks.pin.json')
const run = battlePicksRunSchema.parse(JSON.parse(fs.readFileSync(path.resolve(positionals[0] ?? BATTLE_PICKS_RUN), 'utf8')))
const asked = (values.accept ?? []).toSorted()
if (asked.length && JSON.stringify(asked) !== JSON.stringify(run.accepts))
  throw new Error(`the run accepted ${run.accepts.join(', ') || 'nothing'}: publish it strict, or with --accept for exactly that`)
const found = (asked.length ? run.accepted : run.strict).armies
const sha256 = (bytes: Uint8Array | string) => hash('sha256', bytes)
const objects = objectsIn(process.env, privateR2Client)
if (!objects) throw new Error('set the private bucket credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) to publish')

const pinned = savedPicksPinSchema.nullable().parse(JSON.parse(fs.readFileSync(pinFile, 'utf8')))
let published = null
if (pinned) {
  const bytes = await objects.get(battlePicksKey(pinned.sha256))
  if (!bytes || sha256(bytes) !== pinned.sha256) throw new Error('the pinned battle translations are missing or do not match their pin')
  published = battlePicksSchema.parse(JSON.parse(new TextDecoder().decode(bytes)))
  if (run.copiedAt < pinned.copiedAt)
    throw new Error(`this run's copy (${run.copiedAt}) is older than the published one (${pinned.copiedAt})`)
}

const armies = { ...found }
for (const [key, army] of Object.entries(published?.armies ?? {})) {
  const read = found[key]
  if (!read || read.of === army.of) armies[key] = army
}
const text = `${canonicalJson(battlePicksSchema.parse({ format: 'praetorium.battle-picks.v1', armies }))}\n`
const digest = sha256(text)
if (!(await objects.head(battlePicksKey(digest))))
  await objects.put(battlePicksKey(digest), new TextEncoder().encode(text), { 'Content-Type': 'application/json' })
const pin = { format: 'praetorium.saved-picks-pin.v1', sha256: digest, copiedAt: run.copiedAt, rulesVersion: run.rulesVersion }
fs.writeFileSync(pinFile, `${JSON.stringify(savedPicksPinSchema.parse(pin), null, 2)}\n`)
console.log(
  `published ${Object.keys(armies).length} battle armies' translations, ${asked.length ? `accepting ${asked.join(', ')}` : 'strict'}, as ${battlePicksKey(digest)}`,
)
