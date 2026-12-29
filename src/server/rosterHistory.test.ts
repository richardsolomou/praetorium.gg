import { beforeEach, expect, it, vi } from 'vitest'
import { rosterRevisionContent } from '../core/rosterRevisions'

const mocks = vi.hoisted(() => ({ rosterRevisions: vi.fn(), roster: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({ service: { rosterService: { rosterRevisions: mocks.rosterRevisions } }, repository: { roster: mocks.roster } }),
}))
vi.mock('./savedPicks', () => ({ servedRoster: <T>(roster: T) => roster }))
// A list named "Retired" holds a choice the current data no longer offers, so pricing sets it aside.
vi.mock('./rosterPrices', () => ({
  cachedServedRosterPrice: async (list: { name: string }) => ({ points: 100, builtAsSaved: list.name !== 'Retired' }),
}))
vi.mock('./rosterDifferences', () => ({ namedDifferences: async () => ({ added: [], removed: [], changed: [] }) }))

import { rosterHistory } from './rosterHistory'

const row = {
  id: 'roster-1',
  userId: 'user-1',
  name: 'Army',
  automaticName: false,
  catalogueId: 'faction',
  detachmentId: '[]',
  disposition: null,
  limit: 2000,
  pointsBudget: null,
  picks: '[]',
  prep: null,
  tags: '[]',
  waivedRules: '[]',
  optionalRules: '[]',
  borrowedDetachmentId: null,
  printedDefaults: true,
  visibility: 'private',
  source: 'editable',
  locked: false,
  archived: false,
  createdAt: 1,
  updatedAt: 9,
}
const content = (name: string, picks = '[{"entryId":"squad"}]') => rosterRevisionContent({ ...row, name, picks })
const version = (position: number, name: string) => ({
  id: `roster-1:${position}`,
  position,
  kind: 'edit',
  name: null,
  sessionId: null,
  startedAt: position,
  endedAt: position,
  content: content(name),
})

beforeEach(() => mocks.roster.mockResolvedValue(row))

it('marks a version renamed, or edited where no difference shows, and leads with the list as it is now', async () => {
  // The list as it is now holds a note no version does yet, as a write that keeps no version can leave it.
  mocks.rosterRevisions.mockResolvedValue({
    current: content('Renamed', '[{"entryId":"squad","note":"Hold the line."}]'),
    updatedAt: 9,
    locked: false,
    revisions: [version(2, 'Renamed'), version(1, 'Army')],
    older: null,
  })
  const history = await rosterHistory('user-1', 'roster-1')
  expect(
    history?.versions.map(({ id, current, differences }) => ({ id, current, renamed: differences?.renamed, edited: differences?.edited })),
  ).toEqual([
    { id: null, current: true, renamed: false, edited: true },
    { id: 'roster-1:2', current: false, renamed: true, edited: true },
    { id: 'roster-1:1', current: false, renamed: undefined, edited: undefined },
  ])
})

it("reads a version's points as unavailable where the current data can't build it as saved", async () => {
  mocks.rosterRevisions.mockResolvedValue({
    current: content('Army'),
    updatedAt: 9,
    locked: false,
    revisions: [version(2, 'Army'), version(1, 'Retired')],
    older: null,
  })
  const history = await rosterHistory('user-1', 'roster-1')
  expect(history?.versions.map(({ id, points }) => ({ id, points }))).toEqual([
    { id: 'roster-1:2', points: 100 },
    { id: 'roster-1:1', points: null },
  ])
})

it('answers nothing for a list that is not the reader’s own', async () => {
  mocks.rosterRevisions.mockResolvedValue({ current: content('Army'), updatedAt: 9, locked: false, revisions: [], older: null })
  mocks.roster.mockResolvedValue({ ...row, userId: 'user-2' })
  expect(await rosterHistory('user-1', 'roster-1')).toBeNull()
})
