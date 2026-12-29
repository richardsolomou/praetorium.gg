import type { SealedEventSide } from '../../../src/contracts/schemas'
import type { Command } from '../../../src/core/battle'
import { GROUP_DOOR, hiddenListGameOpen } from '../../../src/core/group'
import { PREVIEW_CROWD_GROUP } from '../previewPeople'
import { SEEDED_CROWD } from './accounts'
import { finished, generatedResult, type PreviewSeeder, type Seat } from './seeder'

const DAY = 86_400_000
const LOGIN_GROUP = 'preview-group'
const OPEN_GROUP = 'preview-group-open'

type HiddenListGame = {
  key: string
  group: { token: string; ownerId: string }
  format: '1v1' | '2v1' | '2v2'
  schedule: { playsAt: number; sealBy: number | null }
  seats: { seat: Seat; side?: SealedEventSide }[]
  /** Reveals the lists, then starts these battles; without them the game still takes seats or lists. */
  battles?: { key: string; players: [string, string]; tail: Command[] }[]
}

async function createHiddenListGame({ repository, now, playSealed, sealHiddenListGame }: PreviewSeeder, game: HiddenListGame) {
  const token = `preview-group-game-${game.key}`
  const name = `group game ${game.key}`
  const { token: groupToken, ownerId } = game.group
  const existing = await repository.sealedEventByToken(token, ownerId)
  const current = existing && (await repository.groupByToken(groupToken))?.games.find((candidate) => candidate.token === token)
  if (current && !hiddenListGameOpen(current, Date.now())) return
  if (!existing) {
    const refused = await repository.createHiddenListGame({
      eventId: token,
      eventToken: token,
      groupToken,
      ownerId,
      format: game.format,
      rosterLimit: 2_000,
      schedule: game.battles ? { playsAt: null, sealBy: null } : game.schedule,
      now: now(),
    })
    if (refused) throw new Error(`${name} could not be created: ${refused}`)
  }
  if (!existing?.revealedAt) await sealHiddenListGame(name, token, ownerId, game.seats, Boolean(game.battles))
  if (!game.battles) return
  const seated = game.format === '1v1' ? undefined : game.seats.map(({ seat }) => seat[0])
  for (const { key, players, tail } of game.battles)
    await playSealed({ id: `preview-group-game-battle-${key}`, token, players, userIds: seated, tail })
  if (!existing) await repository.updateSealedEvent(token, ownerId, { schedule: game.schedule })
}

async function seedLoginGroup({ repository, now, createGroup, createBattle, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival, stranger, wanderer } = users
  if (!(await repository.groupByToken(LOGIN_GROUP)))
    await createGroup(LOGIN_GROUP, preview, {
      name: 'Thursday Night Wargamers',
      description: 'We meet Thursdays from 7pm in the back room of the Dice Tower. Bring 2,000-point lists; tables and terrain provided.',
      ...GROUP_DOOR,
    })
  for (const userId of [ally, opponent, rival, stranger, wanderer]) await repository.joinGroup(LOGIN_GROUP, userId, now())

  const battles: [key: string, first: Seat, second: Seat, tail: Command[]][] = [
    ['opponent-rival', [opponent, 'preview-opponent-orks'], [rival, 'preview-rival-orks'], finished(opponent, rival, [62, 48])],
    [
      'preview-opponent',
      [preview, 'preview-necrons-cursed-skyshroud'],
      [opponent, 'preview-opponent-aeldari'],
      finished(preview, opponent, [71, 55]),
    ],
    ['stranger-rival', [stranger, 'preview-stranger-aeldari'], [rival, 'preview-rival-orks'], finished(rival, stranger, [58, 40])],
    ['ally-stranger', [ally, 'preview-ally-astra-militarum'], [stranger, 'preview-stranger-necrons'], finished(ally, stranger, [80, 44])],
    [
      'preview-ally',
      [preview, 'preview-necrons-cursed-skyshroud'],
      [ally, 'preview-ally-astra-militarum'],
      finished(ally, preview, [67, 63]),
    ],
    ['rival-stranger', [rival, 'preview-rival-orks'], [stranger, 'preview-stranger-necrons'], []],
    [
      'preview-rival',
      [preview, 'preview-astra-militarum-combined-arms'],
      [rival, 'preview-rival-orks'],
      [{ kind: 'begin-battle', firstPlayerId: rival }],
    ],
  ]
  for (const [key, first, second, tail] of battles)
    await createBattle({
      id: `preview-group-battle-${key}`,
      sides: [[first], [second]],
      tail: [{ kind: 'set-battle-group', groupId: LOGIN_GROUP }, ...tail],
    })
}

