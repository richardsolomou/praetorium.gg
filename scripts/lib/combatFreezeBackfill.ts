import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { eq, like, sql } from 'drizzle-orm'
import { z } from 'zod'
import { standingAttachments } from '../../src/core/attachedUnits'
import { uniqueBy } from '../../src/core/collections'
import { fieldedPicks, type Command } from '../../src/core/battle'
import { commandSchema, frozenCombatSchema, type FrozenCombat } from '../../src/core/commands'
import { historyList } from '../../src/core/historyIds'
import type { RosterPick } from '../../src/core/roster'
import type { BattlePicks } from '../../src/core/savedPicks'
import { canonicalJson } from '../../src/core/text'
import type { AppDatabase } from '../../src/db/database'
import { battleCombatFreezes, commands } from '../../src/db/schema'
import { callProduct } from '../../src/server/product/dispatch'
import { servedBuilt } from '../../src/server/savedPicks'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { asFrozenRead, BACKFILL_FREEZE, FreezeRefused, frozenCombatants, frozenCombatIn } from '../../src/shared/frozenCombat'
import { FROZEN_ARMY_BYTES, FROZEN_BATTLE_BYTES, frozenCombatBytes, loggedFrozenBytes } from '../../src/shared/frozenCombatBudget'
import { servedRosterCombatants } from '../../src/shared/rosterCombatants'
import type { LoadedRules } from '../../src/shared/rules'
import type { VsDataUnits } from '../../src/shared/vsData'
import { withVsDataSaves } from '../../src/shared/vsDataSaves'
import { describeFailure } from './rosterRewrites'

/** A stored battle command, as the database or a production copy holds it. */
export type BackfillCommand = { battleId: string; seq: number; body: string }
/** A freeze cache row without its body, which only its size counts for. */
export type BackfillCacheRow = { key: string; battleId: string; status: string; bodyBytes: number }
export type BackfillRows = { commands: BackfillCommand[]; freezes: BackfillCacheRow[] }
/**
 * What the server reads an army's units from today, by the catalogue ID its battle read asks for, and the battle
 * translations it serves the army's picks with (`servedBattleLog`), null while none is pinned.
 */
export type BackfillSources = {
  battleArmies: BattlePicks['armies'] | null
  catalogueFor: (catalogueId: string) => LoadedCatalogue | null | undefined
  rulesFor: (catalogueId: string) => LoadedRules | null | undefined
  unitsFor: (catalogueId: string) => VsDataUnits | null | undefined
}
/** Why an army is or isn't sent: `freeze` is sent, every other outcome is left reading the catalogue. */
export type BackfillOutcome =
  | 'freeze'
  | 'over-budget'
  | 'no catalogue'
  | 'reads otherwise'
  | `not frozen: ${string}`
  | `exception: ${string}`
export type PlannedArmy = {
  /** The freeze cache's key, `[battleId, rosterSeq]`, which names the army in a key list. */
  key: string
  /** A hash of the key, which names the army in printed output without naming its battle. */
  digest: string
  battleId: string
  rosterSeq: number
  catalogueId: string
  units: number
  /** The cache row's status before the backfill, or `none`. */
  prior: string
  /** Whether the battle translations serve the army's picks, which it is then planned from. */
  covered: boolean
  outcome: BackfillOutcome
  bytes: number
  /** The freeze as `backfill_combat_freeze` takes it, for `freeze` alone. */
  body?: string
  /** The stored picks the battle read groups the freeze by, and a hash of each read the freeze must give alike. */
  picks?: RosterPick[]
  reads?: string[]
}

export const armyDigest = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 16)
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const byKey = (left: { key: string }, right: { key: string }) => left.key.localeCompare(right.key)

/**
 * Every army a battle fielded with built units, without a freeze in its fielding command, whose freeze cache row is
 * missing or refused: what reads the catalogue today and has nothing else to read once it goes. A `pending` row belongs
 * to the background freeze, and a `stored` one already reads as fielded.
 */
