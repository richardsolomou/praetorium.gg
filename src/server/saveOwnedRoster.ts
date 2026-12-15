import type { z } from 'zod'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battle'
import { variantName } from '../core/rosterVariants'
import { app } from './app'
import { calculateRosterTotals } from '../shared/pricing'
import type { saveRosterSchema } from '../contracts/schemas'
import { convertedSetup } from '../core/rosterSetup'
import { withHeldVs } from '../core/savedPicks'
import { currentRosterIds, sentRosterIds } from '../core/retiredCatalogueIds'

export async function saveOwnedRoster(
  userId: string,
  data: z.infer<typeof saveRosterSchema> & { expectedUpdatedAt?: number },
  baseRosterId: string | null = null,
  copiedFromRosterId: string | null = null,
) {
  const instance = app()
  const automaticName = !data.name
  const totals = automaticName
    ? calculateRosterTotals(
        { ...data, units: data.picks },
        await instance.catalogueFor(data.catalogueId),
        await instance.rulesFor(data.catalogueId),
      )
    : null
  return instance.service.rosterService.saveRoster(userId, {
    ...data,
    name: data.name || totals?.label || '',
    automaticName,
    baseRosterId,
    copiedFromRosterId,
  })
}

/**
 * A new roster holding everything a readable one does as this player reads it, at their
 * default visibility. Nothing is written to the source.
 * Only an owned roster has variants: a variant joins the original's group and is numbered
 * after the group's base; a copy of an automatically named roster is named automatically.
 * A reviewed conversion's setup replaces the copied one.
 */
export async function copySavedRoster(userId: string, id: string, variant: boolean, setup?: z.infer<typeof saveRosterSchema>) {
  const instance = app()
  const access = await instance.service.rosterService.rosterAccess(id, userId)
  if (!access || (variant && !access.editable)) return null
  const { roster } = access
  const { rosterVisibility } = await instance.repository.playerDefaults(userId)
  const data: z.infer<typeof saveRosterSchema> = {
    name: variant
      ? await variantNameFor(userId, roster)
      : roster.automaticName
        ? ''
        : `Copy of ${roster.name}`.slice(0, ROSTER_NAME_MAX_LENGTH),
    catalogueId: roster.catalogueId,
    detachmentIds: roster.detachmentIds,
    disposition: roster.disposition,
    borrowedDetachmentId: roster.borrowedDetachmentId,
    limit: roster.limit,
    pointsBudget: roster.pointsBudget,
    // A copy keeps, as its own, the translations its reader was served.
    picks: roster.picks.map(withHeldVs),
    waivedRules: roster.waivedRules,
    optionalRules: roster.optionalRules,
    prep: roster.prep,
    visibility: rosterVisibility,
    source: roster.source,
    printedDefaults: true,
  }
  // A copy takes the IDs a save of the same list stores (`parseRoster`), a folded rules version's book included: a
  // source the rewrite skipped can still hold that book, which the save schema refuses. A reviewed setup replaces every
  // field that holds an ID and reads as any other save does, so one reviewed on a rules version folded since is refused
  // and reviewed again rather than saved on the version it folded into.
  const saved = setup ? sentRosterIds({ ...data, ...convertedSetup(setup) }) : currentRosterIds(data)
  return { ...(await saveOwnedRoster(userId, saved, variant ? roster.id : null, variant ? null : roster.id)), data: saved }
}

async function variantNameFor(userId: string, roster: { id: string; name: string; automaticName: boolean; baseRosterId: string | null }) {
  const group = await app().service.rosterService.rosterGroup(userId, roster)
  const base = group.find((saved) => saved.id === (roster.baseRosterId ?? roster.id)) ?? roster
  return base.automaticName
    ? ''
    : variantName(
        base.name,
        group.map((saved) => saved.name),
      )
}