/** More past games than the page lists at first, a doubles game being played, and two still taking seats or lists. */
async function seedLoginGames(seeder: PreviewSeeder) {
  const { preview, opponent, ally, rival, stranger } = seeder.users
  const { now } = seeder
  const group = { token: LOGIN_GROUP, ownerId: preview }
  await createHiddenListGame(seeder, {
    key: 'duel-september',
    group,
    format: '1v1',
    schedule: { playsAt: now() - 35 * DAY, sealBy: null },
    // Somebody left to play keeps it open until it is dated.
    seats: [
      { seat: [ally, 'preview-ally-astra-militarum'] },
      { seat: [stranger, 'preview-stranger-necrons'] },
      { seat: [rival, 'preview-rival-orks'] },
    ],
    battles: [{ key: 'ally-stranger', players: [ally, stranger], tail: finished(stranger, ally, [59, 57]) }],
  })
  await createHiddenListGame(seeder, {
    key: 'duel-october',
    group,
    format: '1v1',
    schedule: { playsAt: now() - 14 * DAY, sealBy: null },
    seats: [
      { seat: [preview, 'preview-astra-militarum-combined-arms'] },
      { seat: [ally, 'preview-ally-astra-militarum'] },
      { seat: [rival, 'preview-rival-orks'] },
      { seat: [stranger, 'preview-stranger-aeldari'] },
    ],
    battles: [
      { key: 'october-preview-ally', players: [preview, ally], tail: finished(preview, ally, [78, 60]) },
      { key: 'october-rival-stranger', players: [rival, stranger], tail: finished(rival, stranger, [66, 49]) },
      { key: 'october-preview-rival', players: [preview, rival], tail: finished(rival, preview, [70, 52]) },
    ],
  })
  await createHiddenListGame(seeder, {
    key: 'duel-past',
    group,
    format: '1v1',
    schedule: { playsAt: now() - 7 * DAY, sealBy: null },
    seats: [
      { seat: [preview, 'preview-necrons-cursed-skyshroud'] },
      { seat: [opponent, 'preview-opponent-orks'] },
      { seat: [rival, 'preview-rival-orks'] },
    ],
    battles: [
      { key: 'preview-opponent', players: [preview, opponent], tail: finished(opponent, preview, [66, 52]) },
      { key: 'opponent-rival', players: [opponent, rival], tail: finished(opponent, rival, [70, 61]) },
    ],
  })
  await createHiddenListGame(seeder, {
    key: 'doubles',
    group,
    format: '2v2',
    schedule: { playsAt: now(), sealBy: null },
    seats: [
      { seat: [preview, 'preview-space-marines-gladius'], side: 'team-1' },
      { seat: [ally, 'preview-ally-space-marines'], side: 'team-1' },
      { seat: [opponent, 'preview-opponent-tyranids'], side: 'team-2' },
      { seat: [rival, 'preview-rival-tyranids'], side: 'team-2' },
    ],
    battles: [{ key: 'doubles', players: [preview, opponent], tail: [{ kind: 'begin-battle', firstPlayerId: preview }] }],
  })
  await createHiddenListGame(seeder, {
    key: 'solo-pair',
    group,
    format: '2v1',
    schedule: { playsAt: now() + 7 * DAY, sealBy: now() + 6 * DAY },
    seats: [
      { seat: [preview, 'preview-astra-militarum-combined-arms'], side: 'solo' },
      { seat: [ally, 'preview-ally-death-guard'], side: 'pair' },
    ],
  })
  await createHiddenListGame(seeder, {
    key: 'duel-open',
    group,
    format: '1v1',
    schedule: { playsAt: now() + 3 * DAY, sealBy: now() + 2 * DAY },
    seats: [{ seat: [opponent, 'preview-opponent-aeldari'] }, { seat: [stranger, 'preview-stranger-necrons'] }],
  })
}

