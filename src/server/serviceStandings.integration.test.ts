import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { battleDigest } from '../core/battleDigest'
import { reduceBattle, type Command } from '../core/battle'
import { ALICE, BOB, CAROL, builtRoster } from '../core/battle.fixtures'
import { byId } from '../core/collections'
import { battleFoldArgs } from '../core/offlineBattle'
import { standings } from '../core/standings'
import { rosterPlayHistory } from '../core/rosterPlays'
import { playedBattle } from './standingsRefresh'
import { battleSummary, type BattleFaction } from '../shared/battleSummary'
import { freshDatabase } from '../db/testDatabase'
import { user } from '../db/authSchema'
import {
  battleImports,
  battleUsers,
  derivedState,
  eventBattles,
  groupLeaguePlayers,
  groupLeagues,
  groupMembers,
  groups,
  roundPairings,
  sealedEventEntries,
  sealedEvents,
  squadMatches,
  tournaments,
} from '../db/schema'
import { workspaceScreen } from '../shared/workspaceBattle'
import { PraetoriumService } from './service'
import { ProductOperator } from './productOperator'
import { ProductRepository, type BattleHistory } from './productRepository'
import type { AccountRepository } from './accountRepository'

const DAVE = 'dave'
const NOW = Date.UTC(2026, 9, 1)
const FACTIONS: BattleFaction[] = [
  { id: 'cat', slug: 'death-guard', displayName: 'Death Guard', icon: null },
  { id: 'necrons', slug: 'necrons', displayName: 'Necrons', icon: null },
]

let fresh: Awaited<ReturnType<typeof freshDatabase>>

/** The product store behind the real repository, with accounts named from `names`. */
function product() {
  const operator = new ProductOperator(fresh.database)
  const names = new Map<string, string>()
  const accounts = {
    profilesByIds: async (ids: readonly string[]) => new Map(ids.map((id) => [id, { id, name: names.get(id) ?? id, image: null }])),
    namesByIds: async () => new Map(),
    userById: async (id: string) => ({ id, createdAt: new Date(NOW) }),
  } as unknown as AccountRepository
  const repository = new ProductRepository(accounts, operator)
  const service = new PraetoriumService(
    repository,
    () => NOW,
    () => 0,
    undefined,
    async () => FACTIONS,
  )
  const ids: string[] = []
  const send = async (id: string, by: string, expectedSeq: number, command: Command, now: number) =>
    expect((await operator.submit({ battleId: id, userId: by, expectedSeq, command, now })).result.outcome).toBe('appended')
  /** A battle `loser` concedes to `winner`, its commands at `at`, both fielding `catalogueId`, saved as `<id>-<name>` unless `unsaved`. */
  const conceded = async (id: string, winner: string, loser: string, at: number, catalogueId = 'cat', unsaved = false) => {
    const roster = (name: string): Command => {
      const command = builtRoster(name, ['Plague Marines'])
      if (command.kind !== 'attach-roster') throw new Error('Expected a roster.')
      const saved = unsaved ? {} : { id: `${id}-${name}` }
      return { ...command, roster: { ...command.roster, ...saved, built: { ...command.roster.built!, catalogueId } } }
    }
    ids.push(id)
    await operator.createBattle({ id, token: `${id}-token`, userId: winner, opponentIds: [loser], now: at })
    await send(id, winner, 0, roster('Winner army'), at)
    await send(id, loser, 1, roster('Loser army'), at)
    await send(id, winner, 2, { kind: 'begin-battle', firstPlayerId: winner }, at)
    await send(id, winner, 3, { kind: 'end-battle', reason: 'conceded', concededBy: loser }, at)
  }
  const reopen = (id: string, by: string, at: number) => send(id, by, 4, { kind: 'reopen-battle' }, at)
  /** Every battle still held, as the leaderboard would rate it from scratch. */
  const replay = async (exclude: string[] = []) => {
    const held: BattleHistory[] = await repository.battlesByIds(ids)
    return standings(
      held.map((history) =>
        battleSummary(
          { ...history, players: history.players.map((player) => ({ ...player, name: names.get(player.id) ?? player.name })) },
          battleDigest(reduceBattle(...battleFoldArgs(history.players, history.log)), history.log),
          null,
          null,
          byId(FACTIONS),
        ),
      ),
      { exclude, now: NOW },
    )
  }
  const tables = (answer: Awaited<ReturnType<typeof service.standingsService.standings>>) => ({
    overall: answer.overall.rows,
    factions: answer.factions.map((table) => table.rows),
  })
  const replayed = (expected: Awaited<ReturnType<typeof replay>>) => ({
    overall: expected.overall,
    factions: expected.factions.map((table) => table.rows),
  })
  return { service, operator, repository, names, conceded, reopen, replay, tables, replayed }
}

