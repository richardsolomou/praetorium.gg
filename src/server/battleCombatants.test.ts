import { expect, it, vi } from 'vitest'
import { rosterCombatantsSchema } from '../contracts/combatCalculation'
import { datasheetSchema } from '../contracts/schemas'
import { frozenCombatIn } from '../shared/frozenCombat'
import { app } from './app'
import { battleCombatants, frozenBattleCombatants } from './battleCombatants'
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
type Combatants = Awaited<ReturnType<typeof battleCombatants>>['combatants']
const weapons = (answer: Combatants | { combatants: Combatants }) =>
  ('combatants' in answer ? answer.combatants : answer).map((combatant) =>
    combatant?.selected.profiles.filter((profile) => profile.type !== 'Unit').map((profile) => profile.name),
  )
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

it.each([true, false])(
  'answers from what the battle froze for an army on a frozen book, for one unit or several (fielded=%s)',
  async (sentFielded) => {
    // The Space Marines book of the early MFM 1.5 snapshot, which no fold covers, and one of its datasheet IDs, which
    // retired-ids.json replaces: the frozen list is read on the request's own branch, fielded or not.
    const frozenBook = { catalogueId: 'legacy-profiles~e0af-67df-9d63-8fb8', fielded: sentFielded }
    const picks = [{ entryId: 'profile-unit-e0af-67df-9d63-8fb8-7648-0a7c-895d-1d9a' }, roster.picks[1]!, roster.picks[2]!]
    fielded({ picks })
    const battle = { token: 'token', playerId: 'bob', rosterSeq: 3 }
    const several = rosterCombatantsSchema.parse({ ...roster, ...frozenBook, picks, pickIndices: [2], battle })
    const one = datasheetSchema.parse({ ...roster, ...frozenBook, picks, entryId: 'support', pickIndex: 2, battle })
    const single = await frozenBattleCombatants('alice', { ...one, pickIndices: [2] })
    expect({ several: weapons(await battleCombatants('alice', several)), one: single && single !== 'pending' && weapons(single) }).toEqual({
      several: [['Staff']],
      one: [['Staff']],
    })
  },
)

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
