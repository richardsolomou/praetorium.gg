import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Roster } from '../core/battle'
import { freshDatabase } from '../db/testDatabase'
import { rosterSave } from './rosterSave.fixtures'
import { refusal, seedAccounts, serviceOn } from './service.fixtures'

const NAMES = ['Olivia', 'Alice', 'Bob'] as const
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

  /** Olivia organizes and plays; three players bring two lists each, which must have different detachments. */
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
    for (const id of [ids.Alice, ids.Bob]) await groups.joinGroup(token, id)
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
    return { service, groups, notices, ids, token, read, seal, publish, pick, score }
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

  it('refuses a list that repeats a detachment, and waits for every list before it starts', async () => {
    const { ids, seal, publish } = await draft()
    expect(await seal(ids.Alice, 1, 'first')).toBe('sealed')
    expect(await seal(ids.Alice, 2, 'first')).toBe('repeats')
    for (const id of [ids.Olivia, ids.Bob]) await seal(id, 1, 'first')
    expect(await refusal(publish())).toMatchObject({ status: 409 })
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
    if (outsider !== ids.Olivia) expect(await refusal(pick(b, key, 1, outsider))).toMatchObject({ status: 403 })
    expect(await pick(b, key, 1)).toEqual({ revealed: true })
    expect(await seen(outsider)).toMatchObject({ lists: [2, 1] })
    expect(await refusal(pick(a, key, 1))).toMatchObject({ status: 409 })
  })

  it('eliminates the list that lost, pairs the next round only once this one is finished, and brings the lists chosen', async () => {
    const { service, groups, notices, token, key, a, b, ids, read, pick, score } = await published()
    await pick(a, key, 2)
    await pick(b, key, 1)
    expect(await refusal(groups.startLeagueRound(token, ids.Olivia, 2))).toMatchObject({ status: 409 })
    await score(key, [60, 40])
    const { elimination, fixtures } = await read()
    expect(elimination!.table.find((row) => row.userId === b)!.lists).toEqual([{ round: 1, by: a }, null])
    const { screen } = await service.seatedBattle(fixtures.find((fixture) => fixture.key === key)!.battleToken!, a)
    expect(Object.fromEntries(screen.view.players.map((player) => [player.id, player.roster?.name]))).toEqual({
      [a]: 'second',
      [b]: 'first',
    })
    // Its organizers are told the round waits on them, once.
    await groups.announceFinishedLeagueRounds()
    await groups.announceFinishedLeagueRounds()
    expect(notices.filter((notice) => (notice as { kind: string }).kind === 'group-league-round-finished')).toEqual([
      { kind: 'group-league-round-finished', actorId: '', recipientIds: [ids.Olivia], groupToken: token, round: 1 },
    ])
    await groups.startLeagueRound(token, ids.Olivia, 2)
    expect(await refusal(groups.startLeagueRound(token, ids.Olivia, 2))).toMatchObject({ status: 409 })
    // The player down to one list has it chosen for them.
    const next = (await read()).fixtures.find((fixture) => fixture.round === 2 && [fixture.aId, fixture.bId].includes(b))!
    if (next.bId) expect(next.pickedIds).toContain(b)
    expect(await refusal(pick(b, next.key!, 1))).toMatchObject({ status: 409 })
  })

  it('announces a winner only once one player has a list left, and keeps the result when the next league starts', async () => {
    const { service, groups, notices, token, ids, read, pick, score } = await published()
    const announced = () => notices.filter((notice) => (notice as { kind: string }).kind === 'group-league-complete').length
    for (let round = 1; round <= 10; round++) {
      const { fixtures, elimination, complete } = await read()
      if (complete) break
      await groups.announceCompleteLeagues()
      expect(announced()).toBe(0)
      for (const fixture of fixtures.filter((candidate) => candidate.round === round && candidate.bId)) {
        for (const id of [fixture.aId, fixture.bId!])
          if (!fixture.pickedIds.includes(id))
            await pick(id, fixture.key!, elimination!.table.find((row) => row.userId === id)!.lists.indexOf(null) + 1)
        // Olivia never loses.
        await score(fixture.key!, fixture.bId === ids.Olivia ? [40, 60] : [60, 40])
      }
      if (!(await read()).complete) await groups.startLeagueRound(token, ids.Olivia, round + 1)
    }
    expect(await read()).toMatchObject({ complete: true, winnerIds: [ids.Olivia] })
    await groups.announceCompleteLeagues()
    expect(announced()).toBe(1)
    await groups.nextLeague(token, ids.Olivia)
    expect(await read()).toMatchObject({ published: false, elimination: { listsEach: 2, variety: 'detachments' }, players: [] })
    expect((await service.groupResultsService.groupPastLeagues(token, ids.Olivia))![0]!.winners).toEqual(['Olivia'])
  })
})
