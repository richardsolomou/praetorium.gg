import type { PriceInput } from '../contracts/schemas'
import { rosterGrades, tournamentComparison } from '../core/rosterGrades'
import { calculateRosterPrice } from '../shared/pricing'
import { gradeReferences, measureRosterUnits, referenceUnit } from '../shared/rosterGradeMeasures'
import { app } from './app'
import { combatCalculationPool } from './combatCalculationPool'
import { namedCombatant } from './combatTools'
import { memoUntilSnapshotChanges } from './snapshotMemo'
import { withServerSpan } from './serverTelemetry'
import { untilAborted } from '../lib/untilAborted'

// The pool refuses work beyond 64 pending calculations and shares two workers with the simulator, so grading asks a few at a time.
const BATCH = 4

// Reference units are shared reference data, never a reader's roster, so one build serves every request.
const references = (limit: number) =>
  gradeReferences(limit, (key, unit) => memoUntilSnapshotChanges('roster-grade-reference', key, () => referenceUnit(unit, namedCombatant)))

/**
 * Builds the reference units every grade measures against, which takes seconds once per snapshot, so a replica takes
 * traffic with them built. The units are shared between battle sizes, and a Strike Force list measures against all of them.
 */
export const warmGradeReferences = () => references(2000)

/**
 * The grades for a roster's current picks, from the exact simulator at full strength with passive rules only. `signal`
 * ends the wait; `startBy`, which defaults to it, stops a measurement starting once loading ends after it aborts.
 */
export async function calculateRosterGrades(
  data: PriceInput,
  signal: AbortSignal,
  { attachedShares = false, startBy = signal }: { attachedShares?: boolean; startBy?: AbortSignal } = {},
) {
  const instance = app()
  const [loaded, rules] = await Promise.all([instance.catalogueFor(data.catalogueId), instance.rulesFor(data.catalogueId)])
  if (!loaded) throw new Error('This roster’s army data is unavailable.')
  const referenceUnits = await references(data.limit)
  const price = calculateRosterPrice(data, loaded, rules)
  // A caller whose deadline passed while loading never starts a measurement nobody will read. Nothing awaits between
  // here and `untilAborted`, so a started measurement always has a reader.
  startBy.throwIfAborted()
  // Agents grade the same list again after each small change, and its measures depend only on the list and the snapshot.
  // Callers share one measurement, so it runs to the pool's own timeouts rather than to whichever caller started it.
  const shared = new AbortController().signal
  const measured = memoUntilSnapshotChanges('roster-grades', { data, attachedShares }, () =>
    withServerSpan('roster_grades.measure', () =>
      measureRosterUnits({
        loaded,
        rules,
        data,
        references: referenceUnits,
        price,
        attachedShares,
        // A busy or failed calculation service fails the whole request, so the reader can retry rather than read a gap.
        calculate: async (requests) => {
          const answers = []
          for (let start = 0; start < requests.length; start += BATCH)
            answers.push(
              ...(await Promise.all(
                requests.slice(start, start + BATCH).map((request) => combatCalculationPool.calculate(request, shared)),
              )),
            )
          return answers
        },
      }),
    ),
  )
  const units = await untilAborted(measured, signal)
  // An older rules version's catalogue is the same book behind a prefix.
  const book =
    loaded.index.catalogues.get(data.catalogueId) ?? loaded.index.catalogues.get(data.catalogueId.slice(data.catalogueId.indexOf('~') + 1))
  // Staples of another battle size would name units a list of this size has no room for, and another detachment's
  // staples units it has no use for.
  const winning = instance.winningLists.cohortUnitCounts(data.catalogueId, data.limit, data.detachmentIds)
  const picks = price?.units ?? []
  const tournament = winning
    ? tournamentComparison(picks, winning, (entryId) => loaded.index.definitions.get(entryId)?.name ?? entryId)
    : null
  // Every pick, priced or not, so one pricing drops still shows as not graded.
  const entries = data.units.map((pick, at) => ({
    entry: at + 1,
    name: picks.find((unit) => unit.key === at)?.name ?? loaded.index.definitions.get(pick.entryId)?.name ?? pick.entryId,
  }))
  // Pricing resolves the disposition against the list's detachments, so a stale saved one is never named as its choice.
  const resolved = price && 'disposition' in price ? price.disposition : null
  const disposition = resolved ? (rules?.dispositions.get(resolved) ?? resolved) : null
  return rosterGrades(units, data.limit, book?.name ?? '', { tournament, entries, disposition })
}
