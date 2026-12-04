import { expect, it, vi } from 'vitest'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { app } from './app'
import { submittedBattleCommand } from './battleSubmission'
import { ANNA, BEN, REFEREE, refereed } from './referee.fixtures'

// Fielding freezes a list's units with VS Data's saves, which these fixtures hold none of.
vi.mock('./servedVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./servedVsData')>()),
  servedVsDataUnits: async () => null,
}))
vi.mock('./app', () => ({ app: vi.fn() }))

type Visibility = 'public' | 'unlisted' | 'private'

/**
 * A battle the referee set up between Anna and Ben, where `owner` saved the list with `visibility` and a note on its
 * unit. The battle and its seats are the service's own; only the saved list and the catalogue are stand-ins.
 */
async function withList(owner: string, visibility: Visibility) {
  const { service, token } = await refereed()
  const { saved, catalogue, rules } = sealedEventRosterFixture('released')
  const list = { ...saved, visibility, picks: saved.picks.map((pick) => ({ ...pick, note: 'Owner note' })) }
  service.rosterService.usableRoster = (async (userId: string) => (userId === owner ? { roster: list, lentBy: null } : null)) as never
  vi.mocked(app).mockReturnValue({
    service,
    repository: {
      roster: async () => ({ id: list.id, userId: owner, visibility }),
      abilityRemindersByUser: async () => [],
    },
    catalogueFor: async () => catalogue,
    rulesFor: async () => rules,
  } as never)
  return (sender: string, playerId?: string) =>
    submittedBattleCommand(sender, token, { kind: 'attach-saved-roster', rosterId: list.id, ...(playerId ? { playerId } : {}) })
}

it('lets the referee field a seated player’s public list for them', async () => {
  const field = await withList(ANNA, 'public')
  expect(await field(REFEREE, ANNA)).toMatchObject({ kind: 'attach-roster', playerId: ANNA, roster: { name: 'Army' } })
})

it.each(['unlisted', 'private'] as const)('keeps a player’s %s list closed to the referee', async (visibility) => {
  const field = await withList(ANNA, visibility)
  await expect(field(REFEREE, ANNA)).rejects.toMatchObject({ status: 403 })
})

it('keeps a player’s public list closed to the other player, who does not referee', async () => {
  const field = await withList(ANNA, 'public')
  await expect(field(BEN, ANNA)).rejects.toMatchObject({ status: 403 })
})

it('fields a list the referee sends without naming a player for the seat they act from, without their notes', async () => {
  const fielded = await (await withList(REFEREE, 'private'))(REFEREE)
  expect([JSON.stringify(fielded).includes('Owner note'), fielded.kind === 'attach-roster' && fielded.roster.name]).toEqual([false, 'Army'])
})

it('leaves the referee’s notes off a list they field for a player, as a player’s own list keeps theirs', async () => {
  // Each set-up stands in for the app, so each list is fielded before the next is set up.
  const forPlayer = await (await withList(REFEREE, 'private'))(REFEREE, BEN)
  const own = await (await withList(BEN, 'private'))(BEN, BEN)
  expect([JSON.stringify(forPlayer).includes('Owner note'), JSON.stringify(own).includes('Owner note')]).toEqual([false, true])
})
