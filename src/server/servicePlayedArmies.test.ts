import { expect, it, vi } from 'vitest'
import { battleCard } from './battleCard.fixtures'
import { ALICE, BOB, NAMES, builtRoster, log } from '../core/battle.fixtures'
import type { Command } from '../core/battle'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'
import { fieldsUnits } from '../core/rosterDiscovery'

type Fielded = { catalogueId?: string; entryId?: string }
const fielded = (name: string, { catalogueId, entryId = 'immortals' }: Fielded = {}): Command => {
  const command = builtRoster(name, ['Immortals']) as Extract<Command, { kind: 'attach-roster' }>
  const built = { ...command.roster.built!, ...(catalogueId ? { catalogueId } : {}), picks: [{ entryId, note: 'Private plan' }] }
  return { ...command, roster: { ...command.roster, built } }
}

function fixture({ finished = true, bob }: { finished?: boolean; bob?: Fielded } = {}) {
  const history = {
    battle: { id: 'battle', token: 'token', createdAt: 0 },
    players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
    log: log(
      [ALICE, fielded('Alice army')],
      [BOB, fielded('Bob army', bob)],
      [ALICE, { kind: 'begin-battle', firstPlayerId: ALICE }],
      ...(finished ? [[ALICE, { kind: 'end-battle', reason: 'conceded', concededBy: BOB }] as [string, Command]] : []),
    ),
    revision: 7,
  }
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
    playedBattlesByIds: vi.fn().mockResolvedValue([history]),
    publicBattles: vi.fn().mockResolvedValue({ battles: [battleCard(history)], nextCursor: null }),
    playedBattleRevisions: vi.fn().mockResolvedValue([{ battleId: 'battle', revision: 7 }]),
    playedBattleCards: vi.fn().mockResolvedValue([battleCard(history)]),
    profilesByIds: vi.fn().mockResolvedValue(new Map(NAMES.map((player) => [player.id, player]))),
  } as unknown as RepositoryPort
  return {
    service: new PraetoriumService(
      repository,
      () => 10,
      () => 0,
    ),
    repository,
  }
}

it('lists both armies of a finished public battle', async () => {
  const { service } = fixture()
  expect((await service.battleFeedService.playedArmies(null)).armies.map((army) => army.name)).toEqual(['Alice army', 'Bob army'])
})

it('reads armies only from the public feed, which leaves out the reader’s own battles', async () => {
  const { service, repository } = fixture()
  await service.battleFeedService.playedArmies('reader')
  expect(repository.publicBattles).toHaveBeenCalledWith(expect.objectContaining({ viewerId: 'reader' }))
})

it('reads one log when pricing both sides’ played armies', async () => {
  const { service, repository } = fixture()
  const { armies } = await service.battleFeedService.playedArmies(null)
  const picks = await service.battleFeedService.playedArmyPicks(armies, null)
  expect({ reads: vi.mocked(repository.playedBattlesByIds).mock.calls, entries: picks.map((army) => army?.picks[0]?.entryId) }).toEqual({
    reads: [[['battle'], null]],
    entries: ['immortals', 'immortals'],
  })
})

it('reads a list fielded on a rules version folded since as the current datasheets, for the Unit filter and pricing alike', async () => {
  // Marneus Calgar on the early MFM 1.5 Ultramarines book: edition-migrations.json folds the book into the current one,
  // and retired-ids.json replaces the datasheet ID with the current one.
  const replacement = '984d-c25b-86dd-9970'
  const { service } = fixture({
    bob: { catalogueId: 'legacy-profiles~a603-5039-f08d-e841', entryId: 'profile-unit-a603-5039-f08d-e841-5302-e1f9-0338-76f9' },
  })
  const { armies } = await service.battleFeedService.playedArmies(null)
  const priced = await service.battleFeedService.playedArmyPicks(armies, null)
  const copied = await service.battleFeedService.playedArmy('token', BOB)
  const entries = copied?.copy.picks.map((pick) => pick.entryId) ?? []
  expect({
    priced: priced[1]?.picks.map((pick) => pick.entryId),
    copied: entries,
    filtered: fieldsUnits({ in: [replacement], out: [] }, entries),
  }).toEqual({
    priced: [replacement],
    copied: [replacement],
    filtered: true,
  })
})

it('gives a reader who may watch the battle the army to copy', async () => {
  const { service } = fixture()
  expect((await service.battleFeedService.playedArmy('token', BOB))?.name).toBe('Bob army')
})