function candidates(rows: BackfillRows, battleArmies: BackfillSources['battleArmies']) {
  const cache = new Map(rows.freezes.map((row) => [row.key, row]))
  const battles = new Map<string, { seq: number; command: Command }[]>()
  for (const row of rows.commands) {
    const parsed = commandSchema.safeParse(JSON.parse(row.body))
    // A stored command the schema refuses drops out of its battle's log, as every reader of the log drops it.
    if (!parsed.success || parsed.data.kind !== 'attach-roster') continue
    const log = battles.get(row.battleId) ?? []
    log.push({ seq: row.seq, command: parsed.data })
    battles.set(row.battleId, log)
  }
  return [...battles].map(([battleId, log]) => {
    const cachedBytes = rows.freezes
      .filter((row) => row.battleId === battleId && row.status === 'stored')
      .reduce((total, row) => total + row.bodyBytes, 0)
    const armies = log.flatMap(({ seq, command }) => {
      if (command.kind !== 'attach-roster') return []
      const key = JSON.stringify([battleId, seq])
      const { built, frozenCombat } = command.roster
      const row = cache.get(key)
      if (!built || frozenCombat || !fieldedPicks(built)?.length || (row && row.status !== 'refused')) return []
      return [{ key, seq, built, served: servedBuilt(battleArmies, battleId, seq, built), prior: row?.status ?? 'none' }]
    })
    return { battleId, loggedBytes: loggedFrozenBytes(log), cachedBytes, armies }
  })
}

type Built = NonNullable<Extract<Command, { kind: 'attach-roster' }>['roster']['built']>

/**
 * Each read a battle's simulator can ask of the army: every unit at full strength, with each unit fallen, and each unit
 * alone, every other one fallen, so a rule only other units bring, through any of them, is read once none stands; each
 * with its attachments cut as the battle cuts them (`standingAttachments`).
 */
function variants(count: number) {
  const indices = Array.from({ length: count }, (_, index) => index)
  const alone = indices.map((index) => indices.filter((other) => other !== index))
  return uniqueBy([[], ...indices.map((index) => [index]), ...alone], (inactivePicks) => inactivePicks.join()).map((inactivePicks) => ({
    inactivePicks,
    pickIndices: indices.filter((index) => !inactivePicks.includes(index)),
  }))
}
const readHash = (read: unknown) => sha256(canonicalJson(read ?? null))
/**
 * A unit as the simulator reads it: without the battle choice allowances only a single datasheet's read carries, which the
 * simulator's projection leaves out (`ProjectedCombatant` in `src/client/features/simulator/rosterCombat.ts`).
 */
const simulated = <T extends object>(combatant: T) => {
  const { battleChoiceAllowances: _allowances, ...read } = combatant as T & { battleChoiceAllowances?: unknown }
  return read
}

/** A hash of each read the frozen army gives, as `fieldedCombat` and `frozenCombatants` read the stored freeze. */
function frozenReads(frozen: FrozenCombat, picks: readonly RosterPick[]) {
  return variants(picks.length).map(({ pickIndices, inactivePicks }) =>
    pickIndices.length
      ? readHash(frozenCombatants(frozen, picks, pickIndices, inactivePicks)?.map((combatant) => combatant && simulated(combatant)))
      : readHash([]),
  )
}

/**
 * What the backfill would freeze of one army: on the catalogue its battle's simulator reads it from today, as that read
 * asks (`historyList`, since a battle's army is a fielded list), with the picks the battle serves (`served`, which the
 * battle translations give VS picks) and VS Data's saves joined, the background freeze's limits and no unit cap, and a
 * unit today's catalogue builds none of frozen as none. It is kept only where every read of the freeze, read back as the
 * cache returns it, gives what the served read gives today, unit by unit, since a freeze then answers in its place.
 */
