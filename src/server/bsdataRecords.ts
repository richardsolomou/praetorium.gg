import raw from '../../catalogue/legacy-ids/bsdata-records.json' with { type: 'json' }
import { z } from 'zod'
import { legacyIdsSchema } from '../core/legacyIds'
import { bsdataRecords, type VsDataSummariesFile } from '../shared/vsData'

// A pair frozen as null has no record in the versions it reaches, as where the app prints no such rule on that datasheet.
const frozen = legacyIdsSchema.extend({ ids: z.record(z.string(), z.string().nullable()) }).parse(raw).ids

/** Null for the base rules version. */
export const bsdataRecordsIn = (release: Pick<VsDataSummariesFile, 'entries' | 'redirects' | 'unitRedirects'>, edition: string | null) =>
  bsdataRecords(release.entries, frozen, edition, release.redirects, release.unitRedirects)

/**
 * By VS Data id: a datasheet profile joining one shows under its name (`vsReleasedAbilities`), as Tactical Leader
 * replaces the One Head Looks Forward the Index Kairos datasheet prints.
 */
export const successorAbilitiesIn = (release: Pick<VsDataSummariesFile, 'redirects' | 'unitRedirects'>) =>
  [
    ...new Set(
      [
        ...Object.values(release.redirects ?? {}),
        ...Object.values(release.unitRedirects ?? {}).flatMap((byUnit) => Object.values(byUnit)),
      ].filter((key) => key.startsWith('ability:')),
    ),
  ]
    .map((key) => key.slice('ability:'.length))
    .toSorted()
