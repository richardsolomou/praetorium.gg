import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import { guestSeatId } from '../core/newBattle'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import { AccountRepository } from './accountRepository'
import { callProduct } from './product/dispatch'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'

/** The status and words of a refusal the service throws as a `Response`. */
const refusal = (pending: Promise<unknown>) =>
  pending.then(
    () => null,
    async (thrown: Response) => ({ status: thrown.status, text: await thrown.text() }),
  )

const configure = (settings: Partial<Extract<Command, { kind: 'configure-battle' }>> = {}): Command => ({
  kind: 'configure-battle',
  limit: 2000,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  teamBattle: false,
  playerCount: 2,
  clockLimitMinutes: null,
  ...settings,
})

describe.skipIf(!process.env.DATABASE_URL)('reading and removing a battle through the service', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** Alice, Bob and Carol hold accounts; `table` seats Alice against Bob, or against an unnamed guest. */
  async function accounts() {
    const operator = new ProductOperator(fresh.database)
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const service = new PraetoriumService(
      repository,
      () => Date.now(),
      () => 0,
    )
    const ids = { Alice: randomUUID(), Bob: randomUUID(), Carol: randomUUID() }
    const now = new Date()
    await fresh.database.insert(user).values(
      Object.entries(ids).map(([name, id]) => ({
        id,
        name,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const table = async (seats: { opponentIds?: string[]; guestNames?: string[]; draft?: boolean }, first: Command = configure()) =>
      (
        await operator.createBattle({
          id: randomUUID(),
          token: randomUUID(),
          userId: ids.Alice,
          initialCommands: [first],
          now: Date.now(),
          ...seats,
        })
      ).battle
    const send = async (battleId: string, by: string, command: Command) => {
      const { log } = await operator.battleForOperator(battleId)
      const { result } = await operator.submit({ battleId, userId: by, expectedSeq: log.length, command, now: Date.now() })
      expect(result.outcome).toBe('appended')
    }
    /** Alice's battle against Bob, with both armies chosen and Alice taking the first turn. */
    const begun = async () => {
      const battle = await table({ opponentIds: [ids.Bob] })
      await send(battle.id, ids.Alice, builtRoster('Necrons', ['Warriors']))
      await send(battle.id, ids.Bob, builtRoster('Orks', ['Boyz', 'Nob']))
      await send(battle.id, ids.Alice, { kind: 'begin-battle', firstPlayerId: ids.Alice })
      return battle
    }
    return { service, operator, ids, table, send, begun }
  }

  it('shows a seated player the battle folded from its log, and refuses anyone else', async () => {
    const { service, ids, begun } = await accounts()
    const { token } = await begun()
    const { screen, state } = await service.seatedBattle(token, ids.Bob)
    expect(screen).toMatchObject({
      kind: 'battle',
      mission: null,
      view: {
        token,
        status: 'playing',
        seq: 4,
        viewerId: ids.Bob,
        creatorId: ids.Alice,
        firstPlayerId: ids.Alice,
        players: [
          { id: ids.Alice, name: 'Alice', side: 0, isViewer: false, roster: { name: 'Necrons' } },
          { id: ids.Bob, name: 'Bob', side: 1, isViewer: true, roster: { name: 'Orks' } },
        ],
      },
    })
    expect(state).toMatchObject({ status: 'playing', seq: 4 })
    expect(await refusal(service.seatedBattle(token, ids.Carol))).toEqual({ status: 403, text: 'you are not in this battle' })
    expect(await refusal(service.seatedBattle(randomUUID(), ids.Alice))).toEqual({ status: 404, text: 'no such battle' })
  })

  it('replays an earlier moment of the battle to a player or a spectator, with its clock stopped', async () => {
    const { service, ids, begun } = await accounts()
    const { token } = await begun()
    const before = await service.replayAt(token, ids.Bob, 2)
    expect(before).toMatchObject({
      kind: 'replay',
      view: { status: 'setup', seq: 2, viewerId: ids.Bob, players: [{ roster: { name: 'Necrons' } }, { roster: null }] },
    })
    // The report runs up to the moment replayed, so it names Alice's army but not Bob's.
    const reported = JSON.stringify(before.kind === 'replay' && before.report)
    expect(reported).toContain('Necrons')
    expect(reported).not.toContain('Orks')
    // The live battle's clock runs for Alice; a spectator replaying that same moment from no seat sees it stopped.
    expect((await service.seatedBattle(token, ids.Alice)).screen.clock).toMatchObject({ holder: 0, running: { side: 0 } })
    expect(await service.replayAt(token, ids.Carol, 4)).toMatchObject({
      kind: 'replay',
      view: { status: 'playing', seq: 4, players: [{ isViewer: false }, { isViewer: false, roster: { name: 'Orks' } }] },
      clock: { holder: 0, running: null },
    })
    for (const seq of [0, 5, 2.5])
      expect(await refusal(service.replayAt(token, ids.Alice, seq))).toEqual({ status: 404, text: 'no such battle event' })
    expect(await refusal(service.replayAt(randomUUID(), ids.Alice, 1))).toEqual({ status: 404, text: 'no such battle' })
  })

  it('times each phase on the live clock and its report, and a replayed moment only up to it', async () => {
    const { service, operator, ids, begun } = await accounts()
    const { id, token } = await begun()
    const began = (await operator.battleForOperator(id)).log.at(-1)!.at
    for (const [expectedSeq, minutes] of [
      [4, 1],
      [5, 3],
    ] as const) {
      const command = { kind: 'advance' } as const
      const { result } = await operator.submit({ battleId: id, userId: ids.Alice, expectedSeq, command, now: began + minutes * 60_000 })
      expect(result.outcome).toBe('appended')
    }
    const command = { side: 0, round: 1, phase: 'command', ms: 60_000 }
    const movement = { side: 0, round: 1, phase: 'movement', ms: 120_000 }
    const elapsed = (entries: { seq: number; elapsed?: object }[]) =>
      entries.flatMap((entry) => (entry.elapsed ? [[entry.seq, entry.elapsed]] : []))
    expect((await service.seatedBattle(token, ids.Alice)).screen.clock.spans).toEqual([command, movement])
    expect(elapsed(await service.report(token, ids.Alice))).toEqual([
      [5, { phase: 60_000, turn: null }],
      [6, { phase: 120_000, turn: null }],
    ])
    const replayed = await service.replayAt(token, ids.Alice, 5)
    if (replayed.kind !== 'replay') throw new Error('the moment can be replayed')
    expect(replayed.clock.spans).toEqual([command])
    expect(elapsed(replayed.report)).toEqual([[5, { phase: 60_000, turn: null }]])
  })

  it('lists a player’s battles for an admin, and deletes one only once', async () => {
    const { service, ids, begun } = await accounts()
    const { token } = await begun()
    expect((await service.adminLeaderboardService.playerBattles(ids.Alice, null)).battles).toEqual([
      {
        token,
        createdAt: expect.any(Number),
        lastActivity: expect.any(Number),
        status: 'playing',
        round: 1,
        players: [
          { id: ids.Alice, name: 'Alice', side: 0 },
          { id: ids.Bob, name: 'Bob', side: 1 },
        ],
        byHand: null,
        keptOff: null,
        judgedFine: null,
      },
    ])
    expect(await service.deleteBattleAsAdmin(token)).toBe(true)
    expect((await service.adminLeaderboardService.playerBattles(ids.Bob, null)).battles).toEqual([])
    expect(await refusal(service.seatedBattle(token, ids.Alice))).toEqual({ status: 404, text: 'no such battle' })
    expect(await service.deleteBattleAsAdmin(token)).toBe(false)
    expect(await service.deleteBattleAsAdmin(randomUUID())).toBe(false)
  })

  it('opens the battle a guest seat’s link was made for, until the battle is gone', async () => {
    const { service, operator, table } = await accounts()
    const battle = await table({ guestNames: ['Guest'] })
    const invite = randomUUID()
    const publish = () => {}
    expect(await callProduct(fresh.database, publish, 'guest_invite', [battle.id, guestSeatId(battle.id, 0), invite])).toBe(invite)
    expect(await service.guestInviteBattle(invite)).toBe(battle.token)
    expect(await service.guestInviteBattle(randomUUID())).toBeNull()
    await operator.deleteBattleForOperator(battle.id)
    expect(await service.guestInviteBattle(invite)).toBeNull()
  })

  it('sizes each army of a doubles table at half the biggest list chosen so far', async () => {
    const { service, ids, table, send } = await accounts()
    const battle = await table({ draft: true }, configure({ limit: null, teamBattle: true, playerCount: 4, places: [2, 2] }))
    const { invite } = await service.shareBattle(battle.token, ids.Alice)
    expect(await service.battleInvitation(invite, ids.Bob)).toMatchObject({ limit: null, armyPoints: null, open: [1, 2] })
    await send(battle.id, ids.Alice, builtRoster('Necrons', ['Warriors']))
    expect(await service.battleInvitation(invite, ids.Bob)).toMatchObject({ limit: 2000, armyPoints: 1000 })
  })
})