/** An empty group the login has just started, and one with revealed lists waiting for it. */
async function seedSmallGroups(seeder: PreviewSeeder) {
  const { repository, now, createGroup, users } = seeder
  const { preview, opponent, ally, rival } = users
  const starters = 'preview-group-new'
  if (!(await repository.groupByToken(starters))) {
    await createGroup(starters, preview, {
      name: 'Wednesday Starters',
      description: 'Learn-to-play nights for new players. Bring a small army or borrow one of ours.',
      ...GROUP_DOOR,
    })
    await repository.joinGroup(starters, ally, now())
  }
  const friday = 'preview-group-friday'
  if (!(await repository.groupByToken(friday))) {
    await createGroup(friday, ally, {
      name: 'Friday Night Fights',
      description: 'One sealed duel a week. Play whoever you like from the revealed lists.',
      ...GROUP_DOOR,
    })
    for (const userId of [preview, opponent, rival]) await repository.joinGroup(friday, userId, now())
  }
  await createHiddenListGame(seeder, {
    key: 'friday-duel',
    group: { token: friday, ownerId: ally },
    format: '1v1',
    schedule: { playsAt: now(), sealBy: null },
    seats: [
      { seat: [preview, 'preview-necrons-cursed-skyshroud'] },
      { seat: [opponent, 'preview-opponent-orks'] },
      { seat: [rival, 'preview-rival-orks'] },
    ],
    battles: [{ key: 'friday-opponent-rival', players: [opponent, rival], tail: finished(rival, opponent, [74, 69]) }],
  })
}

/** Groups other players made, one of which the login has joined. */
async function seedOtherGroups({ repository, now, createGroup, users }: PreviewSeeder) {
  const { preview, stranger, wanderer } = users
  const garage = 'preview-group-garage'
  if (await repository.groupByToken(garage)) return
  await createGroup(garage, stranger, {
    name: 'Kieran’s Garage',
    description: 'Sunday games in Kieran’s garage.',
    ...GROUP_DOOR,
  })
  await repository.joinGroup(garage, wanderer, now())
  await repository.joinGroup(garage, preview, now())
  await createGroup(OPEN_GROUP, wanderer, {
    name: 'Open Table Saturdays',
    description: 'Drop-in games at the community hall.',
    ...GROUP_DOOR,
  })
  await repository.joinGroup(OPEN_GROUP, stranger, now())
}

export async function seedGroups(seeder: PreviewSeeder) {
  await seedLoginGroup(seeder)
  await seedLoginGames(seeder)
  await seedSmallGroups(seeder)
  await seedOtherGroups(seeder)
}

