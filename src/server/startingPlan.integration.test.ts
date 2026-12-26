import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command, Roster } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import type { EntryPlan } from '../core/startingPlan'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import { buildSealedEventBattle } from '../shared/sealedEventBattle'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { rosterSave } from './rosterSave.fixtures'

const RESERVES: EntryPlan = { squad: { formation: 'strategic-reserves' } }
const EMBARKED: EntryPlan = { squad: { formation: 'embarked', transportKey: 'ride' } }

/** Sealed by a release whose lists embarked their units by themselves. */
const sealed: Roster = {
  name: 'Army',
  text: 'Army',
  built: {
    catalogueId: 'test',
    revision: 'test',
    limit: 2_000,
    detachment: null,
    disposition: null,
    detachmentIds: [],
    waivedRules: [],
    picks: [],
    units: [
      { key: 'squad', name: 'Squad', points: 80, models: 5, group: 'character', warlord: true, startsEmbarkedIn: 'ride' },
      { key: 'ride', name: 'Ride', points: 80, models: 1, group: 'transport' },
    ],
  },
}

describe.skipIf(!process.env.DATABASE_URL)('where a list starts its units', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let operator: ProductOperator
  let repository: ProductRepository
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
    repository = new ProductRepository(new AccountRepository(fresh.database), operator)
  })
  afterAll(() => fresh?.close())

  /** A revealed duel between two players who each sealed the older list. */
  async function revealedDuel() {
    const [owner, rival] = [randomUUID(), randomUUID()]
    const [token, eventToken] = [randomUUID(), randomUUID()]
    const now = Date.now()
    const at = new Date(now)
    for (const id of [owner, rival])
      await fresh.database
        .insert(user)
        .values({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: at, updatedAt: at })
    await repository.createTournament({
      id: randomUUID(),
      token,
      eventId: randomUUID(),
      eventToken,
      ownerId: owner,
      name: 'Duel',
      description: '',
      visibility: 'public',
      admission: 'automatic',
      playerLimit: 2,
      format: '1v1',
      rosterLimit: 2_000,
      now,
    })
    const seal = async (userId: string) => {
      const rosterId = randomUUID()
      await operator.saveRoster(rosterSave({ id: rosterId, userId, limit: 2_000, now }))
      return repository.submitSealedEventRoster({
        token,
        userId,
        rosterId,
        rosterName: 'Army',
        rosterLimit: 2_000,
        rosterUpdatedAt: now,
        snapshot: JSON.stringify(sealed),
        now,
      })
    }
    for (const userId of [owner, rival]) {
      await repository.joinSealedEvent(token, userId, now, 128)
      expect((await seal(userId)).outcome).toBe('sealed')
    }
    const plan = (starts: EntryPlan, userId = owner) => repository.setSealedStartingPlan(token, eventToken, userId, starts)
    expect(await plan(RESERVES)).toBe('closed')
    expect((await repository.revealSealedEvent(token, owner, now)).outcome).toBe('revealed')
    const read = async (readerId: string) => {
      const row = (await repository.sealedEventRoster(token, owner, eventToken, readerId))!
      return { plan: row.startingPlan && (JSON.parse(row.startingPlan) as EntryPlan), open: row.planOpen, snapshot: row.snapshot }
    }
    const start = (whileStarting?: () => Promise<unknown>) => {
      const battle = { id: randomUUID(), token: randomUUID() }
      return repository
        .createSealedEventBattle({ ...battle, sealedEventToken: token, userId: rival, userIds: [rival, owner], now }, async (event) => {
          const prepared = buildSealedEventBattle(event, rival, owner, null, battle.token)
          await whileStarting?.()
          return prepared
        })
        .then(() => battle.id)
    }
    return { owner, rival, token, now, seal, plan, read, start }
  }

  const plannedIn = async (battleId: string, playerId: string) =>
    (await operator.battleForOperator(battleId)).log.flatMap(({ command }) =>
      command.kind === 'attach-roster' && command.playerId === playerId
        ? command.roster.built!.units.map((unit) => [unit.key, unit.plannedStart ?? null, unit.startsEmbarkedIn ?? null])
        : [],
    )

  it('takes a player’s own plan after the reveal without touching the sealed list, until its battle is created', async () => {
    const { owner, rival, plan, read, start } = await revealedDuel()
    expect(await read(owner)).toMatchObject({ plan: null, open: true })
    expect(await plan({ gone: { formation: 'deep-strike' } })).toBe('unknown-unit')
    expect(await plan(RESERVES)).toBe('saved')
    expect(await read(owner)).toEqual({ plan: RESERVES, open: true, snapshot: JSON.stringify(sealed) })
    expect((await read(rival)).open).toBe(false)

    const battleId = await start()
    expect(await plannedIn(battleId, owner)).toEqual([
      ['squad', RESERVES['squad'], null],
      ['ride', null, null],
    ])
    // The rival never changed theirs, so what the older list did by itself is theirs to use.
    expect(await plannedIn(battleId, rival)).toEqual([
      ['squad', EMBARKED['squad'], null],
      ['ride', null, null],
    ])
    expect(await plan({})).toBe('closed')
    expect(await read(owner)).toMatchObject({ plan: RESERVES, open: false })
  })

  it('starts the battle with a plan changed while it was being created', async () => {
    const { owner, plan, start } = await revealedDuel()
    const battleId = await start(() => plan(RESERVES))
    expect((await plannedIn(battleId, owner))[0]).toEqual(['squad', RESERVES['squad'], null])
  })

  it('forgets the plan with the list it was made for', async () => {
    const { owner, token, seal, plan, read } = await revealedDuel()
    await plan({})
    expect((await read(owner)).plan).toEqual({})
    expect(await repository.unsealSealedEventRoster(token, owner, owner)).toBe('unsealed')
    expect((await seal(owner)).outcome).toBe('sealed')
    expect(await read(owner)).toMatchObject({ plan: null, open: true })
  })

  it('stores a list an older app fields as one that starts nobody by itself', async () => {
    const [battleId, userId] = [randomUUID(), randomUUID()]
    await operator.createBattle({ id: battleId, token: randomUUID(), userId, opponentIds: [randomUUID()], now: Date.now() })
    const command = builtRoster('Army', ['Squad', 'Ride']) as Extract<Command, { kind: 'attach-roster' }>
    command.roster.built!.units[0]!.startsEmbarkedIn = 'u1'
    expect((await operator.submit({ battleId, userId, expectedSeq: 0, command, now: Date.now() })).result.outcome).toBe('appended')
    const [stored] = (await operator.battleForOperator(battleId)).log
    const unit = stored!.command.kind === 'attach-roster' ? stored!.command.roster.built!.units[0] : undefined
    expect([unit?.startsEmbarkedIn, unit?.plannedStart]).toEqual([undefined, { formation: 'embarked', transportKey: 'u1' }])
  })
})
