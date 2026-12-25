import { hash } from 'node:crypto'

/**
 * When a live command's answer is lost, the device queues it again under the same operation ID with a fingerprint of
 * its whole saved payload, which the service never saw; the replay is matched by this form instead, from the sequence
 * it was sent at, before any rebase, and its kind.
 */
export const connectedOperationFingerprint = (expectedSeq: number, kind: string) =>
  hash('sha256', JSON.stringify(['connected', expectedSeq, kind]))

/**
 * A replay's fingerprint is not the connected form for the sequence it was sent at; a command that rebases moves its
 * sequence, so this holds only for kinds that never rebase, as `use-army-choice`.
 */
export const queuedOperation = (sync: { fingerprint?: string } | undefined, expectedSeq: number, kind: string) =>
  sync !== undefined && sync.fingerprint !== connectedOperationFingerprint(expectedSeq, kind)