function planArmy(battleId: string, seq: number, built: Built, served: Built, sources: BackfillSources) {
  // The fold plays, and the simulator asks with, the picks as fielded (`fieldedPicks`), which the freeze is grouped by;
  // `fieldedCombat` groups a freeze by the picks as stored, and the served picks differ only in their `vs`.
  const stored = fieldedPicks(built) ?? []
  const read = historyList({
    catalogueId: served.catalogueId,
    detachmentIds: served.detachmentIds ?? [],
    picks: fieldedPicks(served) ?? [],
  })
  const base = { battleId, rosterSeq: seq, catalogueId: read.catalogueId, units: stored.length, bytes: 0 }
  const catalogue = sources.catalogueFor(read.catalogueId)
  if (!catalogue) return { ...base, outcome: 'no catalogue' as const }
  const rules = sources.rulesFor(read.catalogueId) ?? null
  const units = sources.unitsFor(read.catalogueId)
  let frozen: FrozenCombat
  try {
    const list = { catalogueId: read.catalogueId, detachmentIds: [...read.detachmentIds], picks: read.picks ?? [] }
    frozen = frozenCombatIn(catalogue, rules, list, (combatant) => withVsDataSaves(combatant, units), BACKFILL_FREEZE)
  } catch (error) {
    if (error instanceof FreezeRefused) return { ...base, outcome: `not frozen: ${error.message}` as const }
    throw error
  }
  // The freeze as the cache stores it and `fieldedCombat` reads it back.
  const body = JSON.stringify(frozenCombatSchema.parse(frozen))
  const readBack = frozenCombatSchema.parse(JSON.parse(body))
  const picks = read.picks ?? []
  const live = variants(picks.length).map(({ pickIndices, inactivePicks }) => {
    if (!pickIndices.length) return readHash([])
    const request = {
      catalogueId: read.catalogueId,
      detachmentIds: [...read.detachmentIds],
      picks: standingAttachments(picks, (index) => !inactivePicks.includes(index)),
      pickIndices,
      inactivePicks,
    }
    const combatants = servedRosterCombatants(catalogue, rules, units, request)
    return readHash(combatants.map((combatant) => combatant && simulated(asFrozenRead(combatant))))
  })
  const reads = frozenReads(readBack, stored)
  const outcome = reads.every((hash, at) => hash === live[at]) ? ('freeze' as const) : ('reads otherwise' as const)
  return { ...base, outcome, bytes: frozenCombatBytes(readBack), body, picks: stored, reads: live }
}

/**
 * Every army the backfill would freeze, in key order, the order a send takes them in, each with its outcome: `freeze`
 * where its freeze reads as the battle serves the army today and fits the army's budget and its battle's, counting the log's freezes,
 * the cache's stored ones and the ones planned before it. `keys`, when given, keeps only the armies it names, by key or digest.
 */
export function planBackfill(rows: BackfillRows, sources: BackfillSources, keys?: ReadonlySet<string>): PlannedArmy[] {
  const planned: PlannedArmy[] = []
  for (const battle of candidates(rows, sources.battleArmies)) {
    let held = battle.loggedBytes + battle.cachedBytes
    for (const { key, seq, built, served, prior } of battle.armies.toSorted(byKey)) {
      const digest = armyDigest(key)
      if (keys && !keys.has(key) && !keys.has(digest)) continue
      let army: Omit<PlannedArmy, 'key' | 'digest' | 'prior' | 'covered'>
      try {
        army = planArmy(battle.battleId, seq, built, served, sources)
      } catch (error) {
        army = {
          battleId: battle.battleId,
          rosterSeq: seq,
          catalogueId: built.catalogueId,
          units: fieldedPicks(built)?.length ?? 0,
          bytes: 0,
          outcome: `exception: ${error instanceof Error ? error.constructor.name : typeof error}`,
        }
      }
      if (army.outcome === 'freeze' && (army.bytes > FROZEN_ARMY_BYTES || held + army.bytes > FROZEN_BATTLE_BYTES)) {
        const { body: _body, picks: _picks, reads: _reads, ...rest } = army
        army = { ...rest, outcome: 'over-budget' }
      }
      if (army.outcome === 'freeze') held += army.bytes
      planned.push({ key, digest, prior, covered: served !== built, ...army })
    }
  }
  return planned.toSorted(byKey)
}

