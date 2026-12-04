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

it('freezes every army of a battle started only to record its result', async () => {
  let prepared: { initialCommands: { kind: string; roster?: { frozenCombat?: unknown } }[] } | undefined
  const repository = {
    createSealedEventBattle: async (_input: unknown, prepare: (sealedEvent: unknown) => Promise<typeof prepared>) => {
      prepared = await prepare({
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
        entries: [entrant('player', 'army'), entrant('opponent', 'army')],
      })
      return { participantIds: [] }
    },
  } as unknown as RepositoryPort
  const frozenCombat = { table: [], units: { '0:0': '{}' } }
  const service = new SealedEventService(
    repository,
    () => 1,
    { notify: () => {} },
    async () => false,
    async (roster) => ({ ...roster, frozenCombat }),
  )
  // As a tournament or league result report starts it: quiet, and fielding the lists as they were sealed.
  await service.createSealedEventBattle('player', 'tournament', 'opponent', null, 'event', undefined, undefined, undefined, undefined, true)
  const armies = prepared!.initialCommands.filter((command) => command.kind === 'attach-roster')
  expect(armies.map((command) => command.roster?.frozenCombat)).toEqual([frozenCombat, frozenCombat])
})
