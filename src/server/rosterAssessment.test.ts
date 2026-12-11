import { afterEach, expect, it, vi } from 'vitest'
import { ROSTER_TOO_LARGE, assessmentRequest } from '../contracts/rosterAssessment'
import type { RuleSummaries } from '../contracts/rules'
import { bookOf, fixtureToken } from './catalogue.fixtures'
import type { Catalogue } from '../core/catalogue'
import type { RosterGrades } from '../core/rosterGrades'
import { textTokensIn } from '../core/sourceText'
import { ruleSummaryFinder } from './referenceSummaries'
import type { VsDataSummaries } from './vsDataSummaries'

const { sharedRoster, simulateRosterMatchup, calculateRosterGrades, army, ruleDetail } = vi.hoisted(() => ({
  sharedRoster: vi.fn(),
  simulateRosterMatchup: vi.fn(),
  calculateRosterGrades: vi.fn(),
  army: { rule: 'Army tactic' },
  // More summary text for the rule a published token prints, to give it a long summary.
  ruleDetail: new Map<string, string>(),
}))
vi.mock('./app', () => ({
  app: () => ({
    catalogue: () => ({ index: { revision: 'test-snapshot' } }),
    catalogueFor: async () => catalogue,
    canonicalCatalogueFor: async () => null,
    rulesFor: async () => null,
    vsDataSummaries: async () => null,
    textLocations: async () => ({ files: {}, holds: () => false, recordsHolding: () => [], scanFilesNamedIn: async () => {} }),
    factionsFor: async () => ({ factions: [] }),
    factionFor: async () => ({
      displayName: 'Army',
      armyRules: [{ name: army.rule, description: printed.armyTactic }],
    }),
    service: { rosterService: { sharedRoster } },
  }),
}))

vi.mock('./referenceApi', () => ({
  activeReferenceCorpus: async () => ({ catalogue: { detachments: [] }, summaries: ruleSummaryFinder(summaryStore) }),
  referenceRecordFor: async () => ({ record: { data: { ruleSummary: 'A Scout squad can make a Scouts move.' } } }),
  referenceDocumentFor: vi.fn(),
  referenceMissionMatchupFor: vi.fn(),
  referenceUnitsFor: vi.fn(),
}))
vi.mock('./referenceService', () => ({
  referenceDetachment: () => undefined,
  referenceFactions: vi.fn(),
  referenceIndex: vi.fn(),
}))
vi.mock('./servedVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./servedVsData')>()),
  servedVsDataUnits: async () => null,
}))
vi.mock('./combatTools', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./combatTools')>()),
  simulateRosterMatchup,
}))
vi.mock('./rosterGrades', () => ({ calculateRosterGrades }))
vi.mock('./rosterTools', () => ({
  rosterSummary: async ({ picks }: { picks: { entryId: string; models?: number }[] }) => ({
    faction: 'Army',
    detachments: [],
    problems: ['Unknown unit: player-entered text'],
    unchecked: [],
    // One unit per pick, as the export names it, so a long list's evidence carries every entry it submits.
    units: picks.map(({ entryId, models = 1 }, index) => {
      const entry = book.selectionEntries.find(({ id }) => id === entryId)
      const weapons = entry?.profiles.filter(({ typeName }) => typeName === 'Ranged Weapons') ?? []
      return {
        name: entry?.name ?? entryId,
        entry: index + 1,
        models,
        wargear: weapons.map(({ name }) => ({ name, count: models })),
        enhancements: [],
        upgrades: [],
      }
    }),
  }),
}))

import { generateRosterAssessment, rosterAssessmentStatus } from './rosterAssessment'

