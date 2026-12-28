import { describe, expect, it, vi } from 'vitest'
import type { RepositoryPort } from '../productRepository'
import { RosterService } from './rosterService'
import { type FrozenPick, frozenPickKey } from '../../core/frozenPicks'
import { LOCKED_ROSTER_MESSAGE } from '../../core/rosterLock'

const row = {
  id: 'roster-1',
  userId: 'user-1',
  name: 'Army',
  automaticName: true,
  catalogueId: 'faction',
  detachmentId: '[]',
  disposition: null,
  limit: 2000,
  picks: '[]',
  prep: 'unused preparation data',
  tags: '[]',
  waivedRules: '[]',
  optionalRules: '[]',
  borrowedDetachmentId: null,
  visibility: 'private',
  source: 'editable',
  createdAt: 1,
  updatedAt: 2,
} as const

/** The service on a repository that answers only what `repository` does, its clock at `now`. */
const serviceWith = (repository: object, now = 0) => new RosterService(repository as unknown as RepositoryPort, () => now)

const edit = {
  id: 'roster-1',
  name: 'Army',
  catalogueId: 'faction',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  picks: [],
  prep: null,
  visibility: 'private',
  source: 'editable',
} as const

it('builds a library summary from compact data without reading full rosters', async () => {
  const rostersByUser = vi.fn()
  const { picks: _picks, prep: _prep, tags: _tags, userId: _userId, ...fields } = row
  const rosterSummariesByUser = vi.fn().mockResolvedValue([{ ...fields, locked: false, unitCount: 2 }])
  const service = serviceWith({ rostersByUser, rosterSummariesByUser })
  expect(await service.savedRosterSummaries('user-1')).toMatchObject([{ id: 'roster-1', unitCount: 2, name: 'Army', locked: false }])
  expect(rostersByUser).not.toHaveBeenCalled()
})

it('loads a bounded roster page without reading the full library', async () => {
  const rostersByUser = vi.fn()
  const rostersByIds = vi.fn().mockResolvedValue([row])
  const service = serviceWith({ rostersByUser, rostersByIds })
  expect(await service.savedRostersByIds('user-1', ['roster-1'])).toMatchObject([{ id: 'roster-1', prep: null }])
  expect(rostersByIds).toHaveBeenCalledWith('user-1', ['roster-1'])
  expect(rostersByUser).not.toHaveBeenCalled()
})

it('reports the persisted version when the database advances it beyond the clock', async () => {
  const saveRoster = vi.fn().mockResolvedValue({ outcome: 'updated', revision: 'revision-1' })
  const service = serviceWith({ saveRoster, roster: vi.fn().mockResolvedValue({ ...row, updatedAt: 1_235 }) }, 1_234)
  const { updatedAt } = await service.saveRoster('user-1', edit)

  expect(updatedAt).toBe(1_235)
})

describe('a record as last built that a save sends', () => {
  const pick = { entryId: 'captain-entry', choices: { 'wargear-choice': 'relic-blade' } }
  const frozen: FrozenPick = {
    key: frozenPickKey(pick),
    rulesVersion: 'mfm-1-7',
    capturedAt: 1,
    name: 'Captain',
    points: 80,
    models: 1,
    wargear: [{ name: 'Relic blade', count: 1 }],
    enhancements: [],
    upgrades: [],
    errors: [],
    combat: null,
  }
  const storing = (picks: unknown[]) => serviceWith({ roster: vi.fn().mockResolvedValue({ ...row, picks: JSON.stringify(picks) }) })

  it('is the one the roster stores for the pick, whatever the client sends or leaves out', async () => {
    const service = storing([{ ...pick, frozen }])
    const forged = { ...pick, frozen: { ...frozen, points: 5 } }
    expect(await service.withIssuedRecords('user-1', [forged, pick], { id: 'roster-1' })).toEqual([
      { ...pick, frozen },
      { ...pick, frozen },
    ])
  })

  it('is dropped where the roster stores none for that build', async () => {
    const edited = { ...pick, choices: { 'wargear-choice': 'power-fist' } }
    expect(await storing([{ ...pick, frozen }]).withIssuedRecords('user-1', [{ ...edited, frozen }], { id: 'roster-1' })).toEqual([edited])
  })

  it('is never read from a roster somebody else owns', async () => {
    expect(await storing([{ ...pick, frozen }]).withIssuedRecords('user-2', [{ ...pick, frozen }], { id: 'roster-1' })).toEqual([pick])
  })
})

