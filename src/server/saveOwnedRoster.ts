import type { z } from 'zod'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import type { RosterPick } from '../core/roster'
import type { RosterSession } from '../core/rosterRevisions'
import { variantName } from '../core/rosterVariants'
import type { RosterVisibility } from '../core/savedRoster'
import { revisionAsList } from './rosterHistory'
import { VERSION_CHANGED_MESSAGE, rosterVersionKey } from './rosterVersionKey'
import type { rosterFromRow } from './rosterPersistence'
import { app } from './app'
import { calculateRosterTotals } from '../shared/pricing'
import type { saveRosterSchema } from '../contracts/schemas'
import { convertedSetup } from '../core/rosterSetup'
import { withHeldVs } from '../core/savedPicks'
import { currentRosterIds, sentRosterIds } from '../core/retiredCatalogueIds'

export async function saveOwnedRoster(
  userId: string,
  data: z.infer<typeof saveRosterSchema> & {
    expectedUpdatedAt?: number
    session?: RosterSession | null
    expectedRevision?: string | null
    records?: readonly RosterPick[]
  },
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

type CopiedList = Pick<
  ReturnType<typeof rosterFromRow>,
  | 'catalogueId'
  | 'detachmentIds'
  | 'disposition'
  | 'borrowedDetachmentId'
  | 'limit'
  | 'pointsBudget'
  | 'picks'
  | 'waivedRules'
  | 'optionalRules'
  | 'prep'
  | 'source'
>

/**
 * Saved at `visibility`, else the player's default, keeping as its own the translations its reader was served; a variant
 * joins `from`'s group, any other copy records it was made from `from`.
 */
async function savedCopy(
  userId: string,
  roster: CopiedList,
  copy: { name: string; from: string; variant?: boolean; setup?: z.infer<typeof saveRosterSchema> },
  records?: readonly RosterPick[],
  visibility?: RosterVisibility,
) {
  const rosterVisibility = visibility ?? (await app().repository.playerDefaults(userId)).rosterVisibility
  const data: z.infer<typeof saveRosterSchema> = {
    name: copy.name,
    catalogueId: roster.catalogueId,
    detachmentIds: roster.detachmentIds,
    disposition: roster.disposition,
    borrowedDetachmentId: roster.borrowedDetachmentId,
    limit: roster.limit,
    pointsBudget: roster.pointsBudget,
    picks: roster.picks.map(withHeldVs),
    waivedRules: roster.waivedRules,
    optionalRules: roster.optionalRules,
    prep: roster.prep,
    visibility: rosterVisibility,
    source: roster.source,
    printedDefaults: true,
  }
  // A copy takes the IDs a save would store, since a source the rewrite skipped can still hold a folded book the save
  // schema refuses; a reviewed setup reads as any other save, so one reviewed on a version folded since is refused and
  // reviewed again.
  const saved = copy.setup ? sentRosterIds({ ...data, ...convertedSetup(copy.setup) }) : currentRosterIds(data)
  const { from, variant } = copy
  return { ...(await saveOwnedRoster(userId, { ...saved, records }, variant ? from : null, variant ? null : from)), data: saved }
}

/**
 * Everything as this player reads it, at their default visibility; only an owned roster has variants, so only its copy
 * can join the group, and a copy of an automatically named roster is named automatically.
 */
export async function copySavedRoster(userId: string, id: string, variant: boolean, setup?: z.infer<typeof saveRosterSchema>) {
  const access = await app().service.rosterService.rosterAccess(id, userId)
  if (!access || (variant && !access.editable)) return null
  const { roster } = access
  const name = variant
    ? await variantNameFor(userId, roster)
    : roster.automaticName
      ? ''
      : `Copy of ${roster.name}`.slice(0, ROSTER_NAME_MAX_LENGTH)
  return savedCopy(userId, roster, { name, from: roster.id, variant, setup })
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

/**
 * A list of its own from one of the owner's versions, never a variant, even from a variant's version; `name` is the one
 * the player gave it, else the list's. An approval pins the visibility it showed and what the version held then
 * (`versionKey`), so the copy is made as approved or not at all.
 */
export async function copyRosterRevision(
  userId: string,
  revisionId: string,
  name?: string,
  approved: { visibility?: RosterVisibility; versionKey?: string } = {},
) {
  const found = await revisionAsList(userId, revisionId)
  if (!found) return null
  if (approved.versionKey !== undefined && rosterVersionKey(found.revision.content) !== approved.versionKey)
    throw new Response(VERSION_CHANGED_MESSAGE, { status: 409 })
  const { list } = found
  const named = name || (list.automaticName ? '' : `Copy of ${found.rosterName}`)
  // The list it came from may no longer hold a unit the version did, so the version's own records go with it. The list is
  // built from the content checked above, so the copy holds what was approved.
  return savedCopy(userId, list, { name: named.slice(0, ROSTER_NAME_MAX_LENGTH), from: list.id }, list.picks, approved.visibility)
}
