import { rosterContentSchema } from '../../contracts/schemas'
import { withHeldVs } from '../../core/savedPicks'
import type { RosterInput } from './localRuntime'
import type { syncRoster } from '../../server/functions/offline'

export type ReviewedServerSave = Pick<Parameters<typeof syncRoster>[0]['data'], 'operationId' | 'expectedVersion'>

const CHANGED = 'This roster changed after your review. Go back, reload it and review the changes again.'

/**
 * A roster as its save compares it, its picks as the builder prices them: a pick served a frozen translation reads as the
 * VS pick the server keeps in its place on the first save after, so that save matches what was reviewed.
 */
function rosterSaveKey(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const roster = value as RosterInput & { automaticName?: boolean }
  const parsed = rosterContentSchema.safeParse({
    ...roster,
    name: roster.automaticName ? '' : roster.name,
    pointsBudget: roster.pointsBudget ?? null,
    prep: roster.prep ?? { stratagems: [], secondaries: [] },
    picks: Array.isArray(roster.picks) ? roster.picks.map(withHeldVs) : roster.picks,
  })
  return parsed.success ? JSON.stringify(parsed.data) : parsed.error
}

export function requireReviewedRoster(current: unknown, expected: RosterInput) {
  const baseline = rosterSaveKey(expected)
  if (baseline !== null && typeof baseline !== 'string') {
    const issue = baseline.issues[0]
    throw new Error(
      `This roster can't be saved as it is: ${issue ? `${issue.path.join('.') || 'roster'} ${issue.message}` : 'it is not valid'}.`,
    )
  }
  if (baseline === null || rosterSaveKey(current) !== baseline) throw new Error(CHANGED)
}
