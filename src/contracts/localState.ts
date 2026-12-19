import { z } from 'zod'
import { jsonByteLength } from '../core/json'
import { predatesEventHosts } from './savedSealedEvents'
import { migrateSavedRoster } from '../core/retiredRosterFields'

export const MAX_LOCAL_STATE_BYTES = 50_000_000
export const MAX_LOCAL_OPERATIONS = 2_000
const localOperationSchema = z.object({
  id: z.uuid(),
  resource: z.string().min(1).max(256),
  kind: z.string().min(1).max(80),
  input: z.unknown(),
  attempted: z.boolean().optional(),
  /** Queued from the sends of a window that closed before its answer (`adoptSends`), so the service may hold it already. */
  adopted: z.boolean().optional(),
  dependencies: z.array(z.string().min(1).max(256)).max(8).optional(),
  /** Documents the action also changed on this device, held like its own until it syncs. */
  related: z.array(z.string().min(1).max(256)).max(8).optional(),
  createdAt: z.number().int().nonnegative(),
  status: z.enum(['pending', 'conflict', 'refused']),
  message: z.string().max(2_000).optional(),
})
export type LocalOperation = z.infer<typeof localOperationSchema>

export const MAX_LOCAL_SENDS = 20
/**
 * A command a window is sending straight to the service, saved with the document it leaves but outside the queue, so
 * nothing syncs or shows it while that window waits on the answer. An older client drops the field, losing only such a
 * command, as it would have anyway.
 */
const localSendSchema = z.object({ holder: z.uuid(), operation: localOperationSchema, data: z.unknown() })
export type LocalSend = z.infer<typeof localSendSchema>

const localStateSchema = z.object({
  version: z.literal(1),
  owner: z.string().min(1).max(128),
  epoch: z.string().min(1).max(64),
  revision: z.number().int().nonnegative(),
  syncLease: z.object({ holder: z.uuid(), expiresAt: z.number().int().nonnegative() }).optional(),
  operations: z.array(localOperationSchema).max(MAX_LOCAL_OPERATIONS),
  sending: z.array(localSendSchema).max(MAX_LOCAL_SENDS).optional(),
  documents: z.record(z.string().max(256), z.object({ data: z.unknown(), serverVersion: z.number().int().nonnegative().nullable() })),
})
export type LocalState = z.infer<typeof localStateSchema>

/** The device document that holds a query's answer. */
/** Whether a battle change made on this device still waits to reach the service. */
export const holdsBattleWork = (state: Pick<LocalState, 'operations'> | null | undefined) =>
  Boolean(state?.operations.some((operation) => operation.resource.startsWith('battle:')))

export const queryResource = (key: readonly unknown[]) => `query:${JSON.stringify(key)}`

export function emptyLocalState(owner: string): LocalState {
  return { version: 1, owner, epoch: crypto.randomUUID(), revision: 0, operations: [], documents: {} }
}

export function parseLocalState(value: unknown): LocalState | null {
  const parsed = localStateSchema.safeParse(value)
  if (!parsed.success) return null
  for (const [resource, document] of Object.entries(parsed.data.documents)) {
    if (resource.startsWith('sealed-event:') && predatesEventHosts(document.data)) delete parsed.data.documents[resource]
    if (resource.startsWith('roster:')) document.data = migrateSavedRoster(document.data)
  }
  if (jsonByteLength(parsed.data) > MAX_LOCAL_STATE_BYTES) return null
  if (new Set(parsed.data.operations.map((operation) => operation.id)).size !== parsed.data.operations.length) return null
  return parsed.data
}
