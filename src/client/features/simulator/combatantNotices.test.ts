import { expect, it } from 'vitest'
import { combatantNotices } from './combatantNotices'

it('keeps a faction index failure apart from the unit reads and offers one Retry', () =>
  expect([
    combatantNotices({ indexMissing: true, unitFailed: false, gone: false }),
    combatantNotices({ indexMissing: true, unitFailed: true, gone: false }),
  ]).toEqual([
    { index: true, unit: null },
    { index: true, unit: null },
  ]))

it('retries a unit read that may load later and is final only for a version proven gone', () =>
  expect([
    combatantNotices({ indexMissing: false, unitFailed: true, gone: false }),
    combatantNotices({ indexMissing: false, unitFailed: true, gone: true }),
    combatantNotices({ indexMissing: false, unitFailed: false, gone: true }),
  ]).toEqual([
    { index: false, unit: 'retry' },
    { index: false, unit: 'retired' },
    { index: false, unit: null },
  ]))