describe('unit notes on a shared roster', () => {
  const picks = JSON.stringify([
    { entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' },
    { entryId: 'intercessors', nickname: 'Bravo', note: 'Push midfield.' },
  ])
  const prep = (shareNotes?: boolean) =>
    JSON.stringify({ stratagems: [], secondaries: [], ...(shareNotes === undefined ? {} : { shareNotes }) })
  const read = async (saved: { picks: string; prep: string | null; visibility: 'private' | 'unlisted' | 'public' }, readerId: string) => {
    const service = serviceWith({ roster: vi.fn().mockResolvedValue({ ...row, ...saved }) })
    return (await service.rosterAccess('roster-1', readerId))?.roster.picks
  }

  it.each([
    ['another reader of a public roster', { prep: prep(), visibility: 'public' }],
    ['another reader of an unlisted roster with no preparation saved', { prep: null, visibility: 'unlisted' }],
    ['another reader of a roster saved while its notes were shared', { prep: prep(true), visibility: 'unlisted' }],
  ] as const)('keeps notes from %s', async (_, saved) => {
    expect((await read({ picks, ...saved }, 'user-2'))?.map((pick) => pick.note)).toEqual([undefined, undefined])
  })

  it('shows the owner their notes on a private roster', async () => {
    expect((await read({ picks, prep: prep(), visibility: 'private' }, 'user-1'))?.map((pick) => pick.note)).toEqual([
      'Hold home.',
      'Push midfield.',
    ])
  })

  it('shows another reader of a public roster the nicknames', async () => {
    expect((await read({ picks, prep: prep(), visibility: 'public' }, 'user-2'))?.map((pick) => pick.nickname)).toEqual(['Alpha', 'Bravo'])
  })
})
it('explains that a locked roster refused a save', async () => {
  const service = serviceWith({ roster: vi.fn(), saveRoster: vi.fn().mockResolvedValue({ outcome: 'locked', revision: null }) })
  const refusal = await service.saveRoster('user-1', edit).catch((error: unknown) => error)
  expect(refusal instanceof Response && { status: refusal.status, message: await refusal.text() }).toEqual({
    status: 409,
    message: LOCKED_ROSTER_MESSAGE,
  })
})

describe.each([
  { change: 'lock', write: 'setRosterLocked', written: { locked: true } },
  { change: 'archive', write: 'setRosterArchived', written: { archived: true } },
] as const)('a change to a roster’s $change', ({ write, written }) => {
  it('reports the version it wrote', async () => {
    const stored = vi.fn().mockResolvedValue(true)
    const service = serviceWith({ [write]: stored, roster: vi.fn().mockResolvedValue({ ...row, ...written, updatedAt: 9 }) }, 8)
    expect(await service[write]('user-1', 'roster-1', true)).toEqual({ updatedAt: 9 })
    expect(stored).toHaveBeenCalledWith('roster-1', 'user-1', true, 8)
  })

  it('is refused on a roster somebody else owns', async () => {
    const service = serviceWith({ roster: vi.fn(), [write]: vi.fn().mockResolvedValue(false) })
    const refusal = await service[write]('user-2', 'roster-1', true).catch((error: unknown) => error)
    expect(refusal instanceof Response && refusal.status).toBe(403)
  })
})

it("never tells a borrower the owner's answer to sharing a lent list", async () => {
  const lent = { ...row, sharingDeclined: true, locked: false, archived: false, ownerId: 'user-1', lentAt: 3 }
  const service = serviceWith({
    rostersLentTo: vi.fn().mockResolvedValue([lent]),
    namesByIds: vi.fn().mockResolvedValue(new Map([['user-1', { id: 'user-1', name: 'Owner' }]])),
  })
  expect((await service.rostersLentTo('user-2')).map(({ summary }) => summary)).toMatchObject([{ id: 'roster-1', sharingDeclined: false }])
})

describe('public roster discovery', () => {
  const picks = JSON.stringify([{ entryId: 'intercessors', nickname: 'Alpha', note: 'Hold home.' }])
  const prep = JSON.stringify({
    stratagems: [],
    secondaries: [],
    shareNotes: true,
    reminders: [
      {
        key: 'r',
        ability: 'Oath',
        description: 'Pick a target.',
        timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
      },
    ],
  })
  const listed = { ...row, visibility: 'public' as const, picks, prep }
  const discover = async (
    rows: (typeof listed)[],
    names = new Map([['user-1', { id: 'user-1', name: 'Owner', image: 'https://example.com/owner.png' }]]),
  ) => {
    const discoverRosters = vi.fn().mockResolvedValue({ rows, nextCursor: { at: 2, id: 'roster-1' } })
    const profilesByIds = vi.fn().mockResolvedValue(names)
    const service = serviceWith({ discoverRosters, profilesByIds })
    return service.discoverRosters({
      audience: 'public',
      viewerId: null,
      sort: 'updated-desc',
      catalogueIds: null,
      detachmentIds: null,
      before: null,
      limit: 24,
    })
  }

  it('shows the owner of a discovered roster by name and profile picture', async () => {
    expect((await discover([listed])).rosters.map((entry) => entry.owner)).toMatchObject([
      { name: 'Owner', image: 'https://example.com/owner.png' },
    ])
  })

  it('leaves out a roster whose owner has no account, and keeps the next page cursor', async () => {
    expect(await discover([listed], new Map())).toMatchObject({ rosters: [], nextCursor: { at: 2, id: 'roster-1' } })
  })

  it('keeps unit notes and reminders out of a discovered roster summary', async () => {
    const [entry] = (await discover([listed])).rosters
    expect(JSON.stringify(entry!.summary)).not.toMatch(/Hold home|Pick a target/)
  })
})
