import { hash } from 'node:crypto'

/**
 * The fingerprint a connected battle command stores with the operation ID its device gave it. When the answer is lost,
 * the device queues the same command under that ID, and its replay carries a fingerprint of its whole saved payload,
 * which the service never saw; it matches this form instead, from what both copies share: the sequence the device sent
 * the command at, before any rebase, and its kind. A replay's own fingerprint hashes more, so it never takes this form.
 */
export const connectedOperationFingerprint = (expectedSeq: number, kind: string) =>
  hash('sha256', JSON.stringify(['connected', expectedSeq, kind]))

/**
 * Whether a command comes from a device's offline queue rather than a live press: it carries an operation whose
 * fingerprint is not the connected form for the sequence it was sent at; a live press without an operation ID is live
 * too. A command that rebases moves its sequence, so this holds only for kinds that never rebase, as `use-army-choice`.
 */
export const queuedOperation = (sync: { fingerprint?: string } | undefined, expectedSeq: number, kind: string) =>
  sync !== undefined && sync.fingerprint !== connectedOperationFingerprint(expectedSeq, kind)
