import raw from '../../catalogue/legacy-ids/bsdata-records.json' with { type: 'json' }
import rawEnhancements from '../../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import { z } from 'zod'
import { legacyIdsSchema } from '../core/legacyIds'
import { bsdataRecords } from '../shared/vsData'
import { idsIn } from '../shared/vsDataPoints'

// A pair frozen as null has no record in the versions it reaches, as where the app prints no such rule on that datasheet.
const frozen = legacyIdsSchema.extend({ ids: z.record(z.string(), z.string().nullable()) }).parse(raw).ids

/**
 * A rules version's `BsdataRecords`, from its release's identity entries, the frozen map and the release's redirects of
 * retired records to their one successor; null for the base.
 */
export const bsdataRecordsIn = (
  release: { entries: Readonly<Record<string, readonly string[]>>; redirects?: Readonly<Record<string, string>> },
  edition: string | null,
) => bsdataRecords(release.entries, frozen, edition, release.redirects)

const enhancements = legacyIdsSchema.parse(rawEnhancements).ids

/**
 * Each BSData Enhancement entry's ability records in a rules version, by the entry's id: the Enhancement the frozen map
 * joins it to under each Detachment it files it under. A profile the entry holds is that Enhancement's rule.
 */
export function enhancementRecordsIn(edition: string | null): ReadonlyMap<string, readonly string[]> {
  const byEntry = new Map<string, string[]>()
  for (const [key, id] of idsIn(enhancements, edition)) {
    const entry = key.slice(key.lastIndexOf('/') + 1)
    const records = byEntry.get(entry) ?? byEntry.set(entry, []).get(entry)!
    if (!records.includes(`ability:${id}`)) records.push(`ability:${id}`)
  }
  return byEntry
}
