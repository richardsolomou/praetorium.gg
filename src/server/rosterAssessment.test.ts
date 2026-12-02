import { afterEach, expect, it, vi } from 'vitest'

const { sharedRoster } = vi.hoisted(() => ({ sharedRoster: vi.fn() }))
vi.mock('./app', () => ({
  app: () => ({
    catalogue: () => ({ index: { revision: 'test-snapshot' } }),
    catalogueFor: async () => ({ index: {} }),
    canonicalCatalogueFor: async () => null,
    rulesFor: async () => null,
    factionsFor: async () => ({ factions: [] }),
    service: { rosterService: { sharedRoster } },
  }),
}))

vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => ({ catalogue: { detachments: [] } }),
  referenceRecordFor: async () => ({ record: { data: { ruleSummary: 'A Scout squad can make a Scouts move.' } } }),
  referenceDocumentFor: vi.fn(),
  referenceMissionMatchupFor: vi.fn(),
  referenceUnitsFor: vi.fn(),
}))
vi.mock('./referenceService', () => ({
  factionDatasheets: () => new Map(),
  referenceDetachment: () => undefined,
  referenceFactions: vi.fn(),
  referenceIndex: vi.fn(),
}))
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
  const category = { score: 85, insight: 'Scouts cover the home objective.', evidence: ['mcp1'] }
  const expected = {
    overall: 75,
    plan: 'Hold home with Scouts.',
    categories: { control: category, mobility: category, damage: category, durability: category },
  }
  const assess = vi.fn(async (_url: string, requestInit: RequestInit) => {
    const { body } = requestInit
    if (typeof body !== 'string') throw new Error('Expected a JSON request body')
    if (!body.includes('A Scout squad can make a Scouts move.'))
      return Response.json({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'tool-call',
                  type: 'function',
                  function: { name: 'get_reference_record', arguments: JSON.stringify({ id: 'datasheet:scouts' }) },
                },
              ],
            },
          },
        ],
      })
    return Response.json({ choices: [{ message: { content: JSON.stringify(expected) } }] })
  })
  vi.stubGlobal('fetch', assess)
  const list = { ...roster, picks: [{ entryId: 'scouts', models: 5 }] }
  sharedRoster.mockResolvedValue(list)
  const request = new Request('https://praetorium.gg')

  const [result, simultaneous] = await Promise.all([generateRosterAssessment(source, request), generateRosterAssessment(source, request)])
  const { review } = result
  expect(review).toEqual(expected)
  expect(simultaneous).toEqual(result)

  sharedRoster.mockResolvedValue({ ...list, name: 'Renamed', picks: [{ ...list.picks[0], nickname: 'New nickname' }] })
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review, current: true, quotaSpent: false })
  await expect(generateRosterAssessment(source, request)).resolves.toEqual(result)

  sharedRoster.mockResolvedValue({ ...list, picks: [{ entryId: 'scouts', models: 10 }] })
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review: null, current: false, quotaSpent: false })

  sharedRoster.mockResolvedValue(list)
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review, current: true, quotaSpent: false })
  expect(assess).toHaveBeenCalledTimes(2)
  expect(assess.mock.calls[0]?.[1].body).not.toContain('player-entered text')
})
