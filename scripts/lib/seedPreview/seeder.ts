import type { SealedEventSide } from '../../../src/contracts/schemas'
import type { Command, Roster } from '../../../src/core/battle'
import type { ProductRepository } from '../../../src/server/productRepository'
import { buildSealedEventBattle } from '../../../src/shared/sealedEventBattle'
import { previewFaker } from '../previewPeople'
import { PREVIEW_USERS } from './accounts'
import type { PreviewSnapshots } from './snapshots'

/** A player and the seeded roster they field. */
export type Seat = readonly [userId: string, rosterId: string]
type GroupInput = Parameters<ProductRepository['createGroup']>[0]
type LeagueFixture = { key: string; aId: string; bId: string | null }

/** Allies each bring a Warlord, so a side of them names whose leads it. */
const sideWarlords = (sides: readonly (readonly Seat[])[]): Command[] =>
  sides.flatMap((seats, side) => (seats.length > 1 ? [{ kind: 'set-side-warlord' as const, side, playerId: seats[0]![0] }] : []))

export function finished(winnerId: string, loserId: string, scores: readonly [number, number]): Command[] {
  return [
    { kind: 'begin-battle', firstPlayerId: winnerId },
    { kind: 'score', category: 'primary', delta: scores[0], playerId: winnerId },
    { kind: 'score', category: 'primary', delta: scores[1], playerId: loserId },
    { kind: 'end-battle', reason: 'conceded', concededBy: loserId },
  ]
}

/** Primary points only, kept low enough that a battle ready bonus on top still ends at most 100. */
export function generatedResult(aId: string, bId: string) {
  const winner = previewFaker.number.int({ min: 45, max: 85 })
  const scores: [number, number] = [winner, previewFaker.number.int({ min: 15, max: winner - 5 })]
  return previewFaker.datatype.boolean() ? { winnerId: aId, loserId: bId, scores } : { winnerId: bId, loserId: aId, scores }
}

export type PreviewSeeder = ReturnType<typeof previewSeeder>

