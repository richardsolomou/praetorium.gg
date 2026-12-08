import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import { ALICE, BOB, builtRoster } from '../core/battle.fixtures'
import { freshDatabase } from '../db/testDatabase'
import { FreezeRefused, frozenCombatIn } from '../shared/frozenCombat'
import { rosterCombatants } from '../shared/rosterCombatants'
import type { AccountRepository } from './accountRepository'
import { app } from './app'
import { battleCombatants } from './battleCombatants'
import { combatFreezeQueue } from './combatFreezeQueue'
import { preferenceBook } from './combatPreferences.fixtures'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { freezeFieldedLater } from './rosterUsage'
import { PraetoriumService } from './service'

vi.mock('./app', () => ({ app: vi.fn() }))

// An army past fielding's 30 units fields without a freeze; the server freezes it off the click, and its battle's
// simulator then reads it as fielded, whatever the catalogue serves since.
describe.skipIf(!process.env.DATABASE_URL)('an army fielded past fielding’s limits', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  // A squad led by a leader and a support character, whose weapon the later catalogue changes, then 28 more squads.
  const picks = [
    { entryId: 'squad' },
    { entryId: 'leader', attachedTo: 0 },
    { entryId: 'support', attachedTo: 0 },
    ...Array.from({ length: 28 }, () => ({ entryId: 'squad' })),
  ]
  const list = { catalogueId: 'cat', detachmentIds: [], picks }
  type Unit = { selected: { name: string; profiles: readonly { name: string }[] } }
  /** What the simulator reads of each unit: its name and its weapons and stats, and those of the units standing with it. */
  const read = (combatants: readonly ((Unit & { companions: readonly Unit[] }) | null | undefined)[] | null) =>
    combatants?.map(
      (combatant) =>
        combatant &&
        [combatant, ...combatant.companions].map((member) => [
          member.selected.name,
          member.selected.profiles.map((profile) => profile.name),
        ]),
    )

  it('freezes off the click, and its battle’s simulator reads it as fielded once the catalogue moves on', async () => {
    const fieldedBook = preferenceBook(true)
    expect(() => frozenCombatIn(fieldedBook, null, list)).toThrow(FreezeRefused)
    const operator = new ProductOperator(fresh.database)
    const accounts = {
      profilesByIds: async (ids: readonly string[]) => new Map(ids.map((id) => [id, { id, name: id, image: null }])),
      userById: async () => undefined,
    } as unknown as AccountRepository
    const repository = new ProductRepository(accounts, operator)
    const service = new PraetoriumService(
      repository,
      () => Date.now(),
      () => 0,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      combatFreezeQueue(freezeFieldedLater),
    )
    const instance = {
      catalogueGeneration: {},
      catalogueFor: async () => fieldedBook,
      rulesFor: async () => null,
      vsDataSummaries: async () => null,
      repository,
      service,
    }
    vi.mocked(app).mockReturnValue(instance as never)

    const token = randomUUID()
    await operator.createBattle({ id: randomUUID(), token, userId: ALICE, opponentIds: [BOB], now: Date.now() })
    const command = builtRoster('Big army', ['Squad']) as Extract<Command, { kind: 'attach-roster' }>
    const built = {
      ...command.roster.built!,
      revision: fieldedBook.index.revision,
      detachmentIds: [],
      picks,
      printedDefaults: true as const,
    }
    expect((await service.submit(token, ALICE, 0, { ...command, roster: { ...command.roster, built } })).result.outcome).toBe('appended')

    const pickIndices = picks.map((_, index) => index)
    const simulatorRead = { ...list, pickIndices, inactivePicks: [], battle: { token, playerId: ALICE, rosterSeq: 1 } }
    await vi.waitFor(async () => expect(await service.fieldedCombat(token, ALICE, ALICE, 1)).toHaveProperty('frozen'), {
      timeout: 30_000,
      interval: 100,
    })
    // The catalogue moves on: the support character's weapon choice is gone.
    const laterBook = preferenceBook(false)
    instance.catalogueFor = async () => laterBook
    const fielded = rosterCombatants(fieldedBook, null, { ...list, pickIndices, inactivePicks: [] })
    const live = rosterCombatants(laterBook, null, { ...list, pickIndices, inactivePicks: [] })
    expect(read(live)).not.toEqual(read(fielded))
    expect(read((await battleCombatants(ALICE, simulatorRead)).combatants)).toEqual(read(fielded))
  })
})