// Rules texts as a snapshot publishes them: tokens naming no upstream words, each printing one rule of `summaryStore`.
const printed = {
  armyTactic: fixtureToken('army tactic'),
  mountedTactic: fixtureToken('mounted army tactic'),
  testShield: fixtureToken('test shield'),
  squadDrill: fixtureToken('squad drill'),
}
// The VS Data record and summary of the rule each token prints, read when asked for, so a test can rename the army rule.
const summaryRecords = () => [
  { token: printed.armyTactic, id: 'ability:army.army-tactic', summary: `Summary of ${army.rule}.` },
  {
    token: printed.mountedTactic,
    id: 'ability:army.mounted-army-tactic',
    summary: 'Summary of Army tactic. Only while this unit is mounted.',
  },
  { token: printed.testShield, id: 'ability:army.test-shield', summary: 'Summary of Test shield.' },
  { token: printed.squadDrill, id: 'ability:army.squad-drill', summary: 'Summary of Squad drill.' },
]
// The summaries `ruleSummaryFinder` reads, as one pinned release serves them: every printed token's record in its file.
// With no holder, the finder keeps nothing, so each assessment reads the records as they are then.
const summaryStore = {
  holderOf: () => null,
  editionOfFile: () => null,
  unitsIn: () => ({ units: {}, abilities: {}, aliases: {} }),
  recordsIn: () => null,
  abilities: () => ({}),
  coreRules: () => ({}),
  summariesIn: (file: string): RuleSummaries => {
    const held = summaryRecords().map((record) => ({ ...record, at: textTokensIn(record.token)[0]! }))
    const inFile = held.filter(({ at }) => at.file === file)
    return {
      records: Object.fromEntries(
        inFile.map(({ id, token, summary }) => [
          id,
          { blocks: [{ paragraph: [{ text: `${summary}${ruleDetail.get(token) ?? ''}` }] }], questions: [] },
        ]),
      ),
      texts: Object.fromEntries(inFile.map(({ id, at }) => [at.hash, [id]])),
      entries: {},
    }
  },
} as Partial<VsDataSummaries> as VsDataSummaries

const profile = (id: string, name: string, typeName: string, values: Record<string, string>) => ({
  id,
  name,
  typeName,
  characteristics: Object.entries(values).map(([label, $text]) => ({ name: label, $text })),
})
const book = {
  id: 'army',
  selectionEntries: [
    {
      id: 'scouts',
      name: 'Scouts',
      type: 'model',
      profiles: [
        profile('scout-stats', 'Scouts', 'Unit', { M: '6"', T: '4', Sv: '4+', W: '2', OC: '1' }),
        profile('scout-rifle', 'Scout rifle', 'Ranged Weapons', { Range: '24"', A: '1', BS: '3+', S: '4', AP: '0', D: '1' }),
        profile('scout-shield', 'Test shield', 'Abilities', { Description: printed.testShield }),
        // Raw wording with no published token: it has no summary, and its words must never reach the model.
        profile('scout-lore', 'Scout lore', 'Abilities', { Description: 'Unpublished raw rule wording.' }),
      ],
    },
    // Datasheets that list the army rule as their own ability, as a faction's datasheets do.
    ...Array.from({ length: 13 }, (_, index) => ({
      id: `squad-${index}`,
      name: `Squad ${index}`,
      type: 'model' as const,
      profiles: [
        profile(`squad-${index}-stats`, `Squad ${index}`, 'Unit', { M: '6"', T: '4', Sv: '3+', W: '2', OC: '2' }),
        profile(`squad-${index}-rifle`, 'Squad rifle', 'Ranged Weapons', { Range: '24"', A: '2', BS: '3+', S: '4', AP: '-1', D: '1' }),
        profile(`squad-${index}-army`, 'Army tactic', 'Abilities', { Description: printed.armyTactic }),
        profile(`squad-${index}-drill`, 'Squad drill', 'Abilities', { Description: printed.squadDrill }),
      ],
    })),
    {
      id: 'outriders',
      name: 'Outriders',
      type: 'model' as const,
      profiles: [
        profile('outrider-stats', 'Outriders', 'Unit', { M: '12"', T: '5', Sv: '3+', W: '4', OC: '2' }),
        profile('outrider-army', 'Army tactic', 'Abilities', { Description: printed.mountedTactic }),
      ],
    },
  ],
} satisfies Partial<Catalogue>
const catalogue = bookOf(book)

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
  calculateRosterGrades.mockReset()
  ruleDetail.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('distinguishes a server with the pilot switched off from a roster that is not shared', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', '')
  vi.stubEnv('ROSTER_AI_TOKEN', '')
  await expect(rosterAssessmentStatus(source)).resolves.toMatchObject({ disabled: true, review: null })
})

