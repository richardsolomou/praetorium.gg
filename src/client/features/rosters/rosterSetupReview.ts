import { picksAfterSetupChange, setupRemovesDetachment } from '../../../core/rosterSetup'
import { requireReviewedRoster, type ReviewedServerSave } from '../../offline/reviewedRoster'
import { localEngine, localOwner } from '../../offline/localRuntime'
import { ACCOUNT_CHANGED_AFTER_REVIEW } from '../../offline/rosterMessages'
import { priceRoster, sharedRoster } from '../../functions'
import type { RosterDraft } from './rosterDraft'
import type { RosterSetup } from './RosterSetupDialog'

type SetupPrice = NonNullable<Awaited<ReturnType<typeof priceRoster>>>
export type RosterSetupReview = {
  ownerId: string | null
  serverSave?: ReviewedServerSave
  source: RosterDraft
  candidate: RosterDraft
  before: SetupPrice
  after: SetupPrice
}

async function priceSetup(draft: RosterDraft) {
  const { catalogueId, detachmentIds, disposition, borrowedDetachmentId, limit, picks: units, waivedRules, optionalRules } = draft
  const price = await priceRoster({
    data: { catalogueId, detachmentIds, disposition, borrowedDetachmentId, limit, units, waivedRules, optionalRules },
  })
  if (!price) throw new Error('The rules needed to review this roster are unavailable.')
  return price
}

export async function reviewRosterSetup(source: RosterDraft, setup: RosterSetup): Promise<RosterSetupReview> {
  const ownerId = localOwner()?.id ?? null
  let serverSave: ReviewedServerSave | undefined
  if (ownerId && !localEngine()) {
    const loaded = source.id ? await sharedRoster({ data: { id: source.id } }) : null
    if (!loaded) throw new Error('This roster is no longer available.')
    requireReviewedRoster(loaded, source)
    serverSave = { expectedVersion: loaded.updatedAt, operationId: crypto.randomUUID() }
  }
  const captured = structuredClone(source)
  // A VS pick can still hold catalogue choices that pricing reads beside it: a removed Detachment clears the Enhancement
  // from both, and only a catalogue reading names that choice's key.
  const holdsChoices = (pick: RosterDraft['picks'][number]) => Boolean(pick.vs && Object.values(pick.choices ?? {}).some(Boolean))
  const [before, catalogue] = await Promise.all([
    priceSetup(captured),
    setupRemovesDetachment(captured, setup) && captured.picks.some(holdsChoices)
      ? priceSetup({
          ...captured,
          // Only the picks holding catalogue choices are read without their VS pick; a VS-only datasheet keeps its own.
          picks: captured.picks.map((pick) => {
            if (!holdsChoices(pick)) return pick
            const { vs: _vs, ...read } = pick
            return read
          }),
        })
      : null,
  ])
  const unitAt = (index: number) => {
    const unit = before.units.find((priced) => priced.key === index)
    const read = catalogue?.units.find((priced) => priced.key === index)
    return unit && read ? { ...unit, choices: [...unit.choices, ...read.choices] } : unit
  }
  const changedFaction = picksAfterSetupChange(
    captured.picks,
    captured.picks.map((_pick, index) => unitAt(index)),
    captured,
    setup,
  )
  const candidate = {
    ...captured,
    ...structuredClone(setup),
    picks: changedFaction,
    // Never a setup's to change, and one kept open can hold who saw the plan before its owner changed that.
    startingPlanShown: captured.startingPlanShown,
  }
  const after = await priceSetup(candidate)
  if ((localOwner()?.id ?? null) !== ownerId) throw new Error('The account changed during this review.')
  return { ownerId, serverSave, source: captured, candidate, before, after }
}

export async function verifySetupReview(review: RosterSetupReview) {
  if ((localOwner()?.id ?? null) !== review.ownerId) throw new Error(ACCOUNT_CHANGED_AFTER_REVIEW)
  const current = await priceSetup(review.candidate)
  if ((localOwner()?.id ?? null) !== review.ownerId) throw new Error(ACCOUNT_CHANGED_AFTER_REVIEW)
  // Whether pricing built every unit as saved is not a rule or a point, and a review priced before it was reported lacks it.
  const { builtAsSaved: _now, ...priced } = current
  const { builtAsSaved: _then, ...reviewed } = review.after
  if (JSON.stringify(priced) !== JSON.stringify(reviewed))
    throw new Error('The rules or points changed after this review. Go back and review the changes again.')
}
