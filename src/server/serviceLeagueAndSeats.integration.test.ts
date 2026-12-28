import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import { freshDatabase } from '../db/testDatabase'
import { configure, refusal, seedAccounts, serviceOn } from './service.fixtures'

describe.skipIf(!process.env.DATABASE_URL)('league scores, accounts and practice seats through the service', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** Olivia, Alice, Bob, Carol, Mallory and Practice hold accounts. */
  async function accounts() {
    const { operator, service } = serviceOn(fresh.database)
    const names = ['Olivia', 'Alice', 'Bob', 'Carol', 'Mallory', 'Practice'] as const
    const ids = Object.fromEntries(names.map((name) => [name, randomUUID()])) as Record<(typeof names)[number], string>
    await seedAccounts(fresh.database, ids)
    return { service, operator, ids }
  }

  /**
   * Olivia organizes a group whose league seats Alice, Bob and Carol, so each round has one fixture and one bye. Mallory
   * is in no group.
   */
  async function league() {
    const { service, operator, ids } = await accounts()
    const groups = service.groupService
    const { token } = await groups.createGroup(ids.Olivia, {
      name: 'Tuesday games',
      description: '',
      visibility: 'public',
      admission: 'automatic',
    })
    await groups.drawLeague(token, ids.Olivia)
    for (const id of [ids.Alice, ids.Bob, ids.Carol]) {
      await groups.joinGroup(token, id)
      await groups.joinLeague(token, id)
    }
    const read = async () => (await service.groupResultsService.groupLeague(token, ids.Olivia))!
    const draft = await read()
    await groups.publishLeague(token, ids.Olivia, { seed: draft.seed!, playerIds: draft.players.map(({ userId }) => userId) })
    const { fixtures } = await read()
    const played = fixtures.find((fixture) => fixture.round === 1 && fixture.bId !== null)!
    const bye = fixtures.find((fixture) => fixture.round === 1 && fixture.bId === null)!
    const fixtureFor = async (key: string) => (await read()).fixtures.find((fixture) => fixture.key === key)!
    return { service, operator, ids, token, played, bye, fixtureFor, read }
  }

  it('finishes an unstarted fixture with the organizer’s score, in the order the fixture seats its players', async () => {
    const { service, ids, token, played, fixtureFor, read } = await league()
    expect(played).toMatchObject({ status: 'open', battleToken: null, battle: null })
    await service.reportFixtureResult(token, played.key!, [72, 45], null, ids.Olivia)
    const reported = await fixtureFor(played.key!)
    expect(reported).toMatchObject({ status: 'finished', battle: { status: 'finished', scores: [72, 45] } })
    // The battle seats the fixture's two players, not the organizer, and its result reaches the league's table.
    const { screen } = await service.seatedBattle(reported.battleToken!, played.bId!)
    expect(new Set(screen.view.players.map((player) => player.id))).toEqual(new Set([played.aId, played.bId]))
    expect((await read()).table.find((row) => row.userId === played.aId)).toMatchObject({ played: 1, won: 1, vp: 72 })
    expect(await refusal(service.seatedBattle(reported.battleToken!, ids.Olivia))).toEqual({
      status: 403,
      text: 'you are not in this battle',
    })
  })

  it('reports the score of a fixture its players started, on the battle they started', async () => {
    const { service, ids, token, played, fixtureFor } = await league()
    const { token: battleToken } = await service.createBattle(played.aId, {
      opponentIds: [played.bId!],
      missionPackId: null,
      groupToken: token,
      fixture: played.key!,
    })
    expect(await fixtureFor(played.key!)).toMatchObject({ battleToken, battle: { status: 'setup' } })
    await service.reportFixtureResult(token, played.key!, [30, 30], null, ids.Olivia)
    expect(await fixtureFor(played.key!)).toMatchObject({ battleToken, battle: { status: 'finished', scores: [30, 30] } })
  })

  it('keeps a started fixture in its league’s group, whichever way a player tries to move it out', async () => {
    const { service, ids, token, played, read } = await league()
    // The three also share a second group, so membership alone would let the battle move.
    const other = await service.groupService.createGroup(ids.Olivia, {
      name: 'Other games',
      description: '',
      visibility: 'public',
      admission: 'automatic',
    })
    for (const id of [played.aId, played.bId!]) await service.groupService.joinGroup(other.token, id)
    const { token: battleToken } = await service.createBattle(played.aId, {
      opponentIds: [played.bId!],
      missionPackId: null,
      groupToken: token,
      fixture: played.key!,
    })
    // A battle of theirs outside the league may still choose either group.
    const { token: elsewhere } = await service.createBattle(played.aId, {
      opponentIds: [played.bId!],
      missionPackId: null,
      groupToken: other.token,
    })
    const view = async () => (await service.seatedBattle(battleToken, played.aId)).screen.view
    const { seq, groupId, undoable } = await view()
    const otherId = (await service.groupResultsService.battleGroups(elsewhere, played.aId)).options.find(
      (group) => group.token === other.token,
    )!.id
    // Creating the battle put it in the group, so undoing that is a way out too.
    const moves: Command[] = [
      { kind: 'set-battle-group', groupId: null },
      { kind: 'set-battle-group', groupId: otherId },
      { kind: 'undo', target: undoable! },
    ]
    for (const command of moves) {
      // Sent live, as the page and an assistant do, and from a device's offline queue.
      const queued = { operationId: randomUUID(), fingerprint: 'f'.repeat(64), recordedAt: Date.now() }
      for (const sync of [undefined, queued])
        expect((await service.submit(battleToken, played.aId, seq, command, null, sync)).result).toMatchObject({
          outcome: 'refused',
          code: 'league-group-locked',
        })
    }
    expect(await service.groupResultsService.battleGroups(battleToken, played.aId)).toMatchObject({
      locked: true,
      options: [{ id: groupId }],
    })
    // Nothing was written, and the battle plays on.
    expect(await view()).toMatchObject({ seq, groupId })
    expect((await read()).fixtures.find((fixture) => fixture.key === played.key)).toMatchObject({ battleToken })
  })

  it('keeps a fixture in its league’s group when somebody outside it takes a seat added later', async () => {
    const { service, operator, ids, token, played } = await league()
    const players = { opponentIds: [played.bId!], missionPackId: 'pack', groupToken: token, fixture: played.key! }
    const { token: battleToken, battleId } = await service.createBattle(played.aId, players)
    const { log } = await operator.battleForOperator(battleId)
    const command = configure({ missionPackId: 'pack', teamBattle: true, playerCount: 3, places: [2, 1] })
    await operator.submit({ battleId, userId: played.aId, expectedSeq: log.length, command, now: Date.now() })
    await service.joinBattle((await service.shareBattle(battleToken, played.aId)).invite, ids.Mallory, 0)
    expect((await service.groupResultsService.battleGroups(battleToken, played.aId)).current?.token).toBe(token)
  })

  it('takes a fixture’s score once, and refuses a second report', async () => {
    const { service, ids, token, played, fixtureFor } = await league()
    await service.reportFixtureResult(token, played.key!, [60, 20], null, ids.Olivia)
    expect(await refusal(service.reportFixtureResult(token, played.key!, [20, 60], null, ids.Olivia))).toEqual({
      status: 409,
      text: 'the battle is over',
    })
    expect(await fixtureFor(played.key!)).toMatchObject({ battle: { scores: [60, 20] } })
  })

  it('refuses anyone but the group’s organizers, and a fixture the league does not play', async () => {
    const { service, ids, token, played, bye, fixtureFor } = await league()
    const notOrganizer = { status: 403, text: 'only the group’s organizers can enter a league score' }
    for (const by of [played.aId, ids.Mallory])
      expect(await refusal(service.reportFixtureResult(token, played.key!, [50, 40], null, by))).toEqual(notOrganizer)
    expect(await refusal(service.reportFixtureResult(randomUUID(), played.key!, [50, 40], null, ids.Olivia))).toEqual(notOrganizer)
    const noFixture = { status: 404, text: 'no such fixture in this league' }
    for (const key of [bye.key!, 'no-such-fixture'])
      expect(await refusal(service.reportFixtureResult(token, key, [50, 40], null, ids.Olivia))).toEqual(noFixture)
    // Nothing above started a battle for the fixture.
    expect(await fixtureFor(played.key!)).toMatchObject({ status: 'open', battleToken: null })
  })

  it('moves unstarted rounds with their fixtures’ keys, and refuses a stale page, a started round and non-organizers', async () => {
    const { service, ids, token, fixtureFor, read } = await league()
    const groups = service.groupService
    const before = (await read()).fixtures
    const game = (round: number) => before.find((fixture) => fixture.round === round && fixture.bId !== null)!
    const seen = [1, 2, 3].map((round) => before.find((fixture) => fixture.round === round)!.key!)
    await groups.reorderLeagueRounds(token, ids.Olivia, [1, 3, 2], seen)
    expect(await fixtureFor(game(3).key!)).toMatchObject({ round: 2, aId: game(3).aId, bId: game(3).bId })
    expect(await fixtureFor(game(2).key!)).toMatchObject({ round: 3, aId: game(2).aId, bId: game(2).bId })
    // The same save from the page read before the move would swap the rounds back, so it is refused.
    expect(await refusal(groups.reorderLeagueRounds(token, ids.Olivia, [1, 3, 2], seen))).toEqual({
      status: 409,
      text: 'the rounds changed while you were reordering them; check them again',
    })
    // A score entered from that page still reaches the pair it showed, now playing in round 2, which then can't move.
    await service.reportFixtureResult(token, game(3).key!, [40, 20], null, ids.Olivia)
    expect(await fixtureFor(game(3).key!)).toMatchObject({ round: 2, status: 'finished', aId: game(3).aId })
    const current = (await read()).fixtures
    const latest = [1, 2, 3].map((round) => current.find((fixture) => fixture.round === round)!.key!)
    expect(await refusal(groups.reorderLeagueRounds(token, ids.Olivia, [1, 3, 2], latest))).toEqual({
      status: 409,
      text: 'a round with a game started or scored can’t move, and no round can move past it',
    })
    expect(await refusal(groups.reorderLeagueRounds(token, game(1).aId, [2, 1, 3], latest))).toEqual({
      status: 403,
      text: 'only the group’s organizers can reorder rounds',
    })
  })

  it('reads an account by its id, and nothing for an id with no account', async () => {
    const { service, ids } = await accounts()
    expect(await service.userById(ids.Alice)).toMatchObject({ id: ids.Alice, name: 'Alice', email: `${ids.Alice}@example.com` })
    expect(await service.userById(randomUUID())).toBeUndefined()
  })

  it('names a seat its creator plays by the army it brings, never by the practice account behind it', async () => {
    const { service, operator, ids } = await accounts()
    // A practice opponent nobody signs in to. Its random ID sorts before the `practice-opponent-` accounts the migrations
    // register, so it is the one that takes the place.
    await operator.registerPracticeOpponent(ids.Practice)
    const { battleId, token } = await service.startDraft(ids.Alice, null)
    const { invite } = await service.shareBattle(token, ids.Alice)
    await service.playBothSides(token, ids.Alice)
    const names = async () => (await service.battleInvitation(invite, ids.Alice))!.sides.map((side) => side.map(({ name }) => name))
    expect(await names()).toEqual([['Alice'], ['Opponent']])
    const army: Command = { ...builtRoster('Orks', ['Boyz']), playerId: ids.Practice }
    const { log } = await operator.battleForOperator(battleId)
    const { result } = await operator.submit({ battleId, userId: ids.Alice, expectedSeq: log.length, command: army, now: Date.now() })
    expect(result.outcome).toBe('appended')
    expect(await names()).toEqual([['Alice'], ['Orks']])
  })
})