/** Part played, with an overdue round, one still due and rounds with no deadline. */
async function seedLoginLeague({ repository, now, publishLeague, leagueFixtures, playFixture, users }: PreviewSeeder) {
  const { preview, opponent, ally } = users
  if ((await repository.groupByToken(LOGIN_GROUP))?.league) return
  const rosterOf = leagueRosters(users)
  await publishLeague(LOGIN_GROUP, preview, 1, [...rosterOf.keys()])
  await repository.setGroupLeagueDeadline(LOGIN_GROUP, preview, 1, now() - DAY)
  await repository.setGroupLeagueDeadline(LOGIN_GROUP, preview, 2, now() + 7 * DAY)
  // The login's own fixtures stay to play, one overdue, and the battle under way leaves out the opponent and the ally, so their
  // cards show a league game and a list to seal.
  const others = (await leagueFixtures(LOGIN_GROUP)).filter((fixture) => fixture.aId !== preview && fixture.bId !== preview)
  const results: [number, number][] = [
    [64, 51],
    [72, 70],
    [55, 38],
  ]
  const played = others.slice(0, results.length)
  const underWay = others.find(
    (fixture) => !played.includes(fixture) && ![fixture.aId, fixture.bId].some((id) => id === opponent || id === ally),
  )
  for (const [index, fixture] of [...played, ...(underWay ? [underWay] : [])].entries()) {
    const result = results[index]
    await playFixture(
      LOGIN_GROUP,
      index ? `preview-group-league-battle-${index}` : 'preview-group-league-battle',
      fixture,
      rosterOf,
      result ? finished(fixture.aId, fixture.bId!, result) : [{ kind: 'begin-battle', firstPlayerId: fixture.aId }],
    )
  }
}

const leagueRosters = ({ preview, ally, opponent, rival, stranger }: PreviewSeeder['users']) =>
  new Map([
    [preview, 'preview-necrons-cursed-skyshroud'],
    [ally, 'preview-ally-astra-militarum'],
    [opponent, 'preview-opponent-orks'],
    [rival, 'preview-rival-orks'],
    [stranger, 'preview-stranger-aeldari'],
  ])

/** A draft in Sam's open group, for its owner to review and the login to join. */
async function seedOpenLeague({ repository, now, drawLeague, users }: PreviewSeeder) {
  const { preview, opponent, rival, stranger, wanderer } = users
  if ((await repository.groupByToken(OPEN_GROUP))?.league) return
  for (const userId of [opponent, rival, preview]) await repository.joinGroup(OPEN_GROUP, userId, now())
  await drawLeague(OPEN_GROUP, wanderer, 2, [wanderer, stranger, opponent, rival])
}

/** Every game played, so the login can start the next league. */
async function seedCompleteLeague({ repository, now, createGroup, publishLeague, leagueFixtures, playFixture, users }: PreviewSeeder) {
  const { preview, opponent, rival } = users
  const token = 'preview-group-sunday'
  if (await repository.groupByToken(token)) return
  await createGroup(token, preview, {
    name: 'Sunday Round Robin',
    description: 'Three of us, everyone plays everyone once.',
    ...GROUP_DOOR,
  })
  for (const userId of [opponent, rival]) await repository.joinGroup(token, userId, now())
  await publishLeague(token, preview, 3, [preview, opponent, rival])
  const results: [number, number][] = [
    [68, 44],
    [61, 57],
    [49, 40],
  ]
  const rosterOf = leagueRosters(users)
  for (const [index, fixture] of (await leagueFixtures(token)).entries())
    await playFixture(
      token,
      `preview-group-sunday-battle-${index}`,
      fixture,
      rosterOf,
      finished(fixture.aId, fixture.bId!, results[index]!),
    )
}