it('refuses an army from a battle still being played', async () => {
  const { service } = fixture({ finished: false })
  expect(await service.battleFeedService.playedArmy('token', BOB)).toBeNull()
})

it('refuses an army from a deleted battle', async () => {
  const { service, repository } = fixture()
  vi.mocked(repository.battleHistoryByToken).mockResolvedValue(undefined)
  expect(await service.battleFeedService.playedArmy('token', BOB)).toBeNull()
})

it('says the army whose opponent conceded won', async () => {
  const { service } = fixture()
  expect((await service.battleFeedService.playedArmies(null)).armies[0]?.outcome.result).toBe('won')
})

it('names the opposing army’s faction from the catalogue', async () => {
  const { service } = fixture()
  const factions = [{ id: 'cat', slug: 'death-guard', displayName: 'Death Guard', icon: null }]
  expect(
    (await service.battleFeedService.playedArmies(null, undefined, factions)).armies[0]?.outcome.opponents.map(
      (faction) => faction.displayName,
    ),
  ).toEqual(['Death Guard'])
})

it('counts every public army except those of battles the reader sat in, which their feed leaves out', async () => {
  const { service } = fixture()
  expect(await service.battleFeedService.playedCountLists(ALICE)).toEqual([])
})

it('counts every army of a public battle for a reader who did not sit in it', async () => {
  const { service } = fixture()
  expect((await service.battleFeedService.playedCountLists('reader'))?.map((list) => list.result)).toEqual(['won', 'lost'])
})

/** The public feed holding `count` battles, newest first, each a copy of the fixture's. */
async function feed(count: number) {
  const made = fixture()
  const [card] = (await made.repository.publicBattles({ limit: 1 })).battles
  const cards = Array.from({ length: count }, (_, index) => ({
    ...card!,
    battle: { ...card!.battle, id: `battle-${index}` },
    at: count - index,
  }))
  vi.mocked(made.repository.playedBattleRevisions).mockResolvedValue(
    cards.map(({ battle, revision }) => ({ battleId: battle.id, revision })),
  )
  vi.mocked(made.repository.playedBattleCards).mockImplementation(async (ids) => cards.filter(({ battle }) => ids.includes(battle.id)))
  vi.mocked(made.repository.publicBattles).mockImplementation(async ({ limit, before }) => {
    const rest = before ? cards.filter(({ at }) => at < before.at) : cards
    const battles = rest.slice(0, limit)
    const last = battles.at(-1)
    return { battles, nextCursor: last && rest.length > limit ? { at: last.at, id: last.battle.id } : null }
  })
  return made
}

it('counts the armies of every public battle, however many reads they take', async () => {
  const { service } = await feed(501)
  expect((await service.battleFeedService.playedCountLists('reader'))?.length).toBe(1_002)
})

it('reads a battle again only once it changed or a player in it took another name', async () => {
  const { service, repository } = await feed(2)
  const walk = async () => {
    vi.mocked(repository.playedBattleCards).mockClear()
    for await (const _page of service.battleFeedService.playedArmyPages(factions));
    return vi.mocked(repository.playedBattleCards).mock.calls.flatMap(([ids]) => ids)
  }
  const factions: [] = []
  await walk()
  expect(await walk()).toEqual([])
  vi.mocked(repository.playedBattleRevisions).mockResolvedValue([
    { battleId: 'battle-0', revision: 99 },
    { battleId: 'battle-1', revision: (await repository.publicBattles({ limit: 1 })).battles[0]!.revision },
  ])
  expect(await walk()).toEqual(['battle-0'])
  vi.mocked(repository.profilesByIds).mockResolvedValue(new Map())
  expect(await walk()).toEqual(['battle-0', 'battle-1'])
})

it('ends a filtered page after the dozen battles that fill it, and continues from there', async () => {
  const { service } = await feed(40)
  const older = (armies: readonly { battleId: string }[]) => armies.filter(({ battleId }) => Number(battleId.slice(7)) >= 12)
  const page = await service.battleFeedService.playedArmies(null, null, [], (armies) => older(armies) as typeof armies)
  expect({ armies: page.armies.length, nextCursor: page.nextCursor }).toEqual({ armies: 24, nextCursor: { at: 17, id: 'battle-23' } })
})

it('ends at a cursor whose remaining battles have since left the feed', async () => {
  const { service } = await feed(3)
  expect(await service.battleFeedService.playedArmies(null, { at: 1, id: 'battle-2' })).toEqual({ armies: [], nextCursor: null })
})
