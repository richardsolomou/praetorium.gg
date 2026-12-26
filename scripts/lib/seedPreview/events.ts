import type { Command } from '../../../src/core/battle'
import { PREVIEW_CROWD_GROUP, PREVIEW_CROWD_TOURNAMENT, previewFaker } from '../previewPeople'
import { SEEDED_CROWD } from './accounts'
import { finished, generatedResult, type PreviewSeeder } from './seeder'

export async function seedRevealedEvents({ createRevealedEvent, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival } = users
  await createRevealedEvent({
    token: 'preview-tournament-duel',
    eventToken: 'preview-event-duel',
    ownerId: preview,
    name: 'Weeknight Strike Force',
    description: 'A finished 1v1 event with revealed rosters and a completed battle.',
    visibility: 'public',
    format: '1v1',
    entries: [{ seat: [preview, 'preview-necrons-cursed-skyshroud'] }, { seat: [opponent, 'preview-opponent-orks'] }],
    battle: {
      id: 'preview-tournament-battle-duel',
      tail: [
        { kind: 'begin-battle', firstPlayerId: preview },
        ...Array.from({ length: 5 }, (_, round) => [
          ...(round ? [{ kind: 'settle-opponent-turn' as const }] : []),
          ...(round < 4 ? [{ kind: 'score' as const, category: 'primary' as const, delta: 5 }] : []),
          ...Array.from({ length: 6 }, () => ({ kind: 'advance' as const, playerId: preview })),
          { kind: 'settle-opponent-turn' as const },
          ...Array.from({ length: 6 }, () => ({ kind: 'advance' as const, playerId: opponent })),
        ]).flat(),
        { kind: 'score-settlement', round: 5, scores: [{ category: 'primary', delta: 5 }] },
        { kind: 'settle-opponent-turn' },
      ],
    },
  })
  await createRevealedEvent({
    token: 'preview-tournament-solo-pair',
    eventToken: 'preview-event-solo-pair',
    ownerId: preview,
    name: 'Solo vs Pair Trial',
    description: 'A live 2v1 event with one Strike Force roster facing two Incursion rosters.',
    visibility: 'private',
    format: '2v1',
    entries: [
      { seat: [preview, 'preview-astra-militarum-combined-arms'], requiredLimit: 2_000 },
      { seat: [opponent, 'preview-opponent-tyranids'], requiredLimit: 1_000, teamId: 'preview-solo-pair-allies' },
      { seat: [ally, 'preview-ally-death-guard'], requiredLimit: 1_000, teamId: 'preview-solo-pair-allies' },
    ],
    battle: { id: 'preview-tournament-battle-solo-pair', tail: [{ kind: 'begin-battle', firstPlayerId: ally }] },
  })
  await createRevealedEvent({
    token: 'preview-tournament-doubles',
    eventToken: 'preview-event-doubles',
    ownerId: opponent,
    name: 'Doubles Open',
    description: 'A revealed 2v2 event ready to test team seating, sealed rosters, and spectators.',
    visibility: 'public',
    format: '2v2',
    entries: [
      { seat: [preview, 'preview-space-marines-gladius'], teamId: 'preview-team-one' },
      { seat: [ally, 'preview-ally-space-marines'], teamId: 'preview-team-one' },
      { seat: [opponent, 'preview-opponent-tyranids'], teamId: 'preview-team-two' },
      { seat: [rival, 'preview-rival-tyranids'], teamId: 'preview-team-two' },
    ],
    battle: { id: 'preview-tournament-battle-doubles', tail: [{ kind: 'set-setup-step', step: 2 }] },
  })
}

/** An approval tournament with a pending, an accepted and sealed, and a rejected entry. */
export async function seedOpenRegistration({ repository, now, sealRoster, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival } = users
  const token = 'preview-tournament-registration'
  const eventToken = 'preview-event-registration'
  if (await repository.sealedEventByToken(token, ally, eventToken)) return
  await repository.createTournament({
    id: token,
    token,
    eventId: eventToken,
    eventToken,
    ownerId: ally,
    name: 'Fresh Recruits Open',
    description: 'An open approval tournament with pending, accepted, submitted, and rejected entries.',
    visibility: 'public',
    admission: 'approval',
    playerLimit: 4,
    format: '1v1',
    rosterLimit: 1_000,
    now: now(),
  })
  await repository.joinSealedEvent(token, preview, now(), 128, eventToken)
  await repository.joinSealedEvent(token, opponent, now(), 128, eventToken)
  await repository.moderateSealedEventEntry(token, ally, opponent, 'accepted', 128, eventToken)
  await sealRoster('Fresh Recruits Open', token, [opponent, 'preview-opponent-tyranids'], eventToken)
  await repository.joinSealedEvent(token, rival, now(), 128, eventToken)
  await repository.moderateSealedEventEntry(token, ally, rival, 'rejected', 128, eventToken)
}

