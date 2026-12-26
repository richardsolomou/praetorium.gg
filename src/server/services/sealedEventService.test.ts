import { expect, it } from 'vitest'
import type { PlannedStart } from '../../core/startingPlan'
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

const squad = { name: 'Squad', points: 100, models: 5 }
/** Sealed by a release that embarked its units by itself. */
const older = JSON.stringify({
  name: 'Army',
  text: '',
  built: {
    catalogueId: 'army',
    revision: 'r',
    limit: 2_000,
    detachment: null,
    disposition: 'take',
    picks: [{ entryId: 'squad', embarkedIn: 1 }, { entryId: 'ride' }],
    units: [
      { ...squad, key: 'squad', startsEmbarkedIn: 'ride' },
      { ...squad, key: 'ride' },
    ],
  },
})

/** The plan each reader is told of one doubles entrant's list, or null where they may not read it. */
async function plansRead(revealedAt: number | null, startingPlan: string | null) {
  const teams: Record<string, string> = { owner: 'pair', ally: 'pair', opponent: 'others' }
  const repository = {
    sealedEventRoster: async (_token: string, userId: string, _event: unknown, readerId?: string | null) => ({
      snapshot: older,
      submittedAt: 1,
      format: '2v2',
      revealedAt,
      sealed: { userId, status: 'accepted', teamId: 'pair' },
      reader: readerId && teams[readerId] ? { userId: readerId, status: 'accepted', teamId: teams[readerId] } : null,
      startingPlan,
      planning: revealedAt !== null && readerId === userId ? 'open' : null,
    }),
    sealedRosters: async () => ({ revealedAt, rosters: [{ userId: 'owner', snapshot: older, submittedAt: 1 }] }),
  } as unknown as RepositoryPort
  const service = new SealedEventService(repository, () => 1, { notify: () => {} })
  const read = async (readerId: string | null): Promise<Record<string, PlannedStart> | 'hidden' | null> => {
    const roster = await service.sealedEventRoster('game', 'owner', 'event', readerId)
    if (!roster) return null
    if (!/plannedStart|startsEmbarkedIn|embarkedIn|planning/.test(JSON.stringify(roster))) return 'hidden'
    return Object.fromEntries(roster.built!.units.flatMap(({ key, plannedStart }) => (plannedStart ? [[key, plannedStart]] : [])))
  }
  const [owner, ally, opponent, stranger] = await Promise.all(['owner', 'ally', 'opponent', null].map(read))
  const bundle = JSON.stringify(await service.revealedSealedEventRosters('game', 'event', 'owner'))
  return { owner, ally, opponent, stranger, bundled: /plannedStart|startsEmbarkedIn|embarkedIn/.test(bundle) }
}

it('tells where a sealed list starts its units to its player and their ally alone, before and after the reveal', async () => {
  const embarked = { squad: { formation: 'embarked', transportKey: 'ride' } }
  expect(await plansRead(null, null)).toEqual({ owner: embarked, ally: embarked, opponent: null, stranger: null, bundled: false })
  const revealed = { opponent: 'hidden', stranger: 'hidden', bundled: false }
  expect(await plansRead(1, null)).toEqual({ owner: embarked, ally: embarked, ...revealed })
  // Changed since the reveal, which the frozen list itself never shows.
  const changed = { ride: { formation: 'strategic-reserves' } }
  expect(await plansRead(1, JSON.stringify(changed))).toEqual({ owner: changed, ally: changed, ...revealed })
})

it('reports a changed plan as saved only once it is, and otherwise says why', async () => {
  const answers = ['saved', 'unknown-unit', 'closed', 'missing', 'forbidden']
  const setSealedStartingPlan = async () => answers.shift()
  const service = new SealedEventService({ setSealedStartingPlan } as unknown as RepositoryPort, () => 1, { notify: () => {} })
  const save = () =>
    service.setStartingPlan('game', 'owner', {}, 'event').then(
      () => 'saved',
      (refused: Response) => refused.status,
    )
  expect([await save(), await save(), await save(), await save(), await save()]).toEqual(['saved', 400, 409, 409, 409])
})