it('offers a review for an unlisted roster and stops when it becomes private', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  sharedRoster.mockResolvedValueOnce({ ...roster, visibility: 'unlisted' })
  await expect(rosterAssessmentStatus(source)).resolves.toEqual({ review: null, current: false, waitingForSave: false, quotaSpent: false })

  sharedRoster.mockResolvedValue({ ...roster, visibility: 'private' })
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

it('blocks a third new assessment from one address while returning its cached review', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const category = {
    score: 70,
    insight: 'Scouts can screen a lane.',
    evidence: 'roster',
    label: 'Screening',
    detail: 'Keep a unit in reserve.',
  }
  const modeled = {
    overall: 70,
    plan: 'Screen with Scouts.',
    improvement: 'Leave room for the Scouts to reposition.',
    categories: { control: category, mobility: category, damage: category, durability: category, resilience: category },
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(modeled) } }] })),
  )
  const request = new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': '192.0.2.25' } })
  const timestamp = Date.UTC(2026, 11, 2, 1)
  const now = vi.spyOn(Date, 'now').mockReturnValue(timestamp)
  try {
    const first = { ...roster, pointsBudget: 1910, picks: [{ entryId: 'scouts', models: 1 }] }
    const firstSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: first })
    sharedRoster.mockResolvedValue(first)
    const initial = await generateRosterAssessment(firstSource, request)
    expect(initial).toMatchObject({ current: true, quotaSpent: false })

    const second = { ...first, pointsBudget: 1920 }
    const secondSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: second })
    sharedRoster.mockResolvedValue(second)
    await expect(generateRosterAssessment(secondSource, request)).resolves.toMatchObject({ current: true, quotaSpent: true })

    // Let the per-minute request window expire within the same UTC day.
    now.mockReturnValue(timestamp + 61_000)
    const third = { ...first, pointsBudget: 1930 }
    const thirdSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: third })
    sharedRoster.mockResolvedValue(third)
    await expect(rosterAssessmentStatus(thirdSource, request)).resolves.toMatchObject({ current: false, quotaSpent: true })
    await expect(generateRosterAssessment(thirdSource, request)).rejects.toMatchObject({ status: 429 })

    sharedRoster.mockResolvedValue(first)
    await expect(generateRosterAssessment(firstSource, request)).resolves.toMatchObject({
      review: initial.review,
      current: true,
      quotaSpent: true,
    })
  } finally {
    now.mockRestore()
  }
})

it('retries an invalid score, shares the result with simultaneous requests past the rate limit and restores it after undo', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const category = {
    score: 85,
    insight: 'Scouts cover the home objective.',
    evidence: 'mcp1',
    measures: [{ label: 'Home coverage', score: 85, detail: 'Keep Scouts available for the home objective.', evidence: 'mcp1' }],
  }
  const expected = {
    overall: 75,
    plan: 'Hold home with Scouts.',
    improvement: 'The Scouts have no backup for holding home. Keep them out of early fights so they can stay on that job.',
    categories: {
      control: category,
      mobility: category,
      damage: {
        ...category,
        insight: 'Scouts average two wounds against a Rhino in cover at 18 inches.',
        evidence: 'mcp2',
        measures: [{ label: 'Shooting at a Rhino', score: 60, detail: 'Two wounds on average into cover at 18 inches.', evidence: 'mcp2' }],
      },
      durability: category,
      resilience: {
        ...category,
        score: 45,
        insight: 'If the Scouts are lost, this roster has no other unit to cover their job.',
        evidence: 'roster',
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
    const firstScore = !body.includes('Use an evidence key exactly as listed.')
    const categories = Object.fromEntries(
      Object.entries(expected.categories).map(([key, { measures, ...grade }]) => {
        const { label, detail, score: measureScore } = measures[0]!
        return [key, { ...grade, label, detail, measureScore, evidence: firstScore && key === 'resilience' ? 'mcp4' : grade.evidence }]
      }),
    )
    return Response.json({
      choices: [
        {
          message: { content: JSON.stringify({ ...expected, categories }) },
        },
      ],
    })
  })
  vi.stubGlobal('fetch', assess)
  const list = { ...roster, picks: [{ entryId: 'scouts', models: 1 }] }
  sharedRoster.mockResolvedValue(list)
  const request = new Request('https://praetorium.gg')
  const listSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: list })

  // More waiting requests than the per-minute limit, as when the dialog is reopened during a slow assessment.
  const [result, ...simultaneous] = await Promise.all([
    generateRosterAssessment(listSource, request),
    generateRosterAssessment(listSource, request),
    generateRosterAssessment(listSource, request),
  ])
  const { review } = result
  expect(review).toEqual(expected)
  expect(simultaneous).toEqual([result, result])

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
  expect(assess).toHaveBeenCalledTimes(3)
  expect(assess.mock.calls[0]?.[1].body).not.toContain('player-entered text')
  const scoringPrompt = assess.mock.calls[1]?.[1].body
  expect(scoringPrompt).toContain('expectedWoundsLost')
  expect(scoringPrompt).toContain('Summary of Army tactic.')
  expect(scoringPrompt).toContain('Summary of Test shield.')
  expect(scoringPrompt).toContain('Scout rifle')
  expect(scoringPrompt).toContain('3+')
  // Rules texts reach the model only as their summaries, never as the tokens that print them or as raw wording.
  expect(scoringPrompt).toContain('Scout lore')
  expect(scoringPrompt).not.toContain('Unpublished')
  for (const token of Object.values(printed)) expect(scoringPrompt).not.toContain(token)
})

