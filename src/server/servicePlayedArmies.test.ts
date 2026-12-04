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
  }
  const repository = {
    battleHistoryByToken: vi.fn().mockResolvedValue(history),
    playedBattlesByIds: vi.fn().mockResolvedValue([history]),
    publicBattles: vi.fn().mockResolvedValue({ battles: [battleCard(history)], nextCursor: null }),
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
  expect(await service.battleFeedService.everyPlayedArmy(ALICE)).toEqual([])
})

it('counts every army of a public battle for a reader who did not sit in it', async () => {
  const { service } = fixture()
  expect((await service.battleFeedService.everyPlayedArmy('reader'))?.map((army) => army.name)).toEqual(['Alice army', 'Bob army'])
})

/** A public feed of `pages` pages of one finished battle each, past the 20 pages a priced read takes. */
async function longFeed(pages: number) {
  const made = fixture()
  const [card] = (await made.repository.publicBattles({ limit: 1 })).battles
  vi.mocked(made.repository.publicBattles).mockImplementation(async ({ before }) => {
    const at = before?.at ?? 0
    return { battles: [card!], nextCursor: at + 1 < pages ? { at: at + 1, id: 'battle' } : null }
  })
  return made.service
}

it('counts the armies of every public battle, past the pages a priced read takes', async () => {
  const service = await longFeed(21)
  expect((await service.battleFeedService.everyPlayedArmy('reader'))?.length).toBe(42)
})

it('gives a priced read the newest battles’ armies, and says older battles were left out', async () => {
  const service = await longFeed(21)
  const { armies, partial } = await service.battleFeedService.newestPlayedArmies()
  expect({ armies: armies.length, partial }).toEqual({ armies: 40, partial: true })
})
