import { beforeEach, expect, it, vi } from 'vitest'
import { useRosterActions } from './rosterLibrary'
import type { RosterSetup } from './RosterSetupDialog'
import type { RosterPick } from '../../../core/roster'
import { saveRosterSchema } from '../../../contracts/schemas'
import { reviewRosterSetup } from './rosterSetupReview'
import { decodeRosterExchange } from '../../../core/rosterExchange'

const reads = vi.hoisted(() => ({ sharedRoster: vi.fn(), priceRoster: vi.fn(), exportRoster: vi.fn(), savedRosterPage: vi.fn() }))
vi.mock('../../functions', () => ({
  ...reads,
  copyRoster: vi.fn(),
  deleteRoster: vi.fn(),
  setRosterVisibility: vi.fn(),
}))
vi.mock('@tanstack/react-query', () => ({ useMutation: (options: unknown) => options, useQueryClient: () => ({}) }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))
vi.mock('react', () => ({ useState: () => [null, vi.fn()] }))
vi.mock('../../queries', () => ({ invalidateSavedRosters: vi.fn(), savedRosterSummariesQuery: vi.fn() }))
vi.mock('../../nativeBridge', () => ({ shareLink: vi.fn() }))
vi.mock('../../offline/localRuntime', () => ({ localOwner: () => ({ id: 'alice' }), localEngine: () => ({}) }))

beforeEach(() => {
  vi.resetAllMocks()
  reads.priceRoster.mockImplementation(async ({ data }: { data: { units: RosterPick[] } }) => ({
    revision: 'rules-a',
    points: 1000,
    units: data.units.map((_pick, key) => ({ key, choices: [] })),
  }))
})

const source = saveRosterSchema.parse({
  id: 'saved',
  name: 'My roster',
  catalogueId: 'custodes',
  detachmentIds: ['first'],
  disposition: 'priority-assets',
  limit: 2000,
  pointsBudget: null,
  picks: [],
  prep: null,
  waivedRules: [],
  optionalRules: [],
})

const setup: RosterSetup = {
  name: source.name,
  catalogueId: source.catalogueId,
  detachmentIds: source.detachmentIds,
  disposition: source.disposition,
  limit: source.limit,
  pointsBudget: null,
  visibility: source.visibility,
  waivedRules: source.waivedRules ?? [],
  optionalRules: source.optionalRules ?? [],
  borrowedDetachmentId: source.borrowedDetachmentId,
}

async function reviewedPicks(catalogueId: string, picks: RosterPick[], nextCatalogueId: string) {
  return (await reviewRosterSetup({ ...source, catalogueId, picks }, { ...setup, catalogueId: nextCatalogueId })).candidate.picks
}

it.each([0, 1, 3])('retains %i units and their choices when setup switches rules version', async (count) => {
  const picks = Array.from({ length: count }, (_, index) => ({ entryId: `guard-${index}`, choices: { weapon: 'spear' } }))
  expect(await reviewedPicks('custodes', picks, 'preview~custodes')).toEqual(picks)
})

it('keeps unit nicknames and notes when setup switches rules version', async () => {
  const picks = [
    { entryId: 'guard', nickname: 'Shield of Dawn', note: 'Screen the left objective.' },
    { entryId: 'guard', nickname: 'Shield of Dusk' },
  ]
  expect(await reviewedPicks('custodes', picks, 'preview~custodes')).toEqual(picks)
})

it('remaps allied catalogue identities without losing attachments or equipment', async () => {
  expect(
    await reviewedPicks('preview~custodes', [{ entryId: 'ally', catalogueId: 'preview~agents', attachedTo: 0, models: 5 }], 'custodes'),
  ).toEqual([{ entryId: 'ally', catalogueId: 'agents', attachedTo: 0, models: 5 }])
})

it('removes units when setup chooses another faction', async () => {
  expect(await reviewedPicks('custodes', [{ entryId: 'guard' }], 'marines')).toEqual([])
})

it('exports a library roster with its agreed points limit', async () => {
  reads.sharedRoster.mockResolvedValue({ ...source, pointsBudget: 1750 })
  const take = useRosterActions('https://praetorium.gg').take as unknown as {
    mutationFn: (input: { roster: { id: string }; title: string }) => Promise<unknown>
  }
  await take.mutationFn({ roster: { id: 'saved' }, title: 'Untitled' })
  expect(reads.exportRoster.mock.calls[0]![0].data.pointsBudget).toBe(1750)
})

it('exports where units start from the library only when the roster shows it', async () => {
  reads.savedRosterPage.mockResolvedValue([{ points: 100 }])
  const actions = useRosterActions('https://praetorium.gg') as unknown as Record<
    'take' | 'exchange',
    { mutationFn: (input: { roster: { id: string }; title: string }) => Promise<{ code: string }> }
  >
  const picks: RosterPick[] = [{ entryId: 'guard', embarkedIn: 1 }, { entryId: 'ride' }]
  const exported = async (startingPlanShown: boolean) => {
    reads.sharedRoster.mockResolvedValue({ ...source, picks, startingPlanShown })
    await actions.take.mutationFn({ roster: { id: 'saved' }, title: 'Untitled' })
    const { code } = await actions.exchange.mutationFn({ roster: { id: 'saved' }, title: 'Untitled' })
    const text = reads.exportRoster.mock.lastCall![0].data.startingPlanShown
    return { text, code: (await decodeRosterExchange(code)).picks[0]!.embarkedIn }
  }
  expect(await exported(false)).toEqual({ text: false, code: undefined })
  expect(await exported(true)).toEqual({ text: true, code: 1 })
})
