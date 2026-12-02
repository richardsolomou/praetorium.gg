import { afterEach, expect, it, vi } from 'vitest'

const { sharedRoster } = vi.hoisted(() => ({ sharedRoster: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    catalogue: () => ({ index: { revision: 'test-snapshot' } }),
    catalogueFor: async () => ({ index: {} }),
    factionsFor: async () => ({ factions: [] }),
    service: { rosterService: { sharedRoster } },
  }),
}))

vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => ({ catalogue: { detachments: [] } }),
}))
vi.mock('./referenceService', () => ({ factionDatasheets: () => new Map(), referenceDetachment: () => undefined }))
vi.mock('./rosterGrades', () => ({
  calculateRosterGrades: async () => ({ categories: [], units: [] }),
}))
vi.mock('./rosterTools', () => ({
  rosterSummary: async () => ({
    problems: ['Unknown unit: player-entered text'],
    unchecked: [],
    units: [{ name: 'Scouts', entry: 1, enhancements: [], upgrades: [] }],
  }),
}))

import { generateRosterAssessment, rosterAssessmentStatus } from './rosterAssessment'

const source = { source: 'public', id: 'public-roster', updatedAt: 1 } as const
const roster = {
  name: 'My list',
  visibility: 'public',
  updatedAt: 1,
  catalogueId: 'army',
  detachmentIds: ['detachment'],
  disposition: null,
  limit: 2000,
  picks: [{ entryId: 'unit', models: 5 }],
}

afterEach(() => {
  sharedRoster.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('stops offering a review when a public roster becomes unlisted', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  sharedRoster.mockResolvedValueOnce(roster)
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review: null, current: false, quotaSpent: false })

  sharedRoster.mockResolvedValue({ ...roster, visibility: 'unlisted' })
  await expect(rosterAssessmentStatus(source)).resolves.toBeNull()
  await expect(generateRosterAssessment(source, new Request('https://praetorium.gg'))).rejects.toMatchObject({ status: 404 })
})

it('refuses to assess a newer save than the viewer has open', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  sharedRoster.mockResolvedValue({ ...roster, updatedAt: 2 })

  await expect(rosterAssessmentStatus(source)).rejects.toMatchObject({ status: 409 })
  await expect(generateRosterAssessment(source, new Request('https://praetorium.gg'))).rejects.toMatchObject({ status: 409 })
})

it('shares simultaneous requests and restores a previous result after undo', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const assess = vi.fn(async (_url: string, _request: RequestInit) =>
    Response.json({ choices: [{ message: { content: 'Scouts cover the home objective.' } }] }),
  )
  vi.stubGlobal('fetch', assess)
  const list = { ...roster, picks: [{ entryId: 'scouts', models: 5 }] }
  sharedRoster.mockResolvedValue(list)
  const request = new Request('https://praetorium.gg')

  const [result, simultaneous] = await Promise.all([generateRosterAssessment(source, request), generateRosterAssessment(source, request)])
  const { review } = result
  expect(review).toBe('Scouts cover the home objective.')
  expect(simultaneous).toEqual(result)

  sharedRoster.mockResolvedValue({ ...list, name: 'Renamed', picks: [{ ...list.picks[0], nickname: 'New nickname' }] })
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review, current: true, quotaSpent: false })
  await expect(generateRosterAssessment(source, request)).resolves.toEqual(result)

  sharedRoster.mockResolvedValue({ ...list, picks: [{ entryId: 'scouts', models: 10 }] })
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review: null, current: false, quotaSpent: false })

  sharedRoster.mockResolvedValue(list)
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review, current: true, quotaSpent: false })
  expect(assess).toHaveBeenCalledTimes(1)
  expect(assess.mock.calls[0]?.[1].body).not.toContain('player-entered text')
})