const grades: RosterGrades = {
  kind: 'coverage',
  weights: { categories: { damage: 1 }, measures: { horde: 1 }, overall: 'Each category counts equally.' },
  score: 76,
  grade: 'B',
  categories: [
    {
      key: 'damage',
      label: 'Damage',
      score: 76,
      grade: 'B',
      rows: [
        {
          key: 'horde',
          label: 'Horde',
          score: 72,
          grade: 'B',
          detail: 'Scouts take a third of a horde unit.',
          notCalculated: ['Scouts'],
          notCalculatedEntries: [2],
        },
      ],
    },
  ],
  missing: ['a Rhino'],
  units: [
    {
      name: 'Scouts',
      entries: [{ entry: 1, name: 'Scouts', wargear: ['Scout rifle'] }],
      points: 70,
      models: 1,
      jobs: ['Screens and actions'],
      shares: { horde: 0.34 },
      rules: { applied: ['Scout rifle'], off: ['Test shield (once per battle)'], unsupported: [] },
    },
  ],
  comparedWith: 'Army',
  calibration: { lists: 'tournament', since: '2026-10-02', until: '2026-12-01' },
  tournament: {
    lists: 13,
    cohort: 'detachments',
    stapleShare: 0.5,
    staples: [{ name: 'Scouts', lists: 9 }],
    leftOut: ['Rhino'],
    unproven: [],
  },
}
const gradedCategory = { score: 70, insight: 'Scouts screen a lane.', evidence: 'roster', label: 'Screening', detail: 'Keep a lane.' }
const gradedReview = (evidence: string) => ({
  overall: 70,
  plan: 'Screen with Scouts.',
  improvement: 'Keep the Scouts back.',
  categories: {
    control: gradedCategory,
    mobility: gradedCategory,
    damage: { ...gradedCategory, evidence },
    durability: gradedCategory,
    resilience: gradedCategory,
  },
})
const scoring = (call: unknown[]) => {
  const body = JSON.parse((call[1] as { body: string }).body) as { tools?: unknown; messages: { content: string }[] }
  return body.tools
    ? null
    : { system: body.messages[0]!.content, evidence: body.messages[1]!.content.split('\nPraetorium MCP evidence:')[0]! }
}

it('gives the review the roster’s measured grade as evidence under its own key', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')

  const graded = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(gradedReview('grade')) } }] }))
  vi.stubGlobal('fetch', graded)
  calculateRosterGrades.mockResolvedValueOnce(grades)
  const list = { ...roster, pointsBudget: 1990, picks: [{ entryId: 'scouts', models: 1 }] }
  sharedRoster.mockResolvedValue(list)
  // The measured grade is cited under its own key.
  await expect(
    generateRosterAssessment(
      await assessmentRequest({ source: 'public', id: 'public-roster', roster: list }),
      new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': '192.0.2.39' } }),
    ),
  ).resolves.toMatchObject({ review: { categories: { damage: { evidence: 'grade' } } } })
  const withGrade = graded.mock.calls.map(scoring).find(Boolean)!
  expect(JSON.parse(withGrade.evidence).grade).toMatchObject({
    score: 76,
    comparedWith: 'Army',
    peerLists: 'tournament',
    categories: [{ key: 'damage', score: 76, rows: [{ key: 'horde', score: 72, notCalculated: ['Scouts'], notCalculatedEntries: [2] }] }],
    units: [
      {
        name: 'Scouts',
        entries: [1],
        jobs: ['Screens and actions'],
        shares: { horde: 0.34 },
        rules: { off: ['Test shield (once per battle)'] },
      },
    ],
    tournament: { cohort: 'detachments', staples: [{ name: 'Scouts', lists: 9 }], leftOut: ['Rhino'] },
  })
})

