import { hash } from 'node:crypto'

/**
 * The fingerprint a connected battle command stores with the operation ID its device gave it. When the answer is lost,
 * the device queues the same command under that ID, and its replay carries a fingerprint of its whole saved payload,
 * which the service never saw; it matches this form instead, from what both copies share: the sequence the device sent
 * the command at, before any rebase, and its kind. A replay's own fingerprint hashes more, so it never takes this form.
 */
export const connectedOperationFingerprint = (expectedSeq: number, kind: string) =>
  hash('sha256', JSON.stringify(['connected', expectedSeq, kind]))
