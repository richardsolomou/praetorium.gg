import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { rosterCombatant } from '../../../shared/rosterCombatRules'
import { preferenceBook } from '../../../server/combatPreferences.fixtures'
import { resolveCombatRequest, type CombatAnswer, type CombatRequest } from '../../../core/combatMatchup'
import { runRosterCombat } from './runRosterCombat'
import { clearCombatAnswerCache } from './combatCalculation'
import type { CombatRoster } from './useCombatant'
import { type RosterCombatSummary } from '../../../core/rosterCombatTable'
import { clearRosterCombatCache } from './rosterCombatCache'

const mocks = vi.hoisted(() => ({ project: vi.fn(), worker: vi.fn() }))
vi.mock('../../functions', () => ({
  combatantDatasheets: ({ data }: { data: { pickIndices: number[]; picks: { entryId: string }[] } }) =>
    Promise.all(
      data.pickIndices.map((pickIndex) => mocks.project({ data: { ...data, pickIndex, entryId: data.picks[pickIndex]!.entryId } })),
    ),
  calculateCombatBatch: vi.fn(),
}))
vi.mock('./combatWorker', () => ({
  default: function () {
    return mocks.worker()
  },
}))

function worker() {
  return {
    onmessage: null as ((event: MessageEvent<CombatAnswer>) => void) | null,
    onerror: null as (() => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
  }
}
const roster: CombatRoster = {
  catalogueId: 'cat',
  detachmentIds: [],
  disposition: null,
  limit: 2000,
  picks: [{ entryId: 'squad' }],
  pickIndex: 0,
  waivedRules: [],
  borrowedDetachmentId: null,
  optionalRules: [],
}

beforeEach(() => {
  clearRosterCombatCache()
  clearCombatAnswerCache()
  // The staff carried by default leaves no weapon choice to search, so worker counts are only the scoring.
  mocks.project.mockReset().mockImplementation(({ data }) => Promise.resolve(rosterCombatant(preferenceBook(true, 'Leader'), null, data)))
  mocks.worker.mockReset().mockImplementation(() => {
    const current = worker()
    current.postMessage.mockImplementation((request: CombatRequest) =>
      queueMicrotask(() => current.onmessage?.({ data: resolveCombatRequest(request) } as MessageEvent<CombatAnswer>)),
    )
    return current
  })
})
afterEach(() => vi.useRealTimers())

function cachedComparison(overrides: Partial<Parameters<typeof runRosterCombat>[0]> = {}) {
  return runRosterCombat({
    attacker: { ...roster, picks: [{ entryId: 'support' }] },
    defender: roster,
    signal: new AbortController().signal,
    onPrepared: () => {},
    onResult: () => {},
    ...overrides,
  })
}

it('restores a completed comparison after fresh projections without starting scoring workers', async () => {
  const original = vi.fn()
  await cachedComparison({ onResult: original })
  mocks.worker.mockClear()
  mocks.project.mockClear()
  const restored = vi.fn()
  await cachedComparison({ onResult: restored })
  expect({ workers: mocks.worker.mock.calls.length, projections: mocks.project.mock.calls.length, results: restored.mock.calls }).toEqual({
    workers: 0,
    projections: 2,
    results: original.mock.calls,
  })
})

it('reuses completed pairings when a comparison is run again', async () => {
  await cachedComparison()
  mocks.worker.mockClear()
  await cachedComparison()
  expect(mocks.worker).not.toHaveBeenCalled()
})

it('reuses attacks when changed equipment resolves to the same calculation', async () => {
  mocks.project.mockImplementation(({ data }) => Promise.resolve(rosterCombatant(preferenceBook(false, 'Leader'), null, data)))
  await cachedComparison()
  mocks.worker.mockClear()
  mocks.project.mockImplementation(({ data }) => Promise.resolve(rosterCombatant(preferenceBook(true, 'Leader'), null, data)))
  await cachedComparison({ attacker: { ...roster, picks: [{ entryId: 'support', choices: { 'support-weapon': 'plasma' } }] } })
  expect(mocks.worker).not.toHaveBeenCalled()
})

it('retains failed projections as errors for every affected pairing', async () => {
  mocks.project.mockRejectedValueOnce(new Error('Missing rules'))
  const results: RosterCombatSummary[] = []
  await runRosterCombat({
    attacker: roster,
    defender: [roster, roster],
    signal: new AbortController().signal,
    onPrepared: () => {},
    onResult: (_, __, answer) => results.push(answer),
  })
  expect(results.map((answer) => answer.ranged.error)).toEqual(['Missing rules', 'Missing rules'])
})

it('projects each benchmark in its own faction rather than the attacking roster’s faction', async () => {
  const contexts: string[] = []
  mocks.project.mockImplementation(({ data }) => {
    contexts.push(data.catalogueId)
    return Promise.resolve(rosterCombatant(preferenceBook(false, 'Leader'), null, { ...data, catalogueId: 'cat' }))
  })
  await runRosterCombat({
    attacker: roster,
    defender: [
      { ...roster, catalogueId: 'Necrons' },
      { ...roster, catalogueId: 'Marines' },
    ],
    signal: new AbortController().signal,
    onPrepared: () => {},
    onResult: () => {},
  })
  expect(contexts).toEqual(['cat', 'Necrons', 'Marines'])
})

it('refuses oversized comparisons before projecting anything', async () => {
  const large = { ...roster, picks: Array.from({ length: 51 }, () => ({ entryId: 'squad' })) }
  await expect(
    runRosterCombat({ attacker: large, defender: large, signal: new AbortController().signal, onPrepared: () => {}, onResult: () => {} }),
  ).rejects.toThrow('2,500')
  expect(mocks.project).not.toHaveBeenCalled()
})

it('does not emit results from a projection that finished after cancellation', async () => {
  const controller = new AbortController()
  mocks.project.mockImplementationOnce(async () => {
    controller.abort(new Error('Cancelled'))
    return null
  })
  const onPrepared = vi.fn()
  await expect(
    runRosterCombat({ attacker: roster, defender: roster, signal: controller.signal, onPrepared, onResult: () => {} }),
  ).rejects.toThrow('Cancelled')
  expect(onPrepared).not.toHaveBeenCalled()
})

it('names whose list a unit comes from when one side fields a pair of rosters', async () => {
  let owners: (string | undefined)[] = []
  await runRosterCombat({
    attacker: [
      { ...roster, picks: [{ entryId: 'squad' }], owner: { name: 'Alice' } },
      { ...roster, picks: [{ entryId: 'squad' }], owner: { name: 'Bob' } },
    ],
    defender: roster,
    signal: new AbortController().signal,
    onPrepared: (attackers) => {
      owners = attackers.map((unit) => unit.owner?.name)
    },
    onResult: () => {},
  })
  expect(owners).toEqual(['Alice', 'Bob'])
})