/** Round 1 is played and round 2 waits for the login to choose, with their opponent's choice already in. */
async function seedEliminationLeague({ repository, now, createGroup, sealRoster, playSealed, users }: PreviewSeeder) {
  const { preview, opponent, wanderer, stranger } = users
  const token = 'preview-group-elimination'
  if (await repository.groupByToken(token)) return
  await createGroup(token, preview, {
    name: 'Last List Standing',
    description: 'Two lists each. Lose with one and it’s gone.',
    visibility: 'private',
    admission: 'automatic',
  })
  for (const userId of [opponent, wanderer, stranger]) await repository.joinGroup(token, userId, now())
  const lists = new Map([
    [preview, ['preview-necrons-cursed-skyshroud', 'preview-astra-militarum-combined-arms']],
    [opponent, ['preview-opponent-orks', 'preview-opponent-aeldari']],
    [wanderer, ['preview-wanderer-orks', 'preview-wanderer-astra-militarum']],
    [stranger, ['preview-stranger-necrons', 'preview-stranger-aeldari']],
  ])
  const eventToken = (slot: number) => `${token}-list-${slot}`
  await repository.createHiddenListGame({
    eventId: eventToken(1),
    eventToken: eventToken(1),
    groupToken: token,
    ownerId: preview,
    format: '1v1',
    rosterLimit: 2_000,
    league: {
      id: `${token}-league`,
      seed: 1,
      elimination: { variety: 'factions', moreEvents: [{ id: eventToken(2), token: eventToken(2) }] },
    },
    now: now(),
  })
  for (const [userId, rosterIds] of lists)
    for (const [index, rosterId] of rosterIds.entries()) await sealRoster('elimination league', eventToken(index + 1), [userId, rosterId])
  await repository.publishGroupLeague(token, preview, { seed: 1, playerIds: [...lists.keys()], now: now() })
  const fixtures = async (round: number) =>
    (await repository.groupByToken(token))!.league!.fixtures.filter((fixture) => fixture.round === round)
  const pick = (fixture: string, userId: string, list: number) => repository.pickGroupLeagueList(token, userId, { userId, fixture, list })
  for (const [index, { key, aId, bId }] of (await fixtures(1)).entries()) {
    await pick(key, aId, 1)
    await pick(key, bId!, 1)
    // The login wins, and otherwise whoever is seated first.
    const [winner, loser] = bId === preview ? [bId, aId] : [aId, bId!]
    await playSealed({
      id: `${token}-battle-${index}`,
      token: eventToken(1),
      players: [aId, bId!],
      fixtureKey: key,
      tail: finished(winner, loser, index ? [58, 41] : [72, 55]),
    })
  }
  await repository.startGroupLeagueRound(token, preview, 2)
  await repository.setGroupLeagueDeadline(token, preview, 2, now() + 7 * DAY)
  const own = (await fixtures(2)).find((fixture) => fixture.aId === preview || fixture.bId === preview)
  const rival = own && (own.aId === preview ? own.bId : own.aId)
  if (rival) await pick(own.key, rival, 2)
}

export async function seedGroupLeagues(seeder: PreviewSeeder) {
  await seedLoginLeague(seeder)
  await seedOpenLeague(seeder)
  await seedCompleteLeague(seeder)
  await seedEliminationLeague(seeder)
}

/** A busy group beside the hand-built ones the tests rely on. */
export async function seedCrowdGroup(seeder: PreviewSeeder, accountId: (email: string) => string) {
  if (!SEEDED_CROWD.length) return
  const crowd = SEEDED_CROWD.map((player) => ({ id: accountId(player.email), rosterId: player.rosters[0]!.id }))
  const { repository, now, createGroup, publishLeague, leagueFixtures, playFixture } = seeder
  const token = 'preview-crowd-group'
  if (await repository.groupByToken(token)) return
  const owner = crowd[0]!.id
  await createGroup(token, owner, { ...PREVIEW_CROWD_GROUP, ...GROUP_DOOR })
  for (const { id } of crowd.slice(1)) await repository.joinGroup(token, id, now())
  await publishLeague(
    token,
    owner,
    4,
    crowd.slice(0, 8).map((player) => player.id),
  )
  const rosterOf = new Map(crowd.map((player) => [player.id, player.rosterId]))
  const fixtures = await leagueFixtures(token)
  // The first half played, so the table has standings and fixtures still to play.
  for (const [index, fixture] of fixtures.slice(0, Math.floor(fixtures.length / 2)).entries()) {
    const { winnerId, loserId, scores } = generatedResult(fixture.aId, fixture.bId!)
    await playFixture(token, `${token}-league-battle-${index + 1}`, fixture, rosterOf, finished(winnerId, loserId, scores))
  }
}