it('reviews the roster without the grade when grading fails', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const ungraded = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(gradedReview('roster')) } }] }))
  vi.stubGlobal('fetch', ungraded)
  calculateRosterGrades.mockRejectedValueOnce(new Error('The calculation service is busy.'))
  const changed = { ...roster, pointsBudget: 1995, picks: [{ entryId: 'scouts', models: 1 }] }
  sharedRoster.mockResolvedValue(changed)
  await expect(
    generateRosterAssessment(
      await assessmentRequest({ source: 'public', id: 'public-roster', roster: changed }),
      new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': '192.0.2.40' } }),
    ),
  ).resolves.toMatchObject({ current: true })
  const withoutGrade = ungraded.mock.calls.map(scoring).find(Boolean)!
  expect(JSON.parse(withoutGrade.evidence)).not.toHaveProperty('grade')
  expect(JSON.parse(withoutGrade.evidence)).toHaveProperty('unitRules')
})

it('fits the grade beside the roster evidence that fitted without it, compacting it before leaving it out', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const replies = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(gradedReview('roster')) } }] }))
  vi.stubGlobal('fetch', replies)
  const lastEvidence = () => replies.mock.calls.flatMap((call) => scoring(call) ?? []).at(-1)!.evidence
  let run = 0
  // Each run is a new roster version from a new address, so neither the cache nor the daily limit answers it.
  const review = async (grade: () => void) => {
    run++
    grade()
    const list = { ...roster, pointsBudget: 1980 - run, picks: [{ entryId: 'scouts', models: 1 }] }
    sharedRoster.mockResolvedValue(list)
    await generateRosterAssessment(
      await assessmentRequest({ source: 'public', id: 'public-roster', roster: list }),
      new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': `192.0.2.${50 + run}` } }),
    )
    return lastEvidence()
  }
  const fails = () => calculateRosterGrades.mockRejectedValueOnce(new Error('The calculation service is busy.'))
  const succeeds = () => calculateRosterGrades.mockResolvedValueOnce(grades)
  // The roster's evidence alone, and with the full grade beside it, to size the padding below.
  const alone = Buffer.byteLength(await review(fails))
  const fullGrade = Buffer.byteLength(await review(succeeds)) - alone
  // Lengthen an army rule so the evidence leaves `room` bytes. Its name appears twice: as its name and in its summary.
  const padded = async (room: number) => {
    army.rule = `Army tactic ${'x'.repeat(Math.floor((36_000 - room - alone) / 2))}`
    try {
      return JSON.parse(await review(succeeds))
    } finally {
      army.rule = 'Army tactic'
    }
  }

  // Too little room for the full grade, enough for the compact one.
  const compacted = await padded(fullGrade - 40)
  expect(compacted.armyRules[0].name.length).toBeGreaterThan(1_000)
  expect(compacted).not.toHaveProperty('omitted')
  expect(compacted.grade.units[0]).toMatchObject({ name: 'Scouts', jobs: ['Screens and actions'] })
  expect(compacted.grade.units[0]).not.toHaveProperty('rules')
  // The compact form still says which roster entry a row could not measure.
  expect(compacted.grade.categories[0].rows[0]).toMatchObject({ notCalculated: ['Scouts'], notCalculatedEntries: [2] })

  // Too little room for either: the roster keeps everything it had, and the grade gives way.
  const ungraded = await padded(40)
  expect(ungraded).not.toHaveProperty('grade')
  expect(ungraded).not.toHaveProperty('omitted')
  expect(ungraded.unitRules[0]).toHaveProperty('weapons')
})

const scoringCalls = (replies: { mock: { calls: unknown[][] } }) => replies.mock.calls.flatMap((call) => scoring(call) ?? [])

