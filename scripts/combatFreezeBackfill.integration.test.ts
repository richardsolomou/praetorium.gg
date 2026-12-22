import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Command } from '../src/core/battle'
import type { RosterPick } from '../src/core/roster'
import { ALICE, BOB, builtRoster } from '../src/core/battle.fixtures'
import { freshDatabase } from '../src/db/testDatabase'
import { battleCombatFreezes, commands } from '../src/db/schema'
import type { AccountRepository } from '../src/server/accountRepository'
import { app } from '../src/server/app'
import { battleCombatants } from '../src/server/battleCombatants'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import { PraetoriumService } from '../src/server/service'
import { gravisCaptain, intercessorSquad, ledSquadReleases, spaceMarines } from '../src/server/vsOnly.fixtures'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { planBackfill, readDatabaseRows, rereadFreezes, restoreFreezes, sendFreezes } from './lib/combatFreezeBackfill'

vi.mock('../src/server/app', () => ({ app: vi.fn() }))

const { fielded: fieldedBook, later: laterBook } = ledSquadReleases()

// Armies fielded before battles froze what the simulator reads of them, or whose background freeze was refused, read the
// catalogue. The backfill freezes today's read into the battle's freeze cache, so they read the same once the catalogue
// moves on, and never adds a command to the log.
describe.skipIf(!process.env.DATABASE_URL)('the combat freeze backfill', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let directory: string
  beforeAll(async () => {
    fresh = await freshDatabase()
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'combat-freeze-backfill-'))
  })
  afterAll(async () => {
    await fresh?.close()
    if (directory) fs.rmSync(directory, { recursive: true, force: true })
  })

  // A squad led by its Captain, whose guns the later release renames.
  const fieldedList = { catalogueId: spaceMarines.catalogueId, detachmentIds: [] as string[] }
  const pickOf = (entryId: string): RosterPick => ({ entryId, vs: vsFirstPickOf(fieldedBook, fieldedList, entryId)! })
  const picks = [pickOf(intercessorSquad.entryId), { ...pickOf(gravisCaptain.entryId), attachedTo: 0 }]
  const list = { ...fieldedList, picks }
  const pickIndices = picks.map((_, index) => index)
  type Unit = { selected: { name: string }; carriers: readonly { weapons: readonly { name: string }[] }[] }
  /** What the simulator reads of each unit: its name and its weapons, and those of the units standing with it. */
  const read = (combatants: readonly ((Unit & { companions: readonly Unit[] }) | null | undefined)[] | null) =>
    combatants?.map(
      (combatant) =>
        combatant &&
        [combatant, ...combatant.companions].map((member) => [
          member.selected.name,
          member.carriers.flatMap((carrier) => carrier.weapons.map((weapon) => weapon.name)),
        ]),
    )

  it('freezes today’s read of each army without a freeze, sends nothing past the kill switch, and restores', async () => {
    const operator = new ProductOperator(fresh.database)
    const accounts = {
      profilesByIds: async (ids: readonly string[]) => new Map(ids.map((id) => [id, { id, name: id, image: null }])),
      userById: async () => undefined,
    } as unknown as AccountRepository
    const repository = new ProductRepository(accounts, operator)
    const service = new PraetoriumService(
      repository,
      () => Date.now(),
      () => 0,
    )
    const instance = {
      catalogueFor: async () => fieldedBook,
      rulesFor: async () => null,
      vsDataSummaries: async () => null,
      repository,
      service,
    }
    vi.mocked(app).mockReturnValue(instance as never)
    const sources = { battleArmies: null, catalogueFor: () => fieldedBook, rulesFor: () => null, unitsFor: () => null }

    /** A battle whose army is fielded without a freeze, which the append marks pending in the freeze cache. */
    const field = async () => {
      const id = randomUUID()
      const token = randomUUID()
      await operator.createBattle({ id, token, userId: ALICE, opponentIds: [BOB], now: Date.now() })
      const command = builtRoster('Army', ['Intercessor Squad']) as Extract<Command, { kind: 'attach-roster' }>
      const built = {
        ...command.roster.built!,
        catalogueId: spaceMarines.catalogueId,
        revision: 'an older revision',
        detachmentIds: [],
        picks,
        printedDefaults: true as const,
      }
      expect((await service.submit(token, ALICE, 0, { ...command, roster: { ...command.roster, built } })).result.outcome).toBe('appended')
      return { id, token, key: JSON.stringify([id, 1]) }
    }
    const simulatorRead = (token: string) => ({ ...list, pickIndices, inactivePicks: [], battle: { token, playerId: ALICE, rosterSeq: 1 } })
    const cacheRow = async (key: string) =>
      (await fresh.database.select().from(battleCombatFreezes).where(eq(battleCombatFreezes.key, key)))[0] ?? null
    const log = async () => fresh.database.select().from(commands).orderBy(asc(commands.key))

    // Fielded before the freeze cache: no row.
    const unfrozen = await field()
    await fresh.database.delete(battleCombatFreezes).where(eq(battleCombatFreezes.key, unfrozen.key))
    // Its background freeze refused, as a freeze on a revision no worker served is a day on.
    const refused = await field()
    await repository.deferCombatFreeze(refused.id, 1, 0)
    expect(await repository.deferCombatFreeze(refused.id, 1, 24 * 60 * 60 * 1000)).toBe('refused')
    const refusedRow = await cacheRow(refused.key)
    // Still pending: the background freeze owns it.
    const pending = await field()
    // Fielded with its own freeze, which always wins.
    const ownFreeze = await field()
    await fresh.database.delete(battleCombatFreezes).where(eq(battleCombatFreezes.key, ownFreeze.key))
    const [ownRow] = await fresh.database.select().from(commands).where(eq(commands.key, ownFreeze.key))
    const ownBody = JSON.parse(ownRow!.body) as { roster: Record<string, unknown> }
    await fresh.database
      .update(commands)
      .set({ body: JSON.stringify({ ...ownBody, roster: { ...ownBody.roster, frozenCombat: { table: [], units: {} } } }) })
      .where(eq(commands.key, ownFreeze.key))

    const fielded = read(rosterCombatants(fieldedBook, null, { ...list, pickIndices, inactivePicks: [] }))
    for (const battle of [unfrozen, refused])
      expect(read((await battleCombatants(ALICE, simulatorRead(battle.token))).combatants)).toEqual(fielded)

    // The dry run lists the two armies, each frozen as it reads today, and writes nothing.
    const logBefore = await log()
    const plan = planBackfill(await readDatabaseRows(fresh.database), sources)
    // In key order, the order a send takes them in.
    expect(plan.map((army) => [army.key, army.outcome])).toEqual(
      [unfrozen.key, refused.key].toSorted((left, right) => left.localeCompare(right)).map((key) => [key, 'freeze']),
    )
    expect(await cacheRow(unfrozen.key)).toBeNull()
    expect(await cacheRow(refused.key)).toEqual(refusedRow)

    // A kill switch already set sends nothing, and backs up nothing a later restore could put back.
    const backup = path.join(directory, 'backup.ndjson')
    expect((await sendFreezes(fresh.database, plan, { stop: () => 'stopped', backup })).totals.stored).toBe(0)
    expect(await cacheRow(unfrozen.key)).toBeNull()
    expect(fs.existsSync(backup)).toBe(false)

    const sent = await sendFreezes(fresh.database, plan, { stop: () => undefined, backup })
    expect(sent.failure).toBeUndefined()
    expect(sent.totals.stored).toBe(2)
    expect(await log()).toEqual(logBefore)
    expect(await rereadFreezes(fresh.database, plan)).toEqual({ matched: 2, mismatched: 0, missing: 0 })
    expect((await cacheRow(pending.key))?.status).toBe('pending')
    expect(await cacheRow(ownFreeze.key)).toBeNull()
    // Nothing is left to freeze, so a second run plans none.
    expect(planBackfill(await readDatabaseRows(fresh.database), sources)).toEqual([])

    // The catalogue moves on: both guns are renamed, and the frozen armies still read as fielded.
    instance.catalogueFor = async () => laterBook
    const later = read(rosterCombatants(laterBook, null, { ...list, pickIndices, inactivePicks: [] }))
    expect(later).not.toEqual(fielded)
    for (const battle of [unfrozen, refused])
      expect(read((await battleCombatants(ALICE, simulatorRead(battle.token))).combatants)).toEqual(fielded)

    // The restore puts each row back as it was, so the armies read the catalogue again.
    expect((await restoreFreezes(fresh.database, backup)).totals).toEqual({ restored: 2, changed: 0, left: 0 })
    expect(await cacheRow(unfrozen.key)).toBeNull()
    expect(await cacheRow(refused.key)).toEqual(refusedRow)
    expect(await log()).toEqual(logBefore)
    for (const battle of [unfrozen, refused])
      expect(read((await battleCombatants(ALICE, simulatorRead(battle.token))).combatants)).toEqual(later)
  })
})
