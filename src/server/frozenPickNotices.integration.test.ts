import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type FrozenPick, frozenPickKey } from '../core/frozenPicks'
import type { RosterPick } from '../core/roster'
import { freshDatabase } from '../db/testDatabase'
import { calculateRosterPrice, savedRosterPriceInput } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { AccountRepository } from './accountRepository'
import { frozenPickNotices } from './frozenPickNotices'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { pushNotifier, storeThenPush } from './pushNotifier'
import { gladiusList, intercessorSquad, vsOnlyCatalogue } from './vsOnly.fixtures'

// Saved lists once the BSData catalogue is gone (`vsOnlyCatalogue`): a squad VS Data fields, and Captains saved by their
// catalogue choices, which VS Data couldn't take over and only a kept record still reads.
const loaded = vsOnlyCatalogue()
const squad: RosterPick = {
  entryId: intercessorSquad.entryId,
  vs: vsFirstPickOf(loaded, gladiusList, intercessorSquad.entryId)!,
}
const captain: RosterPick = { entryId: 'captain-entry', choices: { 'wargear-choice': 'relic-blade' } }
const record = (pick: RosterPick): FrozenPick => ({
  key: frozenPickKey(pick),
  rulesVersion: 'mfm-1-7',
  capturedAt: 1,
  name: 'Captain',
  points: 80,
  models: 1,
  wargear: [{ name: 'Relic blade', count: 1 }],
  enhancements: [],
  upgrades: [],
  errors: [],
  combat: null,
})
const kept: RosterPick = { ...captain, frozen: record(captain) }
const edited: RosterPick = { ...kept, choices: { 'wargear-choice': 'power-fist' } }

describe.skipIf(!process.env.DATABASE_URL)('frozen pick notices', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let repository: ProductRepository
  let operator: ProductOperator
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
    repository = new ProductRepository(new AccountRepository(fresh.database), operator)
  })
  afterAll(() => fresh?.close())

  async function list(userId: string, id: string, name: string, picks: RosterPick[]) {
    await operator.saveRoster({
      id,
      userId,
      name,
      catalogueId: gladiusList.catalogueId,
      detachmentId: JSON.stringify(gladiusList.detachmentIds),
      disposition: null,
      limit: gladiusList.limit,
      picks: JSON.stringify(picks),
      prep: null,
      tags: '[]',
      waivedRules: '[]',
      optionalRules: '[]',
      borrowedDetachmentId: null,
      visibility: 'private',
      source: 'editable',
      // As every row reads once its migration has run; a row without it reads each pick floored, off its record's key.
      printedDefaults: true,
      now: 1,
    })
  }

  // Erin's list is served a published translation for its kept pick, so VS Data builds it and it reads no record.
  const run = (options: { send?: boolean; limit?: number; stop?: () => string | undefined } = {}) =>
    frozenPickNotices(fresh.database, {
      serve: async (roster) =>
        roster.id === 'erin-list'
          ? { ...roster, picks: roster.picks.map((pick) => (pick.frozen ? { ...pick, translatedVs: squad.vs } : pick)) }
          : roster,
      price: (roster) => calculateRosterPrice(savedRosterPriceInput(roster), loaded, null),
      send: options.send ? storeThenPush(repository, pushNotifier(repository, { app: null, web: null })) : undefined,
      limit: options.limit,
      stop: options.stop,
    })
  const told = async (userId: string) =>
    (await repository.noticesByUser(userId, Date.now())).filter((notice) => notice.kind === 'roster-units-to-reselect')

  it('tells each owner once which lists and units read from a kept record, one at a time when limited', async () => {
    await list('alice', 'alice-strike', 'Strike', [squad, kept])
    await list('alice', 'alice-patrol', 'Patrol', [kept, squad, kept])
    await list('bob', 'bob-list', '', [kept])
    // An edited pick no longer reads its record, and an archived list sends nothing.
    await list('carol', 'carol-list', 'Edited', [squad, edited])
    await list('dave', 'dave-list', 'Shelved', [kept])
    await list('erin', 'erin-list', 'Translated', [kept])
    await operator.setRosterArchived('dave-list', 'dave', true, 2)

    const dry = await run()
    expect(dry).toMatchObject({ owners: 2, lists: 3, units: 4, sent: 0 })
    expect(await told('alice')).toEqual([])

    expect(await run({ send: true, stop: () => 'stopped by the stop file' })).toMatchObject({
      sent: 0,
      stopped: 'stopped by the stop file',
    })
    expect(await told('alice')).toEqual([])

    expect(await run({ send: true, limit: 1 })).toMatchObject({ sent: 1, alreadyTold: 0 })
    expect(await told('alice')).toMatchObject([
      {
        actorId: '',
        rosters: [
          { id: 'alice-patrol', name: 'Patrol', units: [{ name: 'Captain', count: 2 }], count: 2 },
          { id: 'alice-strike', name: 'Strike', units: [{ name: 'Captain', count: 1 }], count: 1 },
        ],
        count: 2,
      },
    ])
    expect(await told('bob')).toEqual([])

    expect(await run({ send: true })).toMatchObject({ sent: 1, alreadyTold: 1 })
    expect(await told('bob')).toMatchObject([{ rosters: [{ id: 'bob-list', name: 'Unnamed roster', count: 1 }], count: 1 }])

    expect(await run({ send: true })).toMatchObject({ owners: 2, sent: 0, alreadyTold: 2 })
    expect((await told('alice')).length + (await told('bob')).length).toBe(2)
    expect(await told('carol')).toEqual([])
    expect(await told('dave')).toEqual([])
    expect(await told('erin')).toEqual([])
  })
})