it('reviews without the grade once the grade runs past five seconds, and not before', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const replies = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(gradedReview('roster')) } }] }))
  vi.stubGlobal('fetch', replies)
  // The shared measurement is still running; only the review stops waiting for it. The review starts its five
  // seconds as it starts the grade, so the test waits for that rather than polling, which would move the fake clock.
  let gradeStarted = () => {}
  const started = new Promise<void>((resolve) => (gradeStarted = resolve))
  calculateRosterGrades.mockImplementationOnce(() => {
    gradeStarted()
    return new Promise(() => {})
  })
  const list = { ...roster, pointsBudget: 1940, picks: [{ entryId: 'scouts', models: 1 }] }
  sharedRoster.mockResolvedValue(list)
  const listSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: list })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const review = generateRosterAssessment(
      listSource,
      new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': '192.0.2.71' } }),
    )
    await started
    await vi.advanceTimersByTimeAsync(4_999)
    expect(replies).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await vi.waitFor(() => expect(scoringCalls(replies)).toHaveLength(1), { timeout: 2_000, interval: 20 })
    await expect(review).resolves.toMatchObject({ current: true })
  } finally {
    vi.useRealTimers()
  }
  expect(JSON.parse(scoringCalls(replies)[0]!.evidence)).not.toHaveProperty('grade')
})

it('refreshes a review made without its grade once, after the grade lands, and serves it meanwhile', async () => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const replies = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(gradedReview('roster')) } }] }))
  vi.stubGlobal('fetch', replies)
  let land = (_grades: RosterGrades) => {}
  calculateRosterGrades.mockReturnValueOnce(new Promise<RosterGrades>((resolve) => (land = resolve)))
  const list = { ...roster, pointsBudget: 1930, picks: [{ entryId: 'scouts', models: 1 }] }
  sharedRoster.mockResolvedValue(list)
  const listSource = await assessmentRequest({ source: 'public', id: 'public-roster', roster: list })
  const open = (address: string) =>
    generateRosterAssessment(listSource, new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': address } }))

  // The first open goes on without the grade once its five seconds pass.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    const first = open('192.0.2.81')
    await vi.waitFor(() => expect(calculateRosterGrades).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(5_000)
    await first
  } finally {
    vi.useRealTimers()
  }
  expect(JSON.parse(scoringCalls(replies).at(-1)!.evidence)).not.toHaveProperty('grade')

  // Until the measurement lands, that review is served as it is, with no new wait.
  await expect(rosterAssessmentStatus(listSource)).resolves.toMatchObject({ current: true })

  // Once it lands, the next open makes the review again with the grade, which the cache now answers at once.
  land(grades)
  calculateRosterGrades.mockResolvedValue(grades)
  await vi.waitFor(async () => expect(await rosterAssessmentStatus(listSource)).toMatchObject({ current: false }))
  const scored = scoringCalls(replies).length
  await open('192.0.2.82')
  expect(scoringCalls(replies)).toHaveLength(scored + 1)
  expect(JSON.parse(scoringCalls(replies).at(-1)!.evidence)).toHaveProperty('grade')

  // Only once: the refreshed review is current, and opening again asks the model nothing.
  await expect(rosterAssessmentStatus(listSource)).resolves.toMatchObject({ current: true })
  await open('192.0.2.83')
  expect(scoringCalls(replies)).toHaveLength(scored + 1)
})

const squads = (count: number) => Array.from({ length: count }, (_, index) => ({ entryId: `squad-${index}`, models: 1 }))
// Each run is a new roster version from a new address, so neither the cache nor the daily limit answers it.
let squadRun = 0
const reviewSquads = async (picks: { entryId: string; models: number }[]) => {
  vi.stubEnv('ROSTER_AI_ACCOUNT_ID', 'test-account')
  vi.stubEnv('ROSTER_AI_TOKEN', 'test-token')
  const replies = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(gradedReview('roster')) } }] }))
  vi.stubGlobal('fetch', replies)
  squadRun++
  const list = { ...roster, pointsBudget: 1850 + squadRun, picks }
  sharedRoster.mockResolvedValue(list)
  await generateRosterAssessment(
    await assessmentRequest({ source: 'public', id: 'public-roster', roster: list }),
    new Request('https://praetorium.gg', { headers: { 'X-Forwarded-For': `192.0.2.${100 + squadRun}` } }),
  )
  const { system, evidence } = scoringCalls(replies).at(-1)!
  return {
    system,
    evidence: JSON.parse(evidence) as {
      armyRules: { name: string; summary?: string }[]
      unitRules: { unit: string; weapons?: unknown[]; rules: { name: string; kind: string; summary?: string; armyRule?: number }[] }[]
      omitted?: string
    },
  }
}
const unitRule = (evidence: Awaited<ReturnType<typeof reviewSquads>>['evidence'], unit: string, rule: string) =>
  evidence.unitRules.find((facts) => facts.unit === unit)!.rules.find(({ name }) => name === rule)!

