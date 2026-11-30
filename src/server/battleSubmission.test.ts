import { expect, it, vi } from 'vitest'
import { sealedEventRosterFixture } from './sealedEventRoster.fixtures'
import { app } from './app'
import { submittedBattleCommand } from './battleSubmission'

vi.mock('./app', () => ({ app: vi.fn() }))

/** A referee fielding a list the seated player saved with `visibility`, which the referee neither owns nor borrowed. */
function fieldingPlayersList(visibility: 'public' | 'unlisted' | 'private') {
  const { saved, catalogue, rules } = sealedEventRosterFixture('released')
  vi.mocked(app).mockReturnValue({
    repository: {
      roster: async () => ({ id: saved.id, userId: 'player', visibility }),
      abilityRemindersByUser: async () => [],
    },
    service: {
      refereesPlayer: async (_token: string, userId: string, playerId: string) => userId === 'referee' && playerId === 'player',
      rosterService: {
        usableRoster: async (userId: string) => (userId === 'player' ? { roster: { ...saved, visibility }, lentBy: null } : null),
      },
    },
    catalogueFor: async () => catalogue,
    rulesFor: async () => rules,
  } as never)
  return submittedBattleCommand('referee', 'battle', { kind: 'attach-saved-roster', rosterId: saved.id, playerId: 'player' })
}

it('lets the referee field a seated player’s public list for them', async () => {
  expect(await fieldingPlayersList('public')).toMatchObject({ kind: 'attach-roster', playerId: 'player', roster: { name: 'Army' } })
})

it.each(['unlisted', 'private'] as const)('keeps a player’s %s list closed to the referee', async (visibility) => {
  await expect(fieldingPlayersList(visibility)).rejects.toMatchObject({ status: 403 })
})
