import { afterEach, expect, it, vi } from 'vitest'
import { assessmentRequest } from '../contracts/rosterAssessment'

const { sharedRoster, simulateRosterMatchup } = vi.hoisted(() => ({ sharedRoster: vi.fn(), simulateRosterMatchup: vi.fn() }))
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
vi.mock('./combatTools', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./combatTools')>()),
  simulateRosterMatchup,
}))
vi.mock('./rosterTools', () => ({
  rosterSummary: async () => ({
    faction: 'Army',
    detachments: [],
    problems: ['Unknown unit: player-entered text'],
    unchecked: [],
    units: [{ name: 'Scouts', entry: 1, models: 5, wargear: [], enhancements: [], upgrades: [] }],
  }),
}))

import { generateRosterAssessment, rosterAssessmentStatus } from './rosterAssessment'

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

const source = await assessmentRequest({ source: 'public', id: 'public-roster', roster })

afterEach(() => {
  sharedRoster.mockReset()
  simulateRosterMatchup.mockReset()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('stops offering a review when a public roster becomes unlisted', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  sharedRoster.mockResolvedValueOnce(roster)
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review: null, current: false, waitingForSave: false, quotaSpent: false })

  sharedRoster.mockResolvedValue({ ...roster, visibility: 'unlisted' })
  await expect(rosterAssessmentStatus(source)).resolves.toBeNull()
  await expect(generateRosterAssessment(source, new Request('https://praetorium.gg'))).rejects.toMatchObject({ status: 404 })
})

it('accepts a synced import with the same contents and a different saved timestamp', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  sharedRoster.mockResolvedValue({ ...roster, updatedAt: 2 })

  await expect(rosterAssessmentStatus(source)).resolves.toEqual({
    review: null,
    current: false,
    waitingForSave: false,
    quotaSpent: false,
  })
})

it('waits for the displayed roster contents before allowing an assessment', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  sharedRoster.mockResolvedValue({ ...roster, picks: [{ entryId: 'other-unit' }] })

  await expect(rosterAssessmentStatus(source)).resolves.toMatchObject({ review: null, waitingForSave: true })
  await expect(generateRosterAssessment(source, new Request('https://praetorium.gg'))).rejects.toMatchObject({ status: 409 })
})

it('uses a model-selected simulation, shares simultaneous requests and restores cached results after undo', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const category = {
    score: 85,
    insight: 'Scouts cover the home objective.',
    evidence: 'mcp1',
    measures: [{ label: 'Home coverage', score: 85, detail: 'Keep Scouts available for the home objective.', evidence: 'roster' }],
  }
  const expected = {
    overall: 75,
    plan: 'Hold home with Scouts.',
    categories: {
      control: category,
      mobility: category,
      damage: { ...category, insight: 'Scouts average two wounds against a Rhino in cover at 18 inches.', evidence: 'mcp2' },
      durability: category,
      resilience: {
        ...category,
        score: 45,
        insight: 'If the Scouts are lost, this roster has no other unit to cover their job.',
        measures: [{ label: 'Backup home unit', score: 45, detail: 'No replacement for the Scouts is listed.', evidence: 'roster' }],
      },
    },
  }
  const scenario = {
    entry: 1,
    role: 'attacker',
    opponentFaction: 'Space Marines',
    opponentUnit: 'Rhino',
    phase: 'shooting',
    cover: true,
    distance: 18,
  }
  simulateRosterMatchup.mockResolvedValue({
    content: [],
    structuredContent: { status: 'estimated', expectedWoundsLost: 2, conditions: { cover: true, distance: 18 } },
  })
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
                {
                  id: 'matchup-call',
                  type: 'function',
                  function: { name: 'simulate_roster_matchup', arguments: JSON.stringify(scenario) },
                },
              ],
            },
          },
        ],
      })
    return Response.json({ choices: [{ message: { content: JSON.stringify(expected) } }] })
  })
  vi.stubGlobal('fetch', assess)
  const list = { ...roster, picks: [{ entryId: 'scouts', models: 5, choices: { weapon: 'shotgun' } }] }
  sharedRoster.mockResolvedValue(list)
  const request = new Request('https://praetorium.gg')
  const listSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: list })

  const [result, simultaneous] = await Promise.all([
    generateRosterAssessment(listSource, request),
    generateRosterAssessment(listSource, request),
  ])
  const { review } = result
  expect(review).toEqual(expected)
  expect(simultaneous).toEqual(result)

  sharedRoster.mockResolvedValue({ ...list, name: 'Renamed', picks: [{ ...list.picks[0], nickname: 'New nickname' }] })
  await expect(rosterAssessmentStatus(listSource)).resolves.toEqual({ review, current: true, waitingForSave: false, quotaSpent: false })
  await expect(generateRosterAssessment(listSource, request)).resolves.toEqual(result)

  sharedRoster.mockResolvedValue({ ...list, picks: [{ entryId: 'scouts', models: 10 }] })
  await expect(rosterAssessmentStatus(listSource)).resolves.toEqual({
    review: null,
    current: false,
    waitingForSave: true,
    quotaSpent: false,
  })

  sharedRoster.mockResolvedValue(list)
  await expect(rosterAssessmentStatus(listSource)).resolves.toEqual({ review, current: true, waitingForSave: false, quotaSpent: false })
  expect(assess).toHaveBeenCalledTimes(2)
  expect(assess.mock.calls[0]?.[1].body).not.toContain('player-entered text')
  expect(assess.mock.calls[1]?.[1].body).toContain('expectedWoundsLost')
  expect(simulateRosterMatchup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ units: list.picks }), scenario)
})