it('points a unit’s copy of an army rule at armyRules, and keeps a unit’s own wording of it', async () => {
  const { evidence, system } = await reviewSquads([...squads(1), { entryId: 'outriders', models: 1 }])
  // The model is told where a pointing rule's summary is.
  expect(system).toContain('A unit rule with an armyRule index is that army rule: use the summary of armyRules[armyRule].')
  expect(evidence.armyRules).toEqual([{ name: 'Army tactic', summary: 'Summary of Army tactic.' }])
  expect(unitRule(evidence, 'Squad 0', 'Army tactic')).toMatchObject({ kind: expect.any(String), armyRule: 0 })
  expect(unitRule(evidence, 'Squad 0', 'Army tactic')).not.toHaveProperty('summary')
  expect(unitRule(evidence, 'Squad 0', 'Squad drill')).toMatchObject({ summary: 'Summary of Squad drill.' })
  expect(unitRule(evidence, 'Squad 0', 'Squad drill')).not.toHaveProperty('armyRule')
  expect(unitRule(evidence, 'Outriders', 'Army tactic')).toMatchObject({
    summary: 'Summary of Army tactic. Only while this unit is mounted.',
  })
  expect(unitRule(evidence, 'Outriders', 'Army tactic')).not.toHaveProperty('armyRule')
})

it('fits a list whose datasheets all repeat a long army rule with its weapon profiles', async () => {
  ruleDetail.set(printed.armyTactic, ' Detail.'.repeat(400))
  const { evidence } = await reviewSquads(squads(13))
  expect(evidence).not.toHaveProperty('omitted')
  expect(evidence.armyRules[0]!.summary).toContain(' Detail.'.repeat(400))
  expect(evidence.unitRules).toHaveLength(13)
  for (const { weapons } of evidence.unitRules) expect(weapons).toHaveLength(1)
})

it('lists unit rules by name when their summaries outgrow the budget, still pointing at the army rules they are', async () => {
  ruleDetail.set(printed.squadDrill, ' Detail.'.repeat(400))
  const { evidence, system } = await reviewSquads([...squads(13), { entryId: 'outriders', models: 1 }])
  expect(evidence.omitted).toContain('Unit rule summaries')
  // The model is told a rule listed by name only still has an effect.
  expect(system).toContain(
    'A unit rule with neither a summary nor an armyRule index has no returned summary, which does not mean the rule has no effect.',
  )
  expect(evidence.armyRules[0]).toHaveProperty('summary', 'Summary of Army tactic.')
  expect(evidence.unitRules).toHaveLength(14)
  for (const { weapons, rules } of evidence.unitRules) {
    expect(weapons).toBeUndefined()
    for (const rule of rules) {
      expect(rule).toMatchObject({ kind: expect.any(String) })
      expect(rule).not.toHaveProperty('summary')
    }
  }
  expect(unitRule(evidence, 'Squad 0', 'Army tactic')).toHaveProperty('armyRule', 0)
  expect(unitRule(evidence, 'Squad 0', 'Squad drill')).not.toHaveProperty('armyRule')
  // Its summary differs from the army rule's, so with the summary left out it must not point at the army rule.
  expect(unitRule(evidence, 'Outriders', 'Army tactic')).not.toHaveProperty('armyRule')
})

it('refuses a list whose army rules alone outgrow the budget', async () => {
  // The army rule keeps its summary at every step, so one too long for the budget refuses the list.
  ruleDetail.set(printed.armyTactic, ' Detail.'.repeat(4_600))
  const refusal: unknown = await reviewSquads(squads(1)).catch((error: unknown) => error)
  expect(refusal).toBeInstanceOf(Response)
  expect(refusal).toHaveProperty('status', 422)
  expect(await (refusal as Response).text()).toBe(ROSTER_TOO_LARGE)
})
