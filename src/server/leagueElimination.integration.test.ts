import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Roster } from '../core/battle'
import { freshDatabase } from '../db/testDatabase'
import { rosterSave } from './rosterSave.fixtures'
import { refusal, seedAccounts, serviceOn } from './service.fixtures'

const NAMES = ['Olivia', 'Alice', 'Bob', 'Carol'] as const
type Name = (typeof NAMES)[number]

const army = (detachment: string): Roster => ({
  name: detachment,
  text: detachment,
  built: {
    catalogueId: 'test',
    revision: 'test',
    limit: 2_000,
    detachment: null,
    disposition: null,
    detachmentIds: [detachment],
    waivedRules: [],
    picks: [],
    units: [{ key: 'squad', name: 'Squad', points: 80, models: 5, group: 'character', warlord: true }],
  },
})

describe.skipIf(!process.env.DATABASE_URL)('a list elimination league', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** Olivia organizes and plays; four players bring two lists each, which must have different detachments. */
  async function draft() {
    const { operator, repository, service, notices } = serviceOn(fresh.database)
    const ids = Object.fromEntries(NAMES.map((name) => [name, randomUUID()])) as Record<Name, string>
    await seedAccounts(fresh.database, ids)
    const groups = service.groupService
    const { token } = await groups.createGroup(ids.Olivia, {
      name: 'Tuesdays',
      description: '',
      visibility: 'private',
      admission: 'automatic',
    })
    for (const id of [ids.Alice, ids.Bob, ids.Carol]) await groups.joinGroup(token, id)
    await service.sealedEventService.startSealedLeague(ids.Olivia, {
      groupToken: token,
      rosterLimit: 2_000,
      pointsBudget: null,
      allowances: [],
      elimination: { listsEach: 2, variety: 'detachments' },
    })
    const read = async (viewerId = ids.Olivia) => (await service.groupResultsService.groupLeague(token, viewerId))!
    const seal = async (userId: string, list: number, detachment: string) => {
      const [rosterId, now] = [randomUUID(), Date.now()]
      await operator.saveRoster(rosterSave({ id: rosterId, userId, limit: 2_000, now }))
      const event = (await read()).elimination!.games[list - 1]!
      const roster = {
        rosterId,
        rosterName: detachment,
        rosterLimit: 2_000,
        rosterUpdatedAt: now,
        snapshot: JSON.stringify(army(detachment)),
      }
      return (await repository.submitSealedEventRoster({ token: event.token, userId, ...roster, now })).outcome
    }
    const publish = async () => {
      const { seed, players } = await read()
      return groups.publishLeague(token, ids.Olivia, { seed: seed!, playerIds: players.map(({ userId }) => userId) })
    }
    const pick = (userId: string, fixture: string, list: number, actorId = userId) =>
      groups.pickLeagueList(token, actorId, { userId, fixture, list })
    const score = (fixture: string, vp: [number, number]) => service.reportFixtureResult(token, fixture, vp, null, ids.Olivia)
    return { service, operator, repository, groups, notices, ids, token, read, seal, publish, pick, score }
  }

  async function published() {
    const league = await draft()
    for (const id of Object.values(league.ids)) {
      await league.seal(id, 1, 'first')
      await league.seal(id, 2, 'second')
    }
    await league.publish()
    const fixture = (await league.read()).fixtures.find((candidate) => candidate.bId !== null)!
    const outsider = Object.values(league.ids).find((id) => id !== fixture.aId && id !== fixture.bId)!
    return { ...league, key: fixture.key!, a: fixture.aId, b: fixture.bId!, outsider }
  }

  type League = Awaited<ReturnType<typeof published>>
  /** Every player who still has to brings their first list left, and `a` wins each game. */
  async function playRound({ read, pick, score }: League, round: number) {
    const { fixtures, elimination } = await read()
    for (const fixture of fixtures.filter((candidate) => candidate.round === round && candidate.status === 'open')) {
      for (const id of [fixture.aId, fixture.bId!])
        if (!fixture.pickedIds.includes(id))
          await pick(id, fixture.key!, elimination!.table.find((row) => row.userId === id)!.lists.indexOf(null) + 1)
      await score(fixture.key!, [60, 40])
    }
  }
  const kinds = (notices: readonly unknown[], kind: string) => notices.filter((notice) => (notice as { kind: string }).kind === kind)

  it('refuses a list that repeats a detachment, and reveals none until everybody has sealed all of theirs', async () => {
    const { service, ids, read, seal, publish } = await draft()
    expect(await seal(ids.Alice, 1, 'first')).toBe('sealed')
    expect(await seal(ids.Alice, 2, 'first')).toBe('repeats')
    for (const id of [ids.Olivia, ids.Bob, ids.Carol]) await seal(id, 1, 'first')
    expect(await refusal(publish())).toMatchObject({ status: 409 })
    const { token } = (await read()).elimination!.games[0]!
    expect(await service.sealedEventService.sealedEventRoster(token, ids.Alice, undefined, ids.Bob)).toBeNull()
  })

  it('keeps a choice to its player until both have chosen, then holds both', async () => {
    const { key, a, b, outsider, ids, read, pick, score } = await published()
    const seen = async (viewerId: string) => {
      const fixture = (await read(viewerId)).fixtures.find((candidate) => candidate.key === key)!
      return { lists: fixture.lists, own: fixture.ownList, picked: fixture.pickedIds }
    }
    await pick(a, key, 2)
    expect(await seen(a)).toEqual({ lists: null, own: 2, picked: [a] })
    expect(await seen(b)).toEqual({ lists: null, own: null, picked: [a] })
    expect(await refusal(score(key, [60, 40]))).toMatchObject({ status: 409 })
    const stranger = Object.values(ids).find((id) => id !== ids.Olivia && id !== a && id !== b)!
    expect(await refusal(pick(b, key, 1, stranger))).toMatchObject({ status: 403 })
    // An organizer stands in only for a player who hasn't chosen.
    if (a !== ids.Olivia) expect(await refusal(pick(a, key, 1, ids.Olivia))).toMatchObject({ status: 409 })
    expect(await pick(b, key, 1)).toEqual({ revealed: true })
    expect(await seen(outsider)).toMatchObject({ lists: [2, 1] })
    expect(await refusal(pick(a, key, 1))).toMatchObject({ status: 409 })
  })

  it('eliminates the list that lost and pairs the next round only once this one is finished', async () => {
    const league = await published()
    const { service, groups, notices, token, key, a, b, ids, read, pick, score } = league
    await pick(a, key, 2)
    await pick(b, key, 1)
    await score(key, [60, 40])
    expect(await refusal(groups.startLeagueRound(token, ids.Olivia, 2))).toMatchObject({ status: 409 })
    const { elimination, fixtures } = await read()
    expect(elimination!.table.find((row) => row.userId === b)!.lists).toEqual([{ round: 1, by: a }, null])
    const { screen } = await service.seatedBattle(fixtures.find((fixture) => fixture.key === key)!.battleToken!, a)
    expect(Object.fromEntries(screen.view.players.map((player) => [player.id, player.roster?.name]))).toEqual({
      [a]: 'second',
      [b]: 'first',
    })
    await playRound(league, 1)
    // Its organizers are told the round waits on them, once.
    await groups.announceFinishedLeagueRounds()
    await groups.announceFinishedLeagueRounds()
    expect(kinds(notices, 'group-league-round-finished')).toEqual([
      { kind: 'group-league-round-finished', actorId: '', recipientIds: [ids.Olivia], groupToken: token, round: 1 },
    ])
    notices.length = 0
    await groups.startLeagueRound(token, ids.Olivia, 2)
    expect(await refusal(groups.startLeagueRound(token, ids.Olivia, 2))).toMatchObject({ status: 409 })
    // The two who lost meet with one list each, so both are chosen for them and their game can start.
    const last = (await read()).fixtures.find((fixture) => fixture.round === 2 && [fixture.aId, fixture.bId].includes(b))!
    expect(last.lists).toHaveLength(2)
    expect(kinds(notices, 'group-league-round')).toContainEqual(
      expect.objectContaining({ ready: true, recipientIds: expect.arrayContaining([last.aId, last.bId]) }),
    )
  })

  it('takes back a choice that a corrected result has put out', async () => {
    const league = await published()
    const { operator, repository, groups, token, key, a, b, ids, read, pick } = league
    await playRound(league, 1)
    await groups.startLeagueRound(token, ids.Olivia, 2)
    const next = (await read()).fixtures.find((fixture) => fixture.round === 2 && [fixture.aId, fixture.bId].includes(a))!
    await pick(a, next.key!, 1)
    await pick(next.aId === a ? next.bId! : next.aId, next.key!, 1)
    // Round 1 was entered the wrong way round, so the list `a` won with is out after all.
    const battleToken = (await read()).fixtures.find((fixture) => fixture.key === key)!.battleToken!
    const { battle } = (await repository.battleByToken(battleToken))!
    const { log } = await operator.battleForOperator(battle.id)
    await operator.submit({
      battleId: battle.id,
      userId: ids.Olivia,
      expectedSeq: log.length,
      command: { kind: 'reopen-battle' },
      now: Date.now(),
    })
    await league.score(key, [40, 60])
    const { fixtures, elimination } = await read()
    expect(elimination!.table.find((row) => row.userId === a)!.lists).toEqual([{ round: 1, by: b }, null])
    expect(fixtures.find((fixture) => fixture.key === next.key)).toMatchObject({ lists: null })
    expect(await refusal(league.score(next.key!, [60, 40]))).toMatchObject({ status: 409 })
    expect(await pick(a, next.key!, 2)).toEqual({ revealed: true })
  })

  it('reveals neither choice while a chosen list is away for correction', async () => {
    const { service, key, a, b, ids, read, pick, seal } = await published()
    await pick(a, key, 2)
    const { token } = (await read()).elimination!.games[1]!
    await service.sealedEventService.unsealSealedEventRoster(token, ids.Olivia, a)
    expect(await refusal(pick(b, key, 1))).toMatchObject({ status: 409 })
    expect((await read(b)).fixtures.find((fixture) => fixture.key === key)).toMatchObject({ lists: null })
    expect(await seal(a, 2, 'third')).toBe('sealed')
    expect(await pick(b, key, 1)).toEqual({ revealed: true })
  })

  it('plays on without a player whose account is deleted', async () => {
    const league = await published()
    const { operator, groups, token, ids, read } = league
    const leaving = (await read()).fixtures.flatMap((fixture) => [fixture.aId, fixture.bId!]).find((id) => id !== ids.Olivia)!
    await operator.deleteUserData(leaving)
    await playRound(league, 1)
    await groups.startLeagueRound(token, ids.Olivia, 2)
    expect((await read()).fixtures.some((fixture) => fixture.round === 2 && [fixture.aId, fixture.bId].includes(leaving))).toBe(false)
  })

  it('announces a winner only once one player has a list left, and keeps the result when the next league starts', async () => {
    const league = await published()
    const { service, operator, groups, notices, token, ids, read } = league
    for (let round = 1; round <= 12; round++) {
      await playRound(league, round)
      if ((await read()).complete) break
      await groups.announceCompleteLeagues()
      expect(kinds(notices, 'group-league-complete')).toEqual([])
      expect((await operator.achievementFacts(ids.Olivia)).leaguesRun).toEqual([])
      await groups.startLeagueRound(token, ids.Olivia, round + 1)
    }
    const { complete, winnerIds, players } = await read()
    expect(complete).toBe(true)
    await groups.announceCompleteLeagues()
    expect(kinds(notices, 'group-league-complete')).toHaveLength(1)
    expect((await operator.achievementFacts(ids.Olivia)).leaguesRun).toHaveLength(1)
    const last = (await read()).fixtures.findLast((fixture) => fixture.battleToken !== null)!
    await groups.nextLeague(token, ids.Olivia)
    // The ended league's winner folds from its battles, so its players can no longer reopen or delete one.
    const { battle } = (await league.repository.battleByToken(last.battleToken!))!
    const { log } = await operator.battleForOperator(battle.id)
    const command = { kind: 'reopen-battle' as const }
    const reopened = await operator.submit({ battleId: battle.id, userId: last.aId, expectedSeq: log.length, command, now: Date.now() })
    expect(reopened.result.outcome).toBe('refused')
    expect(await operator.deleteBattle(battle.id, last.aId)).toBe(false)
    expect(await read()).toMatchObject({ published: false, elimination: { listsEach: 2, variety: 'detachments' }, players: [] })
    const winner = players.find((player) => player.userId === winnerIds[0])!
    expect((await service.groupResultsService.groupPastLeagues(token, ids.Olivia))![0]!.winners).toEqual([winner.name])
  })
})
