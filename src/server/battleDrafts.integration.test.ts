import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'
import { attachedRoster, factionOnly } from '../core/battle.fixtures'
import type { Command } from '../core/battle'

describe.skipIf(!process.env.DATABASE_URL)('battle drafts', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** A battle's setup; `null` names its players at creation instead of counting places for them. */
  const configure = (places: [number, number] | null = [1, 1]): Command => {
    const [first, second] = places ?? [1, 1]
    return {
      kind: 'configure-battle',
      limit: null,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: first + second > 2,
      playerCount: (first + second) as 2 | 3 | 4,
      ...(places ? { places } : {}),
      clockLimitMinutes: null,
    }
  }

  it('keeps a draft out of every list until its last army is chosen', async () => {
    const operator = new ProductOperator(fresh.database)
    const creatorId = randomUUID()
    const joinerId = randomUUID()
    const now = Date.now()
    const draft = () =>
      operator.createBattle({ id: randomUUID(), token: randomUUID(), userId: creatorId, draft: true, initialCommands: [configure()], now })
    const { battle } = await draft()
    const listed = async () =>
      (await operator.battleFeed({ scope: 'user', userId: creatorId, limit: 10 })).battles.map((row) => row.battle.id)
    expect({
      reused: (await draft()).battle.id,
      listed: await listed(),
      count: (await operator.productStats([creatorId])).get(creatorId)?.battleCount,
      drafts: (await operator.draftsByUser(creatorId)).map((row) => row.battle.id),
    }).toEqual({ reused: battle.id, listed: [], count: 0, drafts: [battle.id] })

    const link = await operator.battleInvite(battle.id, creatorId, randomUUID())
    const seat = (userId: string, invite = link!.invite) =>
      operator.seatBattlePlayer({ battleId: battle.id, userId, side: 1, by: userId, invite, now })
    expect([await seat(joinerId, randomUUID()), await seat(joinerId), await seat(randomUUID())]).toEqual(['missing', 'joined', 'full'])

    const send = async (by: string, command: Command) =>
      (
        await operator.submit({
          battleId: battle.id,
          userId: by,
          expectedSeq: (await operator.battleForOperator(battle.id)).log.length,
          command,
          now,
        })
      ).result
    await send(creatorId, attachedRoster())
    expect(await listed()).toEqual([])
    await send(joinerId, attachedRoster())
    expect({ listed: await listed(), state: await operator.battleDraftState(battle.id) }).toEqual({
      listed: [battle.id],
      state: { draft: false, invite: null },
    })
  })

  it('lists a battle begun without its armies, once, and lets nobody join it afterwards', async () => {
    const operator = new ProductOperator(fresh.database)
    const creatorId = randomUUID()
    const joinerId = randomUUID()
    const now = Date.now()
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: creatorId,
      draft: true,
      initialCommands: [configure()],
      now,
    })
    const link = await operator.battleInvite(battle.id, creatorId, randomUUID())
    const send = (expectedSeq: number, command: Command) =>
      operator.submit({ battleId: battle.id, userId: creatorId, expectedSeq, command, now })
    const begin: Command = { kind: 'begin-battle', firstPlayerId: creatorId, missions: 'later' }
    const alone = await send(1, begin)
    const seat = (userId: string) =>
      operator.seatBattlePlayer({ battleId: battle.id, userId, side: 1, by: userId, invite: link!.invite, now })
    await seat(joinerId)
    const begun = await send(1, begin)
    const scored = await send(2, { kind: 'score', category: 'primary', delta: 5 })
    const { battles } = await operator.battleFeed({ scope: 'user', userId: creatorId, limit: 10 })
    expect({
      alone: alone.result.outcome,
      begun: [begun.result.outcome, begun.listed],
      scored: [scored.result.outcome, scored.listed],
      listed: battles.map((row) => [row.battle.id, row.digest.status, row.digest.seats.map((player) => player.army)]),
      drafts: await operator.draftsByUser(creatorId),
      late: await seat(randomUUID()),
    }).toEqual({
      alone: 'refused',
      begun: ['appended', true],
      scored: ['appended', undefined],
      listed: [[battle.id, 'playing', [null, null]]],
      drafts: [],
      late: 'missing',
    })
  })

  it('lets only the creator take a joined player back out before the start', async () => {
    const operator = new ProductOperator(fresh.database)
    const creatorId = randomUUID()
    const joinerId = randomUUID()
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: creatorId,
      draft: true,
      initialCommands: [configure()],
      now: Date.now(),
    })
    const link = await operator.battleInvite(battle.id, creatorId, randomUUID())
    await operator.seatBattlePlayer({ battleId: battle.id, userId: joinerId, side: 1, by: joinerId, invite: link!.invite, now: Date.now() })
    expect([
      await operator.removeBattlePlayer(battle.id, joinerId, creatorId),
      await operator.removeBattlePlayer(battle.id, creatorId, joinerId),
      (await operator.battleForOperator(battle.id)).seats.map((seat) => seat.id),
      await operator.seatBattlePlayer({
        battleId: battle.id,
        userId: joinerId,
        side: 1,
        by: joinerId,
        invite: link!.invite,
        now: Date.now(),
      }),
    ]).toEqual([false, true, [creatorId], 'missing'])
  })

  it('keeps the players a battle named at creation, even once it counts places', async () => {
    const operator = new ProductOperator(fresh.database)
    const creatorId = randomUUID()
    const opponentId = randomUUID()
    const now = Date.now()
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: creatorId,
      opponentIds: [opponentId],
      initialCommands: [configure(null)],
      now,
    })
    const counted = await operator.submit({ battleId: battle.id, userId: creatorId, expectedSeq: 1, command: configure(), now })
    expect([counted.result.outcome, await operator.removeBattlePlayer(battle.id, creatorId, opponentId)]).toEqual(['appended', false])
  })

  it('reopens a listed battle as a draft until its place fills again', async () => {
    const operator = new ProductOperator(fresh.database)
    const creatorId = randomUUID()
    const firstId = randomUUID()
    const secondId = randomUUID()
    const now = Date.now()
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: creatorId,
      draft: true,
      initialCommands: [configure()],
      now,
    })
    const join = async (userId: string) => {
      const link = await operator.battleInvite(battle.id, creatorId, randomUUID())
      await operator.seatBattlePlayer({ battleId: battle.id, userId, side: 1, by: userId, invite: link!.invite, now })
    }
    const send = async (by: string, command: Command) =>
      operator.submit({
        battleId: battle.id,
        userId: by,
        expectedSeq: (await operator.battleForOperator(battle.id)).log.length,
        command,
        now,
      })
    await join(firstId)
    await send(creatorId, attachedRoster())
    const first = await send(firstId, attachedRoster())
    const removed = await operator.removeBattlePlayer(battle.id, creatorId, firstId)
    const reopened = (await operator.battleDraftState(battle.id)).draft
    await join(secondId)
    const again = await send(secondId, attachedRoster())
    expect({
      first: first.listed,
      removed,
      reopened,
      again: again.listed,
      draft: (await operator.battleDraftState(battle.id)).draft,
    }).toEqual({
      first: true,
      removed: true,
      reopened: true,
      again: undefined,
      draft: false,
    })
  })

  it('deletes a draft nobody has changed or joined since the cutoff', async () => {
    const operator = new ProductOperator(fresh.database)
    const creatorId = randomUUID()
    const joinerId = randomUUID()
    const old = () =>
      operator.createBattle({
        id: randomUUID(),
        token: randomUUID(),
        userId: creatorId,
        draft: true,
        initialCommands: [configure()],
        now: 1_000,
      })
    const { battle: idle } = await old()
    const link = await operator.battleInvite(idle.id, creatorId, randomUUID())
    const { battle: joined } = await old()
    const joinedLink = await operator.battleInvite(joined.id, creatorId, randomUUID())
    await operator.seatBattlePlayer({
      battleId: joined.id,
      userId: joinerId,
      side: 1,
      by: joinerId,
      invite: joinedLink!.invite,
      now: 3_000,
    })
    await operator.sweepDrafts(2_000)
    expect([Boolean(link), await operator.battleByToken(idle.token), (await operator.battleByToken(joined.token))?.battle.id]).toEqual([
      true,
      undefined,
      joined.id,
    ])
  })

  it('refuses a faction-only army whose practice place went back to the link after the creator chose it', async () => {
    const operator = new ProductOperator(fresh.database)
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const service = new PraetoriumService(
      repository,
      () => Date.now(),
      () => 0,
    )
    const creatorId = randomUUID()
    const practiceId = randomUUID()
    // Seat history reads each player's profile from the auth database.
    const created = new Date()
    await fresh.database.insert(user).values(
      [creatorId, practiceId].map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: created,
        updatedAt: created,
      })),
    )
    // Its random ID sorts before the `practice-opponent-` accounts the migrations register, so it takes the place.
    await operator.registerPracticeOpponent(practiceId)
    const { battleId, token } = await service.startDraft(creatorId, null)
    await service.playBothSides(token, creatorId)
    const seen = await operator.battleForOperator(battleId)
    const seq = seen.log.length
    // The creator chose the army while the place was still one they played.
    const format = await service.factionOnlyArmyFormat(token, creatorId, creatorId, seq, 2000)
    // Another tab hands the place back to the link; that appends nothing, so the army arrives at the sequence it saw.
    await service.removeBattlePlayer(token, creatorId, practiceId)
    // The append as `service.submit` makes it from its read before the removal, so only the database's own check can refuse it.
    const { result } = await repository.submit({
      battleId,
      userId: creatorId,
      expectedSeq: seq,
      command: factionOnly('Orks'),
      now: Date.now(),
      snapshot: { seats: seen.seats, log: seen.log },
    })
    const reloaded = await operator.battleForOperator(battleId)
    expect({
      format,
      seqAfterRemoval: reloaded.log.length,
      // The database refuses from its live seats; the stale snapshot only classifies the code, so assert the reason.
      outcome: result.outcome,
      reason: result.outcome === 'refused' ? result.reason : null,
      attached: reloaded.log.some((entry) => entry.command.kind === 'attach-roster'),
    }).toEqual({
      format: { limit: 2000, pointsBudget: null },
      seqAfterRemoval: seq,
      outcome: 'refused',
      reason: 'choose a saved list for this battle',
      attached: false,
    })
  })

  it('fills every place of a 2v2 the creator tracks on their device, on a database holding only its migrations', async () => {
    // Its own database, as the suite's holds the practice opponents other tests register by hand.
    const deployed = await freshDatabase()
    try {
      const operator = new ProductOperator(deployed.database)
      const service = new PraetoriumService(
        new ProductRepository(new AccountRepository(deployed.database), operator),
        () => Date.now(),
        () => 0,
      )
      const creatorId = randomUUID()
      const created = new Date()
      await deployed.database.insert(user).values({
        id: creatorId,
        name: 'Creator',
        email: `${creatorId}@example.com`,
        emailVerified: true,
        createdAt: created,
        updatedAt: created,
      })
      const { battle } = await operator.createBattle({
        id: randomUUID(),
        token: randomUUID(),
        userId: creatorId,
        draft: true,
        initialCommands: [configure([2, 2])],
        now: Date.now(),
      })
      await service.playBothSides(battle.token, creatorId)
      const { seats } = await operator.battleForOperator(battle.id)
      // The creator holds one place and plays the other three, so the battle can start once every army is chosen.
      expect({
        sides: seats.map((seat) => seat.side).sort((a, b) => a - b),
        played: seats.filter((seat) => seat.automated).length,
      }).toEqual({
        sides: [0, 0, 1, 1],
        played: 3,
      })
    } finally {
      await deployed.close()
    }
  })
})