describe.skipIf(!process.env.DATABASE_URL)('standings', () => {
  beforeEach(async () => {
    fresh = await freshDatabase()
    // Medals are read only for players with an account.
    const at = new Date(NOW)
    await fresh.database.insert(user).values(
      [ALICE, BOB, CAROL, DAVE].map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: at,
        updatedAt: at,
      })),
    )
    // The store stamps what it records with the server clock, so only Date is faked and the database driver's timers still run.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(async () => {
    vi.useRealTimers()
    await fresh?.close()
  })

  it('rates the same after changes as a full replay of every log', async () => {
    const { service, operator, names, conceded, reopen, replay, tables, replayed } = product()
    await conceded('one', ALICE, BOB, NOW - 4_000)
    await conceded('two', BOB, CAROL, NOW - 3_000)
    await conceded('three', CAROL, ALICE, NOW - 2_000)
    await service.standingsService.standings()
    await reopen('one', ALICE, NOW - 1_000)
    await conceded('four', DAVE, ALICE, NOW)
    await operator.deleteBattle('two', BOB)
    names.set(CAROL, 'Caz')
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('rates a battle begun without its armies only once it has dealt its missions', async () => {
    const { service, operator } = product()
    const cards = { stratagems: [], secondaries: [], secondaryDeck: [{ key: 'a', name: 'A' }], primary: { key: 'p', name: 'P' } }
    const prep = { ...cards, secondaryMode: 'tactical' as const }
    const midway = async (id: string, dealt: boolean) => {
      await operator.createBattle({ id, token: `${id}-token`, userId: ALICE, opponentIds: [BOB], now: NOW })
      const commands: [string, Command][] = [
        [
          ALICE,
          {
            kind: 'configure-battle',
            limit: null,
            missionPackId: 'pack',
            terrainLayoutId: null,
            twistId: null,
            sizeFromSides: true,
            clockLimitMinutes: null,
          },
        ],
        [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE, missions: 'later' }],
        [ALICE, { kind: 'score', category: 'primary', delta: 5 }],
        [ALICE, builtRoster('Ours', ['Plague Marines'])],
        [BOB, builtRoster('Theirs', ['Plague Marines'])],
        ...(dealt ? [[ALICE, { kind: 'set-prep', ...prep, deals: { ...prep, playerId: BOB } }] satisfies [string, Command]] : []),
        [ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }],
      ]
      for (const [at, [by, command]] of commands.entries())
        expect((await operator.submit({ battleId: id, userId: by, expectedSeq: at, command, now: NOW })).result.outcome).toBe('appended')
    }
    await midway('by-hand', false)
    expect((await service.standingsService.standings()).overall.rows).toEqual([])
    // Its page reads the same whether or not an administrator also keeps it off, so nothing in the answer tells why.
    const shown = async () => [
      await service.screen('by-hand-token', null),
      (await service.battleWorkspace('by-hand-token', ALICE)).workspace,
    ]
    const byHand = await shown()
    expect(byHand).toMatchObject([{ view: { offLeaderboard: true } }, { offLeaderboard: true }])
    await service.adminLeaderboardService.rankBattle('by-hand-token', false, DAVE)
    expect(await shown()).toEqual(byHand)
    await midway('dealt', true)
    expect((await service.standingsService.standings()).overall.rows.map((row) => [row.id, row.battles, row.won])).toEqual([
      [ALICE, 1, 1],
      [BOB, 1, 0],
    ])
  })

  it('leaves a score entered for a game not tracked here off the leaderboard, and says so on its page', async () => {
    const { service, operator, conceded, tables } = product()
    await conceded('played', ALICE, BOB, NOW - 1_000)
    const before = tables(await service.standingsService.standings())
    await operator.createBattle({
      id: 'entered',
      token: 'entered-token',
      userId: BOB,
      opponentIds: [ALICE],
      initialCommands: [
        builtRoster('Theirs', ['Plague Marines']),
        { ...builtRoster('Ours', ['Plague Marines']), playerId: ALICE } as Command,
        { kind: 'lock-sealed-event-rosters', sealedEventToken: 'event' },
        { kind: 'report-result', vp: { [ALICE]: 40, [BOB]: 90 } },
      ],
      now: NOW,
    })
    expect(tables(await service.standingsService.standings())).toEqual(before)
    expect((await service.screen('entered-token', null)) as unknown).toMatchObject({ view: { offLeaderboard: true } })

    // An earlier release stored that result without saying so, and rated it; this one reads every log again.
    await fresh.database.execute(sql`update battle_results set result = (result::jsonb - 'reported')::text`)
    await fresh.database.update(derivedState).set({ version: '2', ratings: '1:', versionsAt: 0n }).where(eq(derivedState.name, 'standings'))
    expect(tables(await service.standingsService.standings())).toEqual(before)

    // Brought over from another tracker, it would never have counted, so its page has nothing to say.
    await fresh.database.insert(battleImports).values({ battleId: 'entered', key: 'import' })
    expect((await service.screen('entered-token', null)) as unknown).not.toHaveProperty('view.offLeaderboard')
  })

  it('counts finished battles for the saved list fielded, or the one of its name before battles named it', async () => {
    const { service, repository, conceded } = product()
    await conceded('one', ALICE, BOB, NOW - 1_000)
    await conceded('two', ALICE, CAROL, NOW, 'cat', true)
    await service.standingsService.refreshStandings()
    const lists = [
      { id: 'one-Winner army', name: 'Renamed since', catalogueId: 'cat' },
      { id: 'older', name: 'Winner army', catalogueId: 'cat' },
    ]
    const history = rosterPlayHistory(ALICE, (await repository.battleResultsByUser(ALICE)).map(playedBattle), lists)
    expect(history.map((list) => list.plays?.won)).toEqual([1, 1])
  })

  it('rates a battle finishing between rated ones the same as a full replay', async () => {
    const { service, conceded, replay, tables, replayed } = product()
    await conceded('one', ALICE, BOB, NOW - 4_000)
    await conceded('two', CAROL, ALICE, NOW - 2_000)
    await conceded('three', DAVE, ALICE, NOW)
    await service.standingsService.standings()
    await conceded('between', BOB, DAVE, NOW - 1_000)
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('rates two battles that ended in the same moment in the order a full replay does', async () => {
    const { service, conceded, replay, tables, replayed } = product()
    // As a database that sorts text by language does: 'a' before 'B', where the replay's code points sort it after.
    await fresh.database.execute(sql`alter table rating_steps alter column battle_id type text collate "en-x-icu"`)
    await conceded('B', ALICE, BOB, NOW - 2_000)
    await conceded('a', BOB, ALICE, NOW - 2_000)
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
    await conceded('later', ALICE, CAROL, NOW - 1_000)
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('catches up after a refresh that failed with its ratings half written', async () => {
    const { service, repository, conceded, reopen, replay, tables, replayed } = product()
    await conceded('one', ALICE, BOB, NOW - 3_000)
    await conceded('two', BOB, CAROL, NOW - 2_000)
    await service.standingsService.standings()
    await reopen('one', ALICE, NOW - 1_000)
    const write = repository.saveRatingSteps.bind(repository)
    vi.spyOn(repository, 'saveRatingSteps')
      .mockImplementationOnce(async (input) => {
        await write({ ...input, steps: input.steps.slice(0, 1) })
        throw new Error('lost the database')
      })
      // Then in two writes, as a replay of many battles is.
      .mockImplementationOnce(async (input) => {
        await write({ ...input, steps: input.steps.slice(0, 1) })
        return write({ ...input, first: false, steps: input.steps.slice(1) })
      })
    await expect(service.standingsService.standings()).rejects.toThrow('lost the database')
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('lists the same ratings as a full replay after a break from playing', async () => {
    const { service, conceded, replay, tables, replayed } = product()
    await conceded('one', ALICE, BOB, NOW - 200 * 24 * 60 * 60 * 1000)
    await conceded('two', CAROL, ALICE, NOW - 100 * 24 * 60 * 60 * 1000)
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('lists each table with its own record for a player who fields several armies', async () => {
    const { service, conceded, replay, tables, replayed } = product()
    await conceded('one', ALICE, BOB, NOW - 2_000)
    await conceded('two', ALICE, CAROL, NOW - 1_000, 'necrons')
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('places a player on their profile where the leaderboard lists them', async () => {
    const { service, conceded } = product()
    await conceded('alice', ALICE, BOB, NOW - 2_000)
    await conceded('carol', CAROL, ALICE, NOW - 1_000)
    const { overall } = await service.standingsService.standings()
    expect((await service.standingsService.playerRankings(ALICE)).overall?.place).toBe(
      overall.rows.findIndex((row) => row.id === ALICE) + 1,
    )
  })

  it('refreshes a previously read profile ranking after a battle is reopened', async () => {
    const { service, conceded, reopen } = product()
    await conceded('one', ALICE, BOB, NOW - 1_000)
    await service.standingsService.playerRankings(ALICE)
    await reopen('one', ALICE, NOW)
    expect((await service.standingsService.playerRankings(ALICE)).history).toEqual([])
  })

  it('shows how far a battle moved each rating as a full replay does', async () => {
    const { service, conceded, replay } = product()
    await conceded('one', ALICE, BOB, NOW - 1_000)
    await conceded('two', CAROL, ALICE, NOW)
    const [battle, change] = [...(await replay()).changes].find(([summary]) => summary.token === 'two-token')!
    expect(await service.standingsService.battleRatingChanges('two-token')).toEqual(
      Object.fromEntries(battle.playerIds.map((id, seat) => [id, change[seat]])),
    )
  })

  it('stops rating battles against a player once they are a practice opponent', async () => {
    const { service, operator, conceded, replay, tables, replayed } = product()
    await conceded('one', ALICE, BOB, NOW - 1_000)
    await conceded('two', DAVE, ALICE, NOW)
    await service.standingsService.standings()
    await operator.registerPracticeOpponent(DAVE)
    expect(tables(await service.standingsService.standings())).toEqual(replayed(await replay([DAVE])))
  })

  it('rates as if a battle kept off the leaderboard was never played, and as before once it is put back', async () => {
    const { service, conceded, tables } = product()
    const { adminLeaderboardService: admin, standingsService } = service
    await conceded('one', ALICE, BOB, NOW - 3_000)
    await conceded('two', BOB, CAROL, NOW - 2_000)
    await conceded('three', CAROL, ALICE, NOW - 1_000)
    const before = tables(await standingsService.standings())
    expect(await admin.rankBattle('two-token', false, DAVE)).toBe(true)
    const without = await standingsService.standings()
    expect(
      without.overall.rows.map((row) => [row.id, row.battles] as const).toSorted(([one], [other]) => one.localeCompare(other)),
    ).toEqual([
      [ALICE, 2],
      [BOB, 1],
      [CAROL, 1],
    ])
    expect(await standingsService.battleRatingChanges('two-token')).toBeNull()
    expect((await service.screen('two-token', BOB)) as unknown).toMatchObject({ view: { offLeaderboard: true } })
    expect((await admin.playerBattles(BOB, null)).battles.map(({ token, keptOff }) => [token, keptOff])).toEqual([
      ['two-token', { by: null, at: NOW }],
      ['one-token', null],
    ])
    await admin.rankBattle('two-token', true, DAVE)
    expect(tables(await standingsService.standings())).toEqual(before)
    expect((await service.screen('two-token', null)) as unknown).not.toHaveProperty('view.offLeaderboard')
  })

  it('keeps every battle of a player off the leaderboard, later ones too, until they are put back', async () => {
    const { service, conceded, replay, tables, replayed } = product()
    const { adminLeaderboardService: admin, standingsService } = service
    await conceded('one', ALICE, BOB, NOW - 4_000)
    await conceded('two', DAVE, ALICE, NOW - 3_000)
    await conceded('three', CAROL, ALICE, NOW - 2_000)
    await standingsService.standings()
    await admin.rankPlayer(DAVE, false, ALICE)
    expect((await service.screen('two-token', null)) as unknown).toMatchObject({ view: { offLeaderboard: true } })
    await conceded('four', DAVE, BOB, NOW - 1_000)
    // Rating without a player is the same sum as rating without a practice opponent.
    expect(tables(await standingsService.standings())).toEqual(replayed(await replay([DAVE])))
    await admin.rankPlayer(DAVE, true, ALICE)
    expect(tables(await standingsService.standings())).toEqual(replayed(await replay()))
  })

  it('finds unusual battles among those the leaderboard counts', async () => {
    const { service, conceded } = product()
    // Each is conceded the moment it begins, and Alice joined as she started winning.
    for (const at of [1, 2, 3, 4, 5]) await conceded(`rout-${at}`, ALICE, BOB, NOW + at)
    const { adminLeaderboardService: admin } = service
    const { checks, total } = await admin.checks(0)
    expect(total).toBe(5)
    expect(checks[0]!.battle).toMatchObject({ token: 'rout-5-token', players: [{ id: ALICE }, { id: BOB }] })
    expect(checks[0]!.hints.map((hint) => hint.kind)).toEqual(['short-game', 'one-sided', 'quick-climb'])
    // Judged fine for one of its reasons, a battle is listed again for the others; judged fine for all, it leaves the list.
    await admin.reviewBattle('rout-5-token', ['short-game'], DAVE)
    expect((await admin.checks(0)).total).toBe(5)
    await admin.reviewBattle('rout-5-token', ['one-sided', `quick-climb:${ALICE}`], DAVE)
    expect((await admin.checks(0)).checks.map((check) => check.battle.token)).not.toContain('rout-5-token')
    expect((await admin.playerBattles(ALICE, null)).battles[0]).toMatchObject({ token: 'rout-5-token', judgedFine: { at: NOW } })
    await admin.reviewBattle('rout-5-token', [], DAVE)
    expect((await admin.checks(0)).total).toBe(5)
    await admin.rankPlayer(ALICE, false, DAVE)
    expect(await admin.checks(0)).toEqual({ checks: [], total: 0 })
    expect((await admin.exclusions()).players.map((player) => player.id)).toEqual([ALICE])
  })

  it('gives a device the leaderboard line for a battle kept off, and never that an administrator decided it', async () => {
    const { service, conceded } = product()
    await conceded('one', ALICE, BOB, NOW)
    await service.adminLeaderboardService.rankBattle('one-token', false, DAVE)
    const { workspace } = await service.battleWorkspace('one-token', BOB)
    const { workspace: answered } = await service.submitWithWorkspace('one-token', BOB, workspace.serverSeq, {
      kind: 'add-note',
      text: 'gg',
    })
    for (const held of [workspace, answered!]) {
      expect(held).toMatchObject({ offLeaderboard: true })
      expect(held).not.toHaveProperty('keptOff')
      expect(workspaceScreen(held, BOB, undefined).view.offLeaderboard).toBe(true)
    }
    // A battle with a seat the table plays never counted, so it never says it.
    const played = { ...workspace, players: workspace.players.map((player) => ({ ...player, automated: player.id === ALICE })) }
    expect(workspaceScreen(played, BOB, undefined).view.offLeaderboard).toBeUndefined()
  })

  it('forgets what was decided about a battle or player once deleted, and who decided it once they are', async () => {
    const { service, operator, conceded } = product()
    const { adminLeaderboardService: admin } = service
    await conceded('one', ALICE, BOB, NOW - 1_000)
    await conceded('two', ALICE, BOB, NOW)
    for (const token of ['one-token', 'two-token']) {
      await admin.rankBattle(token, false, DAVE)
      await admin.reviewBattle(token, ['short-game'], DAVE)
    }
    await admin.rankPlayer(CAROL, false, DAVE)
    await service.deleteBattleAsAdmin('one-token')
    await operator.deleteUserData(CAROL)
    await operator.deleteUserData(DAVE)
    expect(await operator.leaderboardExclusions()).toEqual([{ kind: 'battle', subjectId: 'two', excludedBy: null, excludedAt: NOW }])
    expect(await operator.leaderboardReviews()).toEqual([{ battleId: 'two', reasons: ['short-game'], reviewedBy: null, reviewedAt: NOW }])
  })

  it('gives no medal for a battle kept off the leaderboard', async () => {
    const { service, conceded } = product()
    await conceded('one', ALICE, BOB, NOW)
    await service.adminLeaderboardService.rankBattle('one-token', false, DAVE)
    expect((await service.standingsService.playerAchievements(ALICE)).earned).not.toHaveProperty('first-blood')
    await service.adminLeaderboardService.rankBattle('one-token', true, DAVE)
    expect((await service.standingsService.playerAchievements(ALICE)).earned).toHaveProperty('first-blood')
  })

  it('announces a medal earned in a battle', async () => {
    const { service, conceded } = product()
    await service.standingsService.newAchievements(ALICE)
    await conceded('one', ALICE, BOB, NOW)
    expect((await service.standingsService.newAchievements(ALICE)).map((achievement) => achievement.id)).toContain('first-blood')
  })

  it('announces a medal once', async () => {
    const { service, operator, conceded } = product()
    await service.standingsService.syncAchievementDefinitions()
    await conceded('one', ALICE, BOB, NOW)
    await operator.markAchievementsSeen(
      ALICE,
      (await service.standingsService.newAchievements(ALICE)).map((achievement) => achievement.id),
    )
    expect(await service.standingsService.newAchievements(ALICE)).toEqual([])
  })

  it('stores the medals a player held before medals were stored as already seen', async () => {
    const { service, conceded } = product()
    await conceded('one', ALICE, BOB, NOW)
    await service.standingsService.syncAchievementDefinitions()
    expect(await service.standingsService.newAchievements(ALICE)).toEqual([])
  })

  it('announces a medal earned after the quiet first check', async () => {
    const { service, operator, conceded } = product()
    await conceded('one', ALICE, BOB, NOW)
    await service.standingsService.newAchievements(ALICE)
    await operator.registerPushToken({ userId: ALICE, token: 'device', platform: 'ios', now: NOW })
    expect((await service.standingsService.newAchievements(ALICE)).map((achievement) => achievement.id)).toEqual(['field-kit'])
  })

  it('counts a guest who claimed their seat as recruited, unless the battle was copied', async () => {
    const { operator, conceded } = product()
    const { database } = fresh
    for (const id of ['hosted', 'copied']) await conceded(id, ALICE, BOB, NOW)
    await database.update(battleUsers).set({ claimedSeat: 'guest-seat' }).where(eq(battleUsers.userId, BOB))
    await database.insert(battleImports).values({ battleId: 'copied', key: JSON.stringify(['bcp', 'copied']) })
    expect((await operator.achievementFacts(ALICE)).recruits).toEqual([{ userId: BOB, startedAt: expect.any(Number), at: NOW }])
    expect((await operator.achievementFacts(BOB)).recruits).toEqual([])
  })

  it('reads a league or tournament as played only once each of its battles has ended', async () => {
    const { operator, conceded, reopen } = product()
    const { database } = fresh
    const at = BigInt(NOW)
    const terms = { description: '', visibility: 'public', admission: 'automatic', createdAt: at }
    await conceded('fixture', ALICE, BOB, NOW)
    await conceded('table', ALICE, BOB, NOW)
    // One league with a battle and a bye, and one whose only fixture is void because its other player withdrew.
    for (const [id, withdrawn, battleId] of [
      ['played', false, 'fixture'],
      ['void', true, undefined],
    ] as const) {
      await database.insert(groups).values({ ...terms, id, token: id, ownerId: ALICE, name: id })
      await database.insert(groupLeagues).values({ id: `${id}-league`, groupId: id, seed: 1, createdAt: at, publishedAt: at })
      for (const userId of [ALICE, BOB]) {
        await database
          .insert(groupMembers)
          .values({ key: JSON.stringify([id, userId]), groupId: id, userId, status: 'accepted', role: 'member', joinedAt: at })
        await database.insert(groupLeaguePlayers).values({
          key: JSON.stringify([`${id}-league`, userId]),
          leagueId: `${id}-league`,
          userId,
          joinedAt: at,
          withdrawn: withdrawn && userId === BOB,
        })
      }
      await database.insert(roundPairings).values([
        { key: `${id}-1`, eventId: `${id}-league`, round: 1, table: 1, aId: ALICE, bId: BOB, battleId },
        { key: `${id}-2`, eventId: `${id}-league`, round: 2, table: 1, aId: ALICE },
      ])
    }
    await database.insert(sealedEvents).values({ id: 'cup-event', token: 'cup-event', createdAt: at, revealedAt: at, rounds: 1 })
    await database.insert(tournaments).values({ ...terms, id: 'cup', token: 'cup', eventId: 'cup-event', ownerId: CAROL, name: 'Cup' })
    await database.insert(sealedEventEntries).values(
      [ALICE, BOB, CAROL, DAVE].map((userId) => ({
        key: JSON.stringify(['cup-event', userId]),
        eventId: 'cup-event',
        userId,
        status: 'accepted',
        joinedAt: at,
        droppedAt: userId === DAVE ? at : undefined,
      })),
    )
    await database.insert(roundPairings).values([
      { key: 'cup-1', eventId: 'cup-event', round: 1, table: 1, aId: ALICE, bId: BOB, battleId: 'table' },
      // Never played, but over: one of its players dropped out.
      { key: 'cup-2', eventId: 'cup-event', round: 1, table: 2, aId: CAROL, bId: DAVE },
    ])
    await database.insert(eventBattles).values({ battleId: 'table', eventId: 'cup-event' })

    const cup = { token: 'cup', eventToken: 'cup-event', entrants: 4, finishedAt: NOW }
    expect(await operator.achievementFacts(ALICE)).toMatchObject({
      leagues: [NOW],
      leaguesRun: [NOW],
      tournaments: [{ ...cup, organised: false, played: true }],
    })
    expect((await operator.achievementFacts(CAROL)).tournaments).toEqual([{ ...cup, organised: true, played: true }])
    expect((await operator.achievementFacts(DAVE)).tournaments).toEqual([{ ...cup, organised: false, played: false }])

    // As a team tournament it is over only with each meeting of its last round paired: teams of three play tables 4 to 6 second.
    await database.update(sealedEvents).set({ teamSize: 3, teamScoring: 'games' }).where(eq(sealedEvents.id, 'cup-event'))
    const meeting = (table: number) => ({
      key: `meeting-${table}`,
      eventId: 'cup-event',
      round: 1,
      table,
      aId: `a${table}`,
      bId: `b${table}`,
    })
    await database.insert(squadMatches).values([meeting(1), meeting(2)])
    expect((await operator.achievementFacts(ALICE)).tournaments).toEqual([])
    await database.insert(roundPairings).values({ key: 'cup-3', eventId: 'cup-event', round: 1, table: 4, aId: ALICE })
    expect((await operator.achievementFacts(ALICE)).tournaments).toHaveLength(1)

    await reopen('fixture', ALICE, NOW)
    await reopen('table', ALICE, NOW)
    expect(await operator.achievementFacts(ALICE)).toMatchObject({ leagues: [], leaguesRun: [], tournaments: [] })
  })
})
