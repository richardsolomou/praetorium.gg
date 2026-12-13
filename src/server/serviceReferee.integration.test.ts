import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import { scoringMoment } from '../core/scoringDraft'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'
import { foldHistory } from './services/battleHistory'

/** The status and words of a refusal the service throws as a `Response`. */
const refusal = (pending: Promise<unknown>) =>
  pending.then(
    () => null,
    async (thrown: Response) => ({ status: thrown.status, text: await thrown.text() }),
  )

describe.skipIf(!process.env.DATABASE_URL)('a group organizer refereeing a game', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /**
   * Olivia owns a group that admits by approval and made Rita an admin. Alice, Bob and Carol are accepted members, Pat
   * still waits to be let in, and Mallory is in no group.
   */
  async function group() {
    const repository = new ProductRepository(new AccountRepository(fresh.database), new ProductOperator(fresh.database))
    const notices: unknown[] = []
    const service = new PraetoriumService(
      repository,
      () => Date.now(),
      () => 0,
      { notify: (sent: readonly unknown[]) => void notices.push(...sent) },
    )
    const names = ['Olivia', 'Rita', 'Alice', 'Bob', 'Carol', 'Pat', 'Mallory'] as const
    const ids = Object.fromEntries(names.map((name) => [name, randomUUID()])) as Record<(typeof names)[number], string>
    const now = new Date()
    await fresh.database
      .insert(user)
      .values(
        Object.entries(ids).map(([name, id]) => ({
          id,
          name,
          email: `${id}@example.com`,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        })),
      )
    const groups = service.groupService
    const { token } = await groups.createGroup(ids.Olivia, {
      name: 'Club night',
      description: '',
      visibility: 'public',
      admission: 'approval',
    })
    for (const id of [ids.Rita, ids.Alice, ids.Bob, ids.Carol, ids.Pat]) await groups.joinGroup(token, id)
    for (const id of [ids.Rita, ids.Alice, ids.Bob, ids.Carol]) await groups.moderateGroupMember(token, ids.Olivia, id, true)
    await groups.setGroupAdmins(token, ids.Olivia, [ids.Rita])
    notices.length = 0
    const groupBattles = async () =>
      (await service.groupResultsService.groupBattles(token, ids.Olivia, {})).battles.map((battle) => battle.token)
    return { service, repository, notices, ids, token, groupBattles }
  }

  /** Rita referees Alice against Bob, fields both armies and begins, so the first scoring prompt is open. */
  async function playing() {
    const setup = await group()
    const { service, ids } = setup
    const { token: battle } = await service.refereeBattle(ids.Rita, {
      groupToken: setup.token,
      sides: [[ids.Alice], [ids.Bob]],
      missionPackId: null,
    })
    const { screen } = await service.seatedBattle(battle, ids.Rita)
    let seq = screen.view.seq
    for (const command of [
      builtRoster('Necrons', ['Warriors']),
      { ...builtRoster('Orks', ['Boyz']), playerId: ids.Bob } as Command,
      { kind: 'begin-battle', firstPlayerId: ids.Alice } as Command,
    ])
      expect((await service.submit(battle, ids.Rita, seq++, command)).result.outcome).toBe('appended')
    const moment = scoringMoment(foldHistory((await setup.repository.battleHistoryByToken(battle))!))!
    return { ...setup, battle, moment }
  }

  it('refuses anyone but an organizer, and any table that is not other accepted members once each', async () => {
    const { service, notices, ids, token, groupBattles } = await group()
    const referee = (by: string, sides: [string[], string[]], groupToken = token) =>
      refusal(service.refereeBattle(by, { groupToken, sides, missionPackId: null }))
    const notOrganizer = { status: 403, text: 'only the group’s organizers can referee a game' }
    expect(await referee(ids.Carol, [[ids.Alice], [ids.Bob]])).toEqual(notOrganizer)
    expect(await referee(ids.Mallory, [[ids.Alice], [ids.Bob]])).toEqual(notOrganizer)
    expect(await referee(ids.Rita, [[ids.Alice], [ids.Bob]], randomUUID())).toEqual(notOrganizer)
    const badSize = { status: 400, text: 'a refereed game seats one or two players a side' }
    expect(await referee(ids.Rita, [[ids.Alice, ids.Bob, ids.Carol], [ids.Olivia]])).toEqual(badSize)
    expect(await referee(ids.Rita, [[ids.Alice], []])).toEqual(badSize)
    const badSeat = { status: 403, text: 'a referee seats other members of the group, each once' }
    for (const sides of [
      [[ids.Rita], [ids.Bob]],
      [[ids.Alice], [ids.Mallory]],
      [[ids.Alice], [ids.Pat]],
      [[ids.Alice, ids.Bob], [ids.Bob]],
    ] as [string[], string[]][])
      expect(await referee(ids.Rita, sides)).toEqual(badSeat)
    expect([await groupBattles(), notices]).toEqual([[], []])
  })

  it('seats the players on their sides for the group, with the referee in no seat', async () => {
    const { service, notices, ids, token, groupBattles } = await group()
    const { token: battle } = await service.refereeBattle(ids.Rita, {
      groupToken: token,
      sides: [[ids.Alice, ids.Carol], [ids.Bob]],
      missionPackId: null,
    })
    expect(await groupBattles()).toEqual([battle])
    expect(notices).toEqual([
      {
        kind: 'battle-created',
        actorId: ids.Rita,
        recipientIds: [ids.Alice, ids.Carol, ids.Bob],
        battleToken: battle,
        sealedEvent: false,
        refereed: true,
      },
    ])
    const seen = async (by: string) => {
      const screen = await service.screen(battle, by)
      if (screen.kind !== 'battle') return screen.kind
      return {
        seats: screen.view.players.map((player) => [player.id, player.side]),
        refereeing: screen.view.refereeing,
        referee: screen.view.referee,
      }
    }
    const seats = [
      [ids.Alice, 0],
      [ids.Carol, 0],
      [ids.Bob, 1],
    ]
    const referee = { id: ids.Rita, name: 'Rita' }
    expect(await seen(ids.Rita)).toEqual({ seats, refereeing: true, referee })
    expect(await seen(ids.Bob)).toEqual({ seats, refereeing: false, referee })
    expect(await seen(ids.Olivia)).toBe('spectator')
    // The referee fields a list for the seat they name, else the opener's; a seated player fields their own.
    expect(await service.refereeFieldsFor(battle, ids.Rita, ids.Bob)).toBe(ids.Bob)
    expect(await service.refereeFieldsFor(battle, ids.Rita)).toBe(ids.Alice)
    expect(await service.refereeFieldsFor(battle, ids.Rita, ids.Olivia)).toBeNull()
    expect(await service.refereeFieldsFor(battle, ids.Bob, ids.Alice)).toBeNull()
  })

  it('shares the referee’s unconfirmed scoring answers with the table, and theirs with the referee', async () => {
    const { service, ids, battle, moment } = await playing()
    const forBob = { moment, playerId: ids.Bob, answers: { 'card-1': [2] } }
    const forAlice = { moment, playerId: ids.Alice, answers: { 'card-2': [1, 1] } }
    expect(await service.saveScoringDraft(battle, ids.Rita, forBob)).toEqual({ outcome: 'saved', updatedAt: expect.any(Number) })
    expect(await service.saveScoringDraft(battle, ids.Alice, forAlice)).toEqual({ outcome: 'saved', updatedAt: expect.any(Number) })
    const both = [forBob, forAlice].map((draft) => ({ ...draft, updatedAt: expect.any(Number) }))
    for (const by of [ids.Rita, ids.Alice, ids.Bob]) expect(new Set(await service.scoringDrafts(battle, by))).toEqual(new Set(both))
    // Answers for a prompt the battle has left are not kept.
    expect(await service.saveScoringDraft(battle, ids.Rita, { ...forBob, moment: 'gone', answers: {} })).toEqual({ outcome: 'stale' })
    expect(new Set(await service.scoringDrafts(battle, ids.Bob))).toEqual(new Set(both))
  })

  it('keeps the scoring answers from organizers who do not referee, and from a referee no longer an organizer', async () => {
    const { service, ids, token, battle, moment } = await playing()
    const draft = { moment, playerId: ids.Bob, answers: { 'card-1': [3] } }
    await service.saveScoringDraft(battle, ids.Rita, draft)
    const notIn = { status: 403, text: 'you are not in this battle' }
    for (const by of [ids.Olivia, ids.Carol]) {
      expect(await refusal(service.saveScoringDraft(battle, by, draft))).toEqual(notIn)
      expect(await refusal(service.scoringDrafts(battle, by))).toEqual(notIn)
    }
    await service.groupService.setGroupAdmins(token, ids.Olivia, [])
    expect(await refusal(service.saveScoringDraft(battle, ids.Rita, { ...draft, answers: {} }))).toEqual(notIn)
    expect(await refusal(service.scoringDrafts(battle, ids.Rita))).toEqual(notIn)
    expect((await service.screen(battle, ids.Rita)).kind).toBe('spectator')
    expect(await service.scoringDrafts(battle, ids.Alice)).toEqual([{ ...draft, updatedAt: expect.any(Number) }])
  })
})
