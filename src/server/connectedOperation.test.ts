import { expect, it } from 'vitest'
import { connectedOperationFingerprint, queuedOperation } from './connectedOperation'

// A pick past its limits is refused live and accepted from a queue, so a live press must never read as queued.
it('tells a command a device queued offline from a live one, with or without an operation ID', () =>
  expect([
    queuedOperation({ fingerprint: 'f'.repeat(64) }, 7, 'use-army-choice'),
    queuedOperation({ fingerprint: connectedOperationFingerprint(7, 'use-army-choice') }, 7, 'use-army-choice'),
    queuedOperation(undefined, 7, 'use-army-choice'),
  ]).toEqual([true, false, false]))
