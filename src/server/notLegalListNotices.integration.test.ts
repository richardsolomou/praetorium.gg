import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { frozenPickKey } from '../core/frozenPicks'
import type { RosterPick } from '../core/roster'
import { freshDatabase } from '../db/testDatabase'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { calculateRosterPrice, savedRosterPriceInput } from '../shared/pricing'
import { vsFirstPickOf } from '../shared/vsDataPicks'
import { AccountRepository } from './accountRepository'
import { legalLists, type NotLegalListRun, notLegalListNotices } from './notLegalListNotices'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { pushNotifier, storeThenPush } from './pushNotifier'
import { gladiusList, intercessorSquad, spaceMarines, vsOnlyCatalogue, vsOnlyLoaded } from './vsOnly.fixtures'

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })
const captain = 'space-marines.captain-in-gravis-armour'
/** The saved datasheet entry the frozen maps read as the Captain. */
const captainEntry = '152d-fdb1-dfcd-2251'
const launcher = intercessorSquad.grenadeLauncher

/**
 * The seed with a Captain to lead, one Grenade Launcher for each `perModels` Intercessors, and a five-model squad at
 * `fivePoints`: an update that lowers the cap and reprices the small squad refuses a full squad with two launchers at
 * the same points.
 */
const catalogue = (perModels: number, fivePoints: number): LoadedCatalogue =>
  vsOnlyCatalogue(
    vsOnlyLoaded({
      definitions: {
        unit: {
          [captain]: record('Captain in Gravis Armour', {
            faction: spaceMarines.faction,
            coreAbilities: [],
            factionKeywords: ['ADEPTUS ASTARTES'],
            keywords: ['CHARACTER', 'IMPERIUM', 'INFANTRY', 'GRAVIS', 'ADEPTUS ASTARTES', 'CAPTAIN'],
            sizes: [1],
          }),
        },
        model: { [`${captain}.captain`]: record('Captain in Gravis Armour', { unit: captain, min: 1, max: 1, wargear: {} }) },
        'roster-option': {
          [intercessorSquad.wargearOption]: record('Intercessor wargear', {
            unit: intercessorSquad.unit,
            carrier: intercessorSquad.intercessor,
            per: 'carrier',
            choose: { min: 0, max: 1 },
            choices: [launcher],
            caps: [{ choices: [launcher], max: 1, per: { models: perModels } }],
          }),
        },
      },
      factions: [
        {
          id: spaceMarines.faction,
          detachments: [],
          units: [
            { id: captain, name: 'Captain in Gravis Armour', tiers: [{ copies: { from: 1 }, costs: [{ models: 1, points: 90 }] }] },
            {
              id: intercessorSquad.unit,
              name: 'Intercessor Squad',
              tiers: [
                {
                  copies: { from: 1 },
                  costs: [
                    { models: 5, points: fivePoints },
                    { models: 10, points: 170 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }),
  )
const before = catalogue(5, 85)
const after = catalogue(10, 90)

const leader: RosterPick = {
  entryId: captainEntry,
  vs: { ...vsFirstPickOf(before, gladiusList, captainEntry)!, warlord: `${captain}.captain` },
}
const fullSquad = (launchers: number): RosterPick => ({
  entryId: intercessorSquad.entryId,
  vs: {
    models: { [intercessorSquad.sergeant]: 1, [intercessorSquad.intercessor]: 9 },
    options: { [intercessorSquad.wargearOption]: { [launcher]: launchers } },
  },
})
const smallSquad: RosterPick = { entryId: intercessorSquad.entryId, vs: vsFirstPickOf(before, gladiusList, intercessorSquad.entryId)! }
// A Captain saved by catalogue choices VS Data couldn't take over, which only its kept record reads (`frozenPickNotices`).
const keptCaptain: RosterPick = { entryId: 'captain-entry', choices: { 'wargear-choice': 'relic-blade' } }
const kept: RosterPick = {
  ...keptCaptain,
  frozen: {
    key: frozenPickKey(keptCaptain),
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
  },
}

describe.skipIf(!process.env.DATABASE_URL)('not-legal list notices', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let repository: ProductRepository
  let operator: ProductOperator
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
    repository = new ProductRepository(new AccountRepository(fresh.database), operator)
  })
  afterAll(() => fresh?.close())

  async function list(userId: string, id: string, name: string, picks: RosterPick[], now = 1) {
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
      printedDefaults: true,
      now,
    })
  }

  const priced = (loaded: LoadedCatalogue): Pick<NotLegalListRun, 'serve' | 'price'> => ({
    serve: async (roster) => roster,
    price: (roster) => calculateRosterPrice(savedRosterPriceInput(roster), loaded, null),
  })
  const told = async (userId: string) =>
    (await repository.noticesByUser(userId, Date.now())).filter((notice) => notice.kind === 'roster-not-legal')

  it('tells each owner once of their lists the update refused at the same points with nothing to reselect', async () => {
    await list('alice', 'alice-strike', 'Strike', [leader, fullSquad(2)])
    await list('alice', 'alice-patrol', 'Patrol', [leader, fullSquad(2)])
    // Repriced, still legal, archived, saved since, holding a kept unit, and never legal: each left to another notice or none.
    await list('bob', 'bob-list', 'Repriced', [leader, fullSquad(2), smallSquad])
    await list('carol', 'carol-list', 'Legal', [leader, fullSquad(1)])
    await list('dave', 'dave-list', 'Shelved', [leader, fullSquad(2)])
    await list('erin', 'erin-list', 'Edited', [leader, fullSquad(2)])
    await list('frank', 'frank-list', 'Kept', [leader, fullSquad(2), kept])
    await list('gina', 'gina-list', 'Overloaded', [leader, fullSquad(3)])

    const recorded = await legalLists(fresh.database, priced(before))
    expect(recorded.legal.map((mark) => mark.id).toSorted()).toEqual([
      'alice-patrol',
      'alice-strike',
      'bob-list',
      'carol-list',
      'dave-list',
      'erin-list',
    ])
    // Before the update the catalogue built the Captain the record keeps, so the list was legal at these points.
    const legalBefore = new Map([...recorded.legal, { id: 'frank-list', updatedAt: 1, points: 340 }].map((mark) => [mark.id, mark]))

    await operator.setRosterArchived('dave-list', 'dave', true, 2)
    await list('erin', 'erin-list', 'Edited', [leader, fullSquad(2)], 2)

    const run = (send: boolean) =>
      notLegalListNotices(fresh.database, {
        ...priced(after),
        legalBefore,
        send: send ? storeThenPush(repository, pushNotifier(repository, { app: null, web: null })) : undefined,
      })
    expect(await run(false)).toMatchObject({
      compared: 6,
      savedSince: 1,
      stillLegal: 1,
      repriced: 1,
      toReselect: 1,
      lists: 2,
      owners: 1,
      due: 1,
      sent: 0,
    })
    expect(await told('alice')).toEqual([])

    expect(await run(true)).toMatchObject({ sent: 1, alreadyTold: 0 })
    const reason = 'Intercessor Squad: takes at most 1 Grenade Launcher, has 2'
    expect(await told('alice')).toMatchObject([
      {
        actorId: '',
        rosters: [
          { id: 'alice-patrol', name: 'Patrol', reason },
          { id: 'alice-strike', name: 'Strike', reason },
        ],
        count: 2,
      },
    ])

    expect(await run(true)).toMatchObject({ owners: 1, alreadyTold: 1, sent: 0 })
    expect(await told('alice')).toHaveLength(1)
    for (const owner of ['bob', 'carol', 'dave', 'erin', 'frank', 'gina']) expect(await told(owner)).toEqual([])
  })
})