/** Creating a battle or a game checks what exists, so a run that stopped partway picks up where it left off. */
export function previewSeeder(
  repository: ProductRepository,
  snapshots: PreviewSnapshots,
  now: () => number,
  accountId: (email: string) => string,
) {
  const users = Object.fromEntries(Object.entries(PREVIEW_USERS).map(([key, email]) => [key, accountId(email)])) as Record<
    keyof typeof PREVIEW_USERS,
    string
  >

  function snapshot(rosterId: string): Roster {
    const found = snapshots.get(rosterId)
    if (!found) throw new Error(`no preview snapshot for ${rosterId}`)
    return found
  }

  function battleCommands(limit: number, seats: readonly Seat[], tail: readonly Command[]) {
    return [
      {
        kind: 'configure-battle' as const,
        limit,
        missionPackId: null,
        terrainLayoutId: null,
        twistId: null,
        teamBattle: seats.length > 2,
        playerCount: seats.length as 2 | 3 | 4,
        clockLimitMinutes: null,
      },
      ...seats.map(([playerId, rosterId], index) => ({
        kind: 'attach-roster' as const,
        playerId,
        roster: snapshot(rosterId),
        prep: null,
        painted: index % 2 === 0,
      })),
      ...tail,
    ] satisfies Command[]
  }

  /** The first seat of the first side creates the battle. */
  async function createBattle(input: {
    id: string
    sides: readonly [readonly Seat[], readonly Seat[]]
    limit?: number
    tail: readonly Command[]
    fixtureKey?: string
  }) {
    if (await repository.battleByToken(input.id)) return
    const [[creator, ...allies], opponents] = input.sides
    await repository.createBattle({
      id: input.id,
      token: input.id,
      userId: creator![0],
      allyIds: allies.map(([userId]) => userId),
      opponentIds: opponents.map(([userId]) => userId),
      initialCommands: battleCommands(input.limit ?? 2_000, input.sides.flat(), [...sideWarlords(input.sides), ...input.tail]),
      now: now(),
      fixtureKey: input.fixtureKey,
    })
  }

  async function createGroup(
    token: string,
    ownerId: string,
    details: Pick<GroupInput, 'name' | 'description' | 'visibility' | 'admission'>,
  ) {
    await repository.createGroup({ id: token, token, ownerId, ...details, now: now() })
  }

  async function drawLeague(token: string, ownerId: string, seed: number, playerIds: readonly string[]) {
    await repository.drawGroupLeague(token, ownerId, { id: `${token}-league`, seed, now: now() })
    for (const userId of playerIds) await repository.joinGroupLeague(token, userId, now())
  }

  async function publishLeague(token: string, ownerId: string, seed: number, playerIds: string[]) {
    await drawLeague(token, ownerId, seed, playerIds)
    await repository.publishGroupLeague(token, ownerId, { seed, playerIds, now: now() })
  }

  const leagueFixtures = async (token: string) =>
    (await repository.groupByToken(token))!.league!.fixtures.filter((fixture) => fixture.bId !== null)

  function playFixture(
    groupId: string,
    id: string,
    fixture: LeagueFixture,
    rosterOf: ReadonlyMap<string, string>,
    tail: readonly Command[],
  ) {
    const seat = (userId: string): Seat => [userId, rosterOf.get(userId)!]
    return createBattle({
      id,
      sides: [[seat(fixture.aId)], [seat(fixture.bId!)]],
      tail: [{ kind: 'set-battle-group', groupId }, ...tail],
      fixtureKey: fixture.key,
    })
  }

  async function sealRoster(name: string, token: string, [userId, rosterId]: Seat) {
    const saved = await repository.roster(rosterId)
    if (!saved) throw new Error(`${rosterId} was not saved`)
    const result = await repository.submitSealedEventRoster({
      token,
      userId,
      rosterId: saved.id,
      rosterName: saved.name,
      rosterLimit: saved.limit,
      rosterUpdatedAt: saved.updatedAt,
      snapshot: JSON.stringify(snapshot(saved.id)),
      now: now(),
    })
    if (result.outcome !== 'sealed') throw new Error(`${name} could not seal ${saved.name}: ${result.outcome}`)
  }

  /** A pair whose lists chose different cards settles its one Force Disposition and Warlord before the reveal. */
  async function settleTeam(name: string, token: string, userId: string) {
    const sealedEvent = await repository.sealedEventByToken(token, userId)
    const team = sealedEvent?.entries.find((entry) => entry.userId === userId)?.team
    if (!team) return
    if (!team.disposition && team.choices[0]) {
      const result = await repository.setSealedEventTeamDisposition(token, userId, team.choices[0], now())
      if (result.outcome !== 'chosen') throw new Error(`${name} could not settle a Force Disposition: ${result.outcome}`)
    }
    if (!team.warlord && team.warlordChoices[0]) {
      const result = await repository.setSealedEventTeamWarlord(token, userId, team.warlordChoices[0], now())
      if (result.outcome !== 'chosen') throw new Error(`${name} could not settle a Warlord: ${result.outcome}`)
    }
  }

  async function reveal(name: string, token: string, ownerId: string) {
    const result = await repository.revealSealedEvent(token, ownerId, now())
    if (result.outcome !== 'revealed') throw new Error(`${name} could not be revealed: ${result.outcome}`)
  }

  async function playSealed(input: {
    id: string
    token: string
    players: readonly [string, string]
    userIds?: string[]
    fixtureKey?: string
    tail: readonly Command[]
  }) {
    const { id, token, players, fixtureKey } = input
    if (await repository.battleByToken(id)) return
    await repository.createSealedEventBattle(
      { id, token: id, sealedEventToken: token, userId: players[0], userIds: input.userIds ?? [...players], now: now(), fixtureKey },
      (setup) => {
        const built = buildSealedEventBattle(setup, players[0], players[1], null, id)
        return { ...built, initialCommands: [...built.initialCommands, ...input.tail] }
      },
    )
  }

  /** Seats every player before anyone seals, since a doubles list only seals once its partner is seated. */
  async function sealHiddenListGame(
    name: string,
    token: string,
    ownerId: string,
    seats: readonly { seat: Seat; side?: SealedEventSide }[],
    revealed: boolean,
  ) {
    for (const { seat, side } of seats) {
      if (!side) continue
      const result = await repository.chooseSealedEventSide(token, seat[0], side, now())
      if (result !== 'updated') throw new Error(`${name} could not seat a player: ${JSON.stringify(result)}`)
    }
    for (const { seat } of seats) await sealRoster(name, token, seat)
    if (!revealed) return
    for (const { seat } of seats) await settleTeam(name, token, seat[0])
    await reveal(name, token, ownerId)
  }

  return {
    repository,
    now,
    users,
    createBattle,
    createGroup,
    drawLeague,
    publishLeague,
    leagueFixtures,
    playFixture,
    sealRoster,
    playSealed,
    sealHiddenListGame,
  }
}
