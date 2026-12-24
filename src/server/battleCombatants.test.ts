import { expect, it, vi } from 'vitest'
import { rosterCombatantsSchema } from '../contracts/combatCalculation'
import { app } from './app'
import { battleCombatants } from './battleCombatants'

vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

const roster = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
}
const request = (battle?: { token: string; playerId: string; rosterSeq: number }) =>
  rosterCombatantsSchema.parse({ ...roster, pickIndices: [2], ...(battle ? { battle } : {}) })

it('says the battle’s freeze of an army is still to come apart from its units, even where it can read none of them', async () => {
  vi.mocked(app).mockReturnValue({
    // The army's book isn't served here, so every unit reads as nothing.
    catalogueFor: async () => null,
    rulesFor: async () => null,
    service: { fieldedCombat: vi.fn().mockResolvedValue({ pending: true }) },
  } as never)
  expect(await battleCombatants('alice', request({ token: 'token', playerId: 'bob', rosterSeq: 3 }))).toEqual({
    combatants: [null],
    pending: true,
  })
})