/** Every fielding command and freeze cache row of `database`, read in one read-only snapshot. */
export async function readDatabaseRows(database: AppDatabase): Promise<BackfillRows> {
  return database.transaction(
    async (tx) => ({
      commands: await tx
        .select({ battleId: commands.battleId, seq: commands.seq, body: commands.body })
        .from(commands)
        // A text match, never a jsonb cast: one body Postgres's jsonb can't hold, such as a note with a NUL, would fail the
        // whole read. It only narrows; `candidates` parses each body as every reader of the log does.
        .where(like(commands.body, '%"attach-roster"%')),
      freezes: await tx
        .select({
          key: battleCombatFreezes.key,
          battleId: battleCombatFreezes.battleId,
          status: battleCombatFreezes.status,
          bodyBytes: sql`coalesce(octet_length(${battleCombatFreezes.body}), 0)`.mapWith(Number),
        })
        .from(battleCombatFreezes),
    }),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
}

/**
 * The fielding commands and freeze cache rows of a production copy (`fetchProductionCopy.ts`), which must hold the cache:
 * an older copy without it would plan every army as unfrozen.
 */
export async function readCopyRows(file: string): Promise<BackfillRows> {
  const rows: BackfillRows = { commands: [], freezes: [] }
  let cached = false
  for await (const line of createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })) {
    if (!line) continue
    const entry = JSON.parse(line) as { product?: string; rows?: Record<string, unknown>[] }
    if (entry.product === 'commands')
      for (const row of entry.rows ?? [])
        rows.commands.push({ battleId: String(row.battleId), seq: Number(row.seq), body: String(row.body) })
    if (entry.product === 'battleCombatFreezes') {
      cached = true
      for (const row of entry.rows ?? [])
        rows.freezes.push({
          key: String(row.key),
          battleId: String(row.battleId),
          status: String(row.status),
          bodyBytes: Number(row.bodyBytes ?? 0),
        })
    }
  }
  if (!cached) throw new Error(`${file} holds no battle_combat_freezes: take a fresh copy with scripts/fetchProductionCopy.ts`)
  return rows
}

const backedUpSchema = z.strictObject({
  key: z.string(),
  battleId: z.string(),
  rosterSeq: z.number().int(),
  /** The cache row as it was before the send, or null for none. */
  prior: z
    .strictObject({
      key: z.string(),
      battleId: z.string(),
      rosterSeq: z.number().int(),
      status: z.enum(['pending', 'stored', 'refused']),
      body: z.string().nullable(),
      attempts: z.number().int(),
      deferredSince: z.number().nullable(),
    })
    .nullable(),
  /** A hash of the body the send stores, so a restore puts back only a row that still holds it. */
  sent: z.string(),
})

const sendable = (armies: readonly PlannedArmy[]) => armies.filter((army) => army.outcome === 'freeze' && army.body)

/** How many armies `sendFreezes` sends between kill switch checks. */
export const SEND_BATCH = 25

/**
 * Sends each army planned `freeze` through `backfill_combat_freeze`, one transaction each, `SEND_BATCH` at a time, until
 * one fails or, before a batch, `stop` says to; prints and returns what was sent and why it stopped short, if it did.
 * Right before each write it appends the army's freeze cache row as it is then to `backup`, one army a line: what
 * `restoreFreezes` puts back, so a backup names only the armies its own run went on to write. It names battles, so it is
 * kept private, never in Git.
 */
export async function sendFreezes(
  database: AppDatabase,
  armies: readonly PlannedArmy[],
  { stop, backup }: { stop: () => string | undefined; backup: string },
) {
  const sent = sendable(armies)
  const totals = { stored: 0, skipped: 0, overBudget: 0, notSent: sent.length }
  let failure: string | undefined
  for (let offset = 0; offset < sent.length && !failure; offset += SEND_BATCH) {
    failure = stop()
    if (failure) break
    for (const army of sent.slice(offset, offset + SEND_BATCH)) {
      try {
        const [prior] = await database.select().from(battleCombatFreezes).where(eq(battleCombatFreezes.key, army.key))
        const line = backedUpSchema.parse({
          key: army.key,
          battleId: army.battleId,
          rosterSeq: army.rosterSeq,
          prior: prior ?? null,
          sent: sha256(army.body!),
        })
        fs.appendFileSync(backup, `${JSON.stringify(line)}\n`, { mode: 0o600 })
        // A one-off operator write whose armies read as before (`planBackfill` checks each), so nothing is published.
        const answer = await callProduct(database, () => {}, 'backfill_combat_freeze', [army.battleId, army.rosterSeq, army.body])
        const outcome = z.enum(['stored', 'skipped', 'over-budget']).parse(answer)
        totals[outcome === 'over-budget' ? 'overBudget' : outcome]++
        totals.notSent--
      } catch (error) {
        failure = describeFailure(error)
        break
      }
    }
  }
  console.log(
    `sent: ${totals.stored} stored, ${totals.skipped} skipped as frozen or pending since the plan, ${totals.overBudget} over budget, ${totals.notSent} not sent`,
  )
  if (failure) console.log(`send stopped: ${failure}`)
  return { totals, failure }
}

