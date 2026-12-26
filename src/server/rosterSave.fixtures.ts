import { randomUUID } from 'node:crypto'
import type { ProductOperator } from './productOperator'

type RosterSave = Parameters<ProductOperator['saveRoster']>[0]

/** A private 1,000-point list with no units, by a player of its own, with `changed` on top. */
export const rosterSave = (changed: Partial<RosterSave> = {}): RosterSave => ({
  id: randomUUID(),
  userId: randomUUID(),
  name: 'Proof roster',
  catalogueId: 'catalogue-proof',
  detachmentId: null,
  disposition: null,
  limit: 1_000,
  picks: '[]',
  prep: null,
  tags: '[]',
  waivedRules: '[]',
  optionalRules: '[]',
  borrowedDetachmentId: null,
  visibility: 'private',
  source: 'editable',
  now: Date.now(),
  ...changed,
})
