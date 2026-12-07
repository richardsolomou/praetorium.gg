import { expect, it, vi } from 'vitest'
import { battleCard } from './battleCard.fixtures'
import { ALICE, BOB, NAMES, log } from '../core/battle.fixtures'
import type { Command } from '../core/battle'
import type { RepositoryPort } from './productRepository'
import { PraetoriumService } from './service'

const army = (entryIds: string[], catalogueId = 'cat'): Command => ({
  kind: 'attach-roster',
  roster: {
    name: 'Army',
    text: entryIds.join('\n'),
    built: {
      catalogueId,
      revision: 'rev',
      limit: 2000,
      detachment: 'Detachment',
      disposition: 'reconnaissance',
      units: entryIds.map((entryId, index) => ({ key: `${index}-${entryId}`, name: entryId, points: 100, models: 1, entryId })),
    },
  },
})

const battle = (id: string, ...entries: Parameters<typeof log>) => ({
  battle: { id, token: id, createdAt: 0 },
  players: NAMES.map((player, side) => ({ ...player, side, automated: false })),
  log: log(...entries),
})

function fielded(battles: ReturnType<typeof battle>[], rosters: { catalogueId: string; archived: boolean }[] = []) {
  const repository = {
    battlesSeatedBy: vi.fn().mockResolvedValue(battles.map(battleCard)),
    rostersByUser: vi.fn().mockResolvedValue(rosters),
  } as unknown as RepositoryPort
  return new PraetoriumService(
    repository,
    () => 0,
    () => 0,
  ).profileService.fieldedDatasheets(ALICE)
}

it('suggests nothing before the player has fielded an army', async () => {
  expect(await fielded([])).toEqual([])
})

it('counts each datasheet once per battle in the player’s own army', async () => {
  expect(await fielded([battle('one', [ALICE, army(['overlord', 'warriors', 'warriors'])])])).toEqual([
    { entryId: 'overlord', battles: 1 },
    { entryId: 'warriors', battles: 1 },
  ])
})

it('orders datasheets by how many battles used them and ignores the opponent’s army', async () => {
  expect(
    await fielded([
      battle('one', [ALICE, army(['warriors', 'overlord'])], [BOB, army(['boyz'])]),
      battle('two', [ALICE, army(['overlord'])]),
    ]),
  ).toEqual([
    { entryId: 'overlord', battles: 2 },
    { entryId: 'warriors', battles: 1 },
  ])
})

it('leaves out armies the player has archived every roster for', async () => {
  expect(
    await fielded(
      [battle('one', [ALICE, army(['overlord'], 'necrons')]), battle('two', [ALICE, army(['boyz'], 'orks')])],
      [
        { catalogueId: 'necrons', archived: true },
        { catalogueId: 'orks', archived: false },
      ],
    ),
  ).toEqual([{ entryId: 'boyz', battles: 1 }])
})

it('reads a datasheet fielded on a rules version folded since as the current one, so a collection matches it', async () => {
  // Marneus Calgar on the early MFM 1.5 Ultramarines book: edition-migrations.json folds the book into the current one,
  // and retired-ids.json replaces the datasheet ID with the current one.
  const calgar = army(['profile-unit-a603-5039-f08d-e841-5302-e1f9-0338-76f9'], 'legacy-profiles~a603-5039-f08d-e841')
  expect(await fielded([battle('one', [ALICE, calgar])])).toEqual([{ entryId: '984d-c25b-86dd-9970', battles: 1 }])
})

it('keeps an army whose other roster still holds the book a rules version folded since, which is the same army', async () => {
  // The early MFM 1.5 Ultramarines book, which edition-migrations.json folds into the current one: a roster the rewrite
  // skips, such as an unrevealed sealed entry's source, still holds it, so the army has a roster that is not archived.
  expect(
    await fielded(
      [battle('one', [ALICE, army(['warriors'], '4029-9237-e8db-af55')])],
      [
        { catalogueId: 'legacy-profiles~a603-5039-f08d-e841', archived: false },
        { catalogueId: '4029-9237-e8db-af55', archived: true },
      ],
    ),
  ).toEqual([{ entryId: 'warriors', battles: 1 }])
})

it('reads a datasheet fielded on a frozen book no fold covers as the current one', async () => {
  // Assault Intercessors with Jump Packs on the Space Marines book of the early MFM 1.5 snapshot, which no fold covers:
  // retired-ids.json replaces the datasheet ID, a dead one no served rules version uses.
  const intercessors = army(['profile-unit-e0af-67df-9d63-8fb8-7648-0a7c-895d-1d9a'], 'legacy-profiles~e0af-67df-9d63-8fb8')
  expect(await fielded([battle('one', [ALICE, intercessors])])).toEqual([{ entryId: 'ce90-be8f-9f47-6641', battles: 1 }])
})