/**
 * Reads back each army planned `freeze` from `database`'s freeze cache, as the battle read takes it, and checks every
 * read of it gives what the catalogue read gave when planned: the replayed simulation after the backfill.
 */
export async function rereadFreezes(database: AppDatabase, armies: readonly PlannedArmy[]) {
  const counts = { matched: 0, mismatched: 0, missing: 0 }
  for (const army of sendable(armies)) {
    const [row] = await database.select().from(battleCombatFreezes).where(eq(battleCombatFreezes.key, army.key))
    if (row?.status !== 'stored' || !row.body) {
      counts.missing++
      continue
    }
    const reads = frozenReads(frozenCombatSchema.parse(JSON.parse(row.body)), army.picks!)
    if (reads.every((hash, at) => hash === army.reads![at])) counts.matched++
    else counts.mismatched++
  }
  return counts
}

/**
 * Puts back each freeze cache row `sendFreezes` backed up, where the row still holds what the send stored: a row that had
 * none is deleted, and a refused one is refused again with its attempts. Any other row keeps what it holds. It runs until
 * `stop` says to, between batches of one transaction each, and prints and returns the totals.
 */
export async function restoreFreezes(database: AppDatabase, file: string, stop: () => string | undefined = () => undefined) {
  const text = fs.readFileSync(file, 'utf8')
  // Text after the last newline is an append cut short, such as by a full disk, which threw before its army's write:
  // nothing to put back, and no reason to keep the armies before it from being restored.
  const torn = text.slice(text.lastIndexOf('\n') + 1)
  if (torn) console.log('skipped the backup’s unfinished last line, whose army the send never wrote')
  const lines = text
    .slice(0, text.length - torn.length)
    .split('\n')
    .filter(Boolean)
    .map((line) => backedUpSchema.parse(JSON.parse(line)))
  const totals = { restored: 0, changed: 0, left: lines.length }
  let failure: string | undefined
  for (let offset = 0; offset < lines.length; offset += SEND_BATCH) {
    failure = stop()
    if (failure) break
    const batch = lines.slice(offset, offset + SEND_BATCH)
    try {
      const counted = await database.transaction(async (tx) => {
        const batchTotals = { restored: 0, changed: 0 }
        for (const { key, prior, sent } of batch) {
          const [row] = await tx.select().from(battleCombatFreezes).where(eq(battleCombatFreezes.key, key)).for('update')
          if (row?.status !== 'stored' || !row.body || sha256(row.body) !== sent) {
            batchTotals.changed++
            continue
          }
          if (prior) {
            const { status, body, attempts, deferredSince } = prior
            await tx.update(battleCombatFreezes).set({ status, body, attempts, deferredSince }).where(eq(battleCombatFreezes.key, key))
          } else await tx.delete(battleCombatFreezes).where(eq(battleCombatFreezes.key, key))
          batchTotals.restored++
        }
        return batchTotals
      })
      totals.restored += counted.restored
      totals.changed += counted.changed
      totals.left -= batch.length
    } catch (error) {
      failure = describeFailure(error)
      break
    }
  }
  console.log(`restored: ${totals.restored} put back, ${totals.changed} not as the send stored them and kept, ${totals.left} not reached`)
  if (failure) console.log(`restore stopped: ${failure}`)
  return { totals, failure }
}
