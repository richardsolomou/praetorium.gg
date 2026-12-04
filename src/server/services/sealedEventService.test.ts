import { expect, it } from 'vitest'
import type { RepositoryPort } from '../productRepository'
import { SealedEventService } from './sealedEventService'

const entrant = (userId: string, catalogueId: string) => ({
  userId,
  requiredLimit: 2_000,
  snapshot: JSON.stringify({
    name: 'Army',
    text: '',
    built: { catalogueId, revision: 'r', limit: 2_000, detachment: null, disposition: 'take', dispositions: ['take'], units: [] },
  }),
  teamId: null,
  teamDisposition: null,
  teamWarlord: null,
})

it('refuses to start a battle for a sealed list on a rules version the snapshot no longer holds', async () => {
  const repository = {
    createSealedEventBattle: async (_input: unknown, prepare: (sealedEvent: unknown) => unknown) =>
      prepare({
        token: 'tournament',
        eventToken: 'event',
        format: '1v1',
        rosterLimit: 2_000,
        soloPoints: null,
        allyPoints: null,
        sharedPoints: false,
        rounds: null,
        paired: false,
        revealedAt: 1,
        entries: [entrant('player', 'army'), entrant('opponent', 'legacy-rosters~army')],
      }),
  } as unknown as RepositoryPort
  const service = new SealedEventService(
    repository,
    () => 1,
    { notify: () => {} },
    async (id) => id === 'legacy-rosters~army',
  )
  await expect(service.createSealedEventBattle('player', 'tournament', 'opponent', null, 'event')).rejects.toMatchObject({ status: 409 })
})