/** Round 1 is played out around a bye; round 2 has a finished table, the login's battle under way and another bye. */
export async function seedSwissTournament({ createRevealedEvent, pairRound, playSealed, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival, stranger } = users
  const event = { token: 'preview-tournament-swiss', eventToken: 'preview-event-swiss', ownerId: preview, name: 'Autumn Swiss' }
  await createRevealedEvent({
    ...event,
    description: 'Three Swiss rounds at 2,000 points, paired each evening once every table has finished.',
    visibility: 'public',
    format: '1v1',
    rounds: 3,
    entries: [
      { seat: [preview, 'preview-necrons-cursed-skyshroud'] },
      { seat: [opponent, 'preview-opponent-orks'] },
      { seat: [ally, 'preview-ally-astra-militarum'] },
      { seat: [rival, 'preview-rival-orks'] },
      { seat: [stranger, 'preview-stranger-aeldari'] },
    ],
  })
  const rounds: [string, string | null, Command[]][][] = [
    [
      [preview, opponent, finished(preview, opponent, [72, 58])],
      [ally, rival, finished(rival, ally, [66, 61])],
      [stranger, null, []],
    ],
    [
      [preview, rival, [{ kind: 'begin-battle', firstPlayerId: preview }]],
      [opponent, stranger, finished(stranger, opponent, [70, 64])],
      [ally, null, []],
    ],
  ]
  for (const [index, tables] of rounds.entries()) {
    const round = index + 1
    await pairRound(
      event,
      round,
      tables.map(([aId, bId]) => [aId, bId]),
    )
    for (const [table, [aId, bId, tail]] of tables.entries())
      if (bId) await playSealed({ ...event, id: `preview-tournament-swiss-battle-${round}-${table + 1}`, players: [aId, bId], tail })
  }
}

/** Both teams have revealed their defenders, and the login's team is choosing its attackers. */
export async function seedTeamTournament({ repository, createRevealedEvent, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival, stranger, wanderer } = users
  const token = 'preview-tournament-teams'
  const eventToken = 'preview-event-teams'
  const wolves = 'Iron Wolves'
  const kings = 'Ash Kings'
  await createRevealedEvent({
    token,
    eventToken,
    ownerId: preview,
    name: 'Winter Team Clash',
    description: 'Teams of three over two Swiss rounds; each meeting’s teams choose defenders and attackers.',
    visibility: 'public',
    format: '1v1',
    rounds: 2,
    teams: { size: 3, scoring: 'games' },
    entries: [
      { seat: [preview, 'preview-necrons-cursed-skyshroud'], squad: wolves },
      { seat: [ally, 'preview-ally-astra-militarum'], squad: wolves },
      { seat: [stranger, 'preview-stranger-aeldari'], squad: wolves },
      { seat: [opponent, 'preview-opponent-orks'], squad: kings },
      { seat: [rival, 'preview-rival-orks'], squad: kings },
      { seat: [wanderer, 'preview-wanderer-orks'], squad: kings },
    ],
  })
  const sealedEvent = await repository.sealedEventByToken(token, preview, eventToken)
  if (sealedEvent?.squadMatches.length) return
  const [first, second] = sealedEvent!.squads.map((squad) => squad.id)
  const paired = await repository.pairSealedEventRound({ token, eventToken, ownerId: preview, round: 1, pairs: [[first!, second!]] })
  if (paired !== 'paired') throw new Error(`Winter Team Clash could not be paired: ${paired}`)
  for (const [ownerId, defender] of [
    [preview, ally],
    [opponent, rival],
  ] as const) {
    const result = await repository.pickSquad({ token, eventToken, ownerId, round: 1, table: 1, step: 0, userIds: [defender] })
    if (typeof result !== 'object' && result !== 'chosen') throw new Error(`Winter Team Clash could not pick a defender: ${result}`)
  }
}

type Crowd = { id: string; rosterId: string }[]

async function seedCrowdGroup(seeder: PreviewSeeder, crowd: Crowd) {
  const { repository, now, createGroup, publishLeague, leagueFixtures, playFixture } = seeder
  const token = 'preview-crowd-group'
  if (await repository.groupByToken(token)) return
  const owner = crowd[0]!.id
  await createGroup(token, owner, { ...PREVIEW_CROWD_GROUP, visibility: 'public', admission: 'automatic' })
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

async function seedCrowdSwiss({ createRevealedEvent, pairRound, playSealed }: PreviewSeeder, entrants: Crowd) {
  const token = 'preview-crowd-swiss'
  const event = { ...PREVIEW_CROWD_TOURNAMENT, token, eventToken: 'preview-crowd-swiss-event', ownerId: entrants[0]!.id }
  await createRevealedEvent({
    ...event,
    visibility: 'public',
    format: '1v1',
    rounds: 3,
    entries: entrants.map((player) => ({ seat: [player.id, player.rosterId] })),
  })
  const matchPoints = new Map(entrants.map((player) => [player.id, 0]))
  let order = previewFaker.helpers.shuffle(entrants.map((player) => player.id))
  for (const round of [1, 2, 3]) {
    const pairs = Array.from({ length: order.length / 2 }, (_, table): [string, string] => [order[table * 2]!, order[table * 2 + 1]!])
    await pairRound(event, round, pairs)
    for (const [table, [aId, bId]] of pairs.entries()) {
      // The last round is under way: its first half of tables finished, the rest still playing.
      const playing = round === 3 && table >= pairs.length / 2
      const { winnerId, loserId, scores } = generatedResult(aId, bId)
      if (!playing) matchPoints.set(winnerId, matchPoints.get(winnerId)! + 3)
      const tail: Command[] = playing ? [{ kind: 'begin-battle', firstPlayerId: aId }] : finished(winnerId, loserId, scores)
      await playSealed({ ...event, id: `${token}-battle-${round}-${table + 1}`, players: [aId, bId], tail })
    }
    // Swiss pairs players on the same score, top of the table first.
    order = order.toSorted((left, right) => matchPoints.get(right)! - matchPoints.get(left)!)
  }
}

/** A busy group and Swiss tournament beside the hand-built ones the tests rely on. */
export async function seedCrowdEvents(seeder: PreviewSeeder, accountId: (email: string) => string) {
  if (!SEEDED_CROWD.length) return
  const crowd = SEEDED_CROWD.map((player) => ({ id: accountId(player.email), rosterId: player.rosters[0]!.id }))
  await seedCrowdGroup(seeder, crowd)
  await seedCrowdSwiss(seeder, crowd.slice(4))
}
