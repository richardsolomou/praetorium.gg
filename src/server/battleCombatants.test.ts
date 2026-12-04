import { expect, it, vi } from 'vitest'
import { rosterCombatantsSchema } from '../contracts/combatCalculation'
import { frozenCombatIn } from '../shared/frozenCombat'
import { app } from './app'
import { battleCombatants } from './battleCombatants'
import { preferenceBook } from './combatPreferences.fixtures'

vi.mock('./app', () => ({ app: vi.fn() }))
vi.mock('./servedVsData', () => ({ servedVsDataUnits: async () => null }))

const roster = {
  catalogueId: 'cat',
  detachmentIds: [],
  picks: [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }],
}

/** A battle whose army froze on a book whose support character carries a Staff, read once the book arms it with plasma. */
function fielded(frozen: { picks: typeof roster.picks } | null = { picks: roster.picks }) {
  const fieldedCombat = vi.fn().mockResolvedValue(frozen && { frozen: frozenCombatIn(preferenceBook(true), null, roster), ...frozen })
  vi.mocked(app).mockReturnValue({
    catalogueFor: async () => preferenceBook(false),
    rulesFor: async () => null,
    service: { fieldedCombat },
  } as never)
  return fieldedCombat
}
const weapons = (answer: Awaited<ReturnType<typeof battleCombatants>>) =>
  answer.map((combatant) => combatant?.selected.profiles.filter((profile) => profile.type !== 'Unit').map((profile) => profile.name))
const request = (battle?: { token: string; playerId: string; rosterSeq: number }) =>
  rosterCombatantsSchema.parse({ ...roster, pickIndices: [2], ...(battle ? { battle } : {}) })

it('answers a battle’s army from what it froze, as the viewer may read it', async () => {
  const fieldedCombat = fielded()
  expect(weapons(await battleCombatants('alice', request({ token: 'token', playerId: 'bob', rosterSeq: 3 })))).toEqual([['Staff']])
  expect(fieldedCombat).toHaveBeenCalledWith('token', 'alice', 'bob', 3)
})

it('reads the current catalogue outside a battle, and for an army its battle froze nothing of', async () => {
  fielded(null)
  const current = [['Plasma - focused', 'Plasma - spread']]
  expect(weapons(await battleCombatants('alice', request({ token: 'token', playerId: 'bob', rosterSeq: 3 })))).toEqual(current)
  expect(weapons(await battleCombatants('alice', request()))).toEqual(current)
})

it('reads the current catalogue for a list that no longer matches the one the battle froze', async () => {
  fielded({ picks: [{ entryId: 'squad' }] })
  expect(weapons(await battleCombatants('alice', request({ token: 'token', playerId: 'bob', rosterSeq: 3 })))).toEqual([
    ['Plasma - focused', 'Plasma - spread'],
  ])
})
