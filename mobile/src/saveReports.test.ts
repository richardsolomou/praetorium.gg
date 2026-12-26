import { expect, it, vi } from 'vitest'
import { firstSaveReports } from './saveReports'

it('reports each kind of save once for each way it ends', () => {
  const send = vi.fn()
  const report = firstSaveReports(send)
  report('local_state_save', true)
  report('local_state_save', true)
  report('local_state_save', false)
  report('local_state_save', false)
  report('app_snapshot_save', true)
  expect(send.mock.calls).toEqual([
    [{ operation: 'local_state_save', outcome: 'saved' }],
    [{ operation: 'local_state_save', outcome: 'refused' }],
    [{ operation: 'app_snapshot_save', outcome: 'saved' }],
  ])
})
