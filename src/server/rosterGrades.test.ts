import { afterEach, expect, it, vi } from 'vitest'
import type { PriceInput } from '../contracts/schemas'

const { measureRosterUnits, loading } = vi.hoisted(() => ({
  measureRosterUnits: vi.fn(async () => []),
  loading: { finished: () => {} },
}))
vi.mock('./app', () => ({
  app: () => ({
    catalogueFor: async () => {
      loading.finished()
      return { index: { catalogues: new Map(), definitions: new Map() } }
    },
    rulesFor: async () => null,
    winningLists: { cohortUnitCounts: () => null },
  }),
}))
vi.mock('../shared/rosterGradeMeasures', () => ({
  gradeReferences: async () => ({ targets: {}, attackers: [] }),
  measureRosterUnits,
  referenceUnit: vi.fn(),
}))
vi.mock('../shared/pricing', () => ({ calculateRosterPrice: () => null }))
vi.mock('./snapshotMemo', () => ({
  memoUntilSnapshotChanges: (_scope: string, _input: unknown, compute: () => Promise<unknown>) => compute(),
}))
vi.mock('./serverTelemetry', () => ({ withServerSpan: (_name: string, work: () => Promise<unknown>) => work() }))
vi.mock('./combatTools', () => ({ namedCombatant: vi.fn() }))
vi.mock('./combatCalculationPool', () => ({ combatCalculationPool: { calculate: vi.fn() } }))

import { calculateRosterGrades } from './rosterGrades'

const data: PriceInput = { catalogueId: 'army', detachmentIds: [], disposition: null, limit: 2000, units: [{ entryId: 'unit' }] }

afterEach(() => {
  measureRosterUnits.mockClear()
  loading.finished = () => {}
})

it('starts no measurement for a caller whose deadline passed while the army data loaded', async () => {
  const deadline = new AbortController()
  loading.finished = () => deadline.abort(new DOMException('Timed out', 'TimeoutError'))
  await expect(calculateRosterGrades(data, deadline.signal)).rejects.toMatchObject({ name: 'TimeoutError' })
  expect(measureRosterUnits).not.toHaveBeenCalled()

  // A caller that waits past its start deadline, as a review's grade slot does, stops the same way.
  const startBy = new AbortController()
  loading.finished = () => startBy.abort(new DOMException('Timed out', 'TimeoutError'))
  await expect(calculateRosterGrades(data, new AbortController().signal, { startBy: startBy.signal })).rejects.toMatchObject({
    name: 'TimeoutError',
  })
  expect(measureRosterUnits).not.toHaveBeenCalled()

  loading.finished = () => {}
  await calculateRosterGrades(data, new AbortController().signal)
  expect(measureRosterUnits).toHaveBeenCalledOnce()
})
