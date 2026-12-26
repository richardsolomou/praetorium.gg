import { z } from 'zod'
import { olderCopyOf } from '../core/savedRoster'
import { predatesEventHosts } from './savedSealedEvents'

export const MAX_APP_SNAPSHOT_BYTES = 10_000_000
// Library rows are cached one per roster, so a large library needs room beside its battles and
// sealed events.
export const MAX_APP_SNAPSHOT_QUERIES = 1_000
export const PUBLIC_APP_QUERIES = new Set(['public-battles', 'standings', 'catalogue-changes'])
export const PUBLIC_REFERENCE_QUERIES = new Set([
  'faction',
  'faction-index',
  'combat-units',
  'collection-units',
  'faction-datasheets',
  'game-references',
  'terrain-references',
  'datasheet-slug',
  'reference-changes',
  'detachment-detail',
  'disposition-detachments',
  'deployments',
  'rule-index',
  'rule-section',
  'rule-summary-records',
  'rule-summary-credits',
  'rule-ability-summaries',
  'rule-core-summary',
  'rule-units',
  'import-translations',
])
const RETIRED_QUERIES = new Set(['battle-audience', 'text-sources'])
export const APP_SNAPSHOT_QUERIES = new Set([
  ...PUBLIC_APP_QUERIES,
  'me',
  'home-rosters',
  'saved-roster-summaries',
  'saved-roster-page',
  'roster-bootstrap',
  'roster-access',
  'roster-changes',
  'saved-roster-changed-ids',
  'price',
  'shared-roster',
  'saved-roster-loadout-datasheets',
  'outdated-sealed-event-entries',
  'battles',
  'battle',
  'report',
  'friend-battles',
  'friendships',
  'groups',
  'group',
  'group-standings',
  'group-league',
  'sealed-events',
  'sealed-event',
  'sealed-event-roster',
  'sealed-event-battles',
  'collection',
  'collection-counts',
  'fielded-datasheets',
  'favourite-factions',
  'favourite-detachments',
  'favourite-datasheets',
  'unit-loadouts',
  'recent-matchups',
  'ability-reminders',
  'onboarding',
  'player-defaults',
  'opponents',
  'user-profile',
  'player-profile',
  'player-rosters',
  'player-rankings',
  'player-achievements',
  'units',
  'datasheet',
  'loadout-datasheets',
  'detachment-rules',
  'combat-patrol',
])

/** These say beside the roster whether it is a copy an older app left (`olderCopy`). */
const ROSTER_READS = new Set(['roster-access', 'roster-bootstrap'])
export const unflaggedRosterRead = (key: readonly unknown[], data: unknown): data is { roster: unknown } =>
  ROSTER_READS.has(String(key[0])) && typeof data === 'object' && data !== null && 'roster' in data && !('olderCopy' in data)

/** What a device copy lacks, by its marks, where the code that saved it dropped only part of a pick. */
const partlyReadCopy = (key: readonly unknown[], data: unknown) => {
  if (!ROSTER_READS.has(String(key[0])) || typeof data !== 'object' || data === null || !('roster' in data)) return null
  if (typeof data.roster !== 'object' || data.roster === null) return null
  const lacks = olderCopyOf(data.roster)
  return typeof lacks === 'string' ? { ...data, olderCopy: lacks } : null
}

const snapshotSchema = z.object({
  version: z.literal(1),
  owner: z.string().min(1).max(256).nullable(),
  queries: z
    .array(
      z.object({
        key: z.array(z.unknown()).min(1),
        data: z.unknown(),
        updatedAt: z.number().nonnegative(),
      }),
    )
    .max(MAX_APP_SNAPSHOT_QUERIES),
})
export type AppSnapshot = z.infer<typeof snapshotSchema>

export function parseAppSnapshot(value: unknown): AppSnapshot | null {
  const result = snapshotSchema.safeParse(value)
  if (!result.success) return null
  const snapshot = result.data
  // Reference queries come from the download, and the others are retired; snapshots saved by
  // earlier releases may still carry them.
  snapshot.queries = snapshot.queries.filter(
    (query) => !PUBLIC_REFERENCE_QUERIES.has(String(query.key[0])) && !RETIRED_QUERIES.has(String(query.key[0])),
  )
  const me = snapshot.queries.find((query) => query.key[0] === 'me')?.data as { id?: unknown; impersonatedBy?: unknown } | null | undefined
  if (snapshot.owner ? me?.id !== snapshot.owner || Boolean(me.impersonatedBy) : me != null) return null
  if (
    snapshot.queries.some(
      (query) =>
        !APP_SNAPSHOT_QUERIES.has(String(query.key[0])) ||
        (!snapshot.owner && query.key[0] !== 'me' && !PUBLIC_APP_QUERIES.has(String(query.key[0]))),
    )
  )
    return null
  snapshot.queries = snapshot.queries.filter(
    (query) =>
      !(query.key[0] === 'sealed-event' && query.key[2] !== 'results' && predatesEventHosts(query.data)) &&
      !(query.key[0] === 'sealed-events' && Array.isArray(query.data) && query.data.some(predatesEventHosts)),
  )
  // This release saves every roster read with the flag, so one without it is an older release's,
  // whose roster lacks the customisations the server kept; a flagged one can still hold a device
  // copy without the abilities taken away or where units start.
  snapshot.queries = snapshot.queries.map((query) => {
    if (unflaggedRosterRead(query.key, query.data)) return { ...query, data: { ...query.data, olderCopy: true } }
    const partly = partlyReadCopy(query.key, query.data)
    return partly ? { ...query, data: partly } : query
  })
  return snapshot
}
