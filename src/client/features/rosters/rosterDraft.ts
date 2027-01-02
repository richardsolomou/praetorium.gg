import type { Secondary } from '../../../core/battle'
import type { FormatRuleId, OptionalRuleId } from '../../../core/battleFormat'
import type { Stratagem } from '../../../core/battleStratagems'
import type { RosterPick } from '../../../core/roster'
import type { RosterSource, RosterVisibility } from '../../../core/savedRoster'
import { withoutUnitNotes } from '../../../core/unitNotes'
import { savedRosterPriceInput } from '../../../shared/rosterPriceInput'
import type { exportRoster, saveRoster } from '../../functions'
import { annotatedPicks } from './rosterPicks'
import type { RosterSetup } from './RosterSetupDialog'

/** A list exactly as the builder's autosave sends it. */
export type RosterDraft = Parameters<typeof saveRoster>[0]['data']

type SavedRoster = {
  id: string
  name: string
  automaticName?: boolean
  catalogueId: string
  detachmentIds: string[]
  disposition: string | null
  limit: number
  pointsBudget?: number | null
  picks: readonly RosterPick[]
  waivedRules?: FormatRuleId[]
  optionalRules?: OptionalRuleId[]
  borrowedDetachmentId?: string | null
  visibility?: RosterVisibility
  /** Absent from a copy an older app left, whose save then leaves the stored choice. */
  startingPlanShown?: boolean | null
  source: RosterSource
}

type SavedPrep = {
  stratagems: Stratagem[]
  secondaries: Secondary[]
  remindersEnabled?: boolean
}

export const NO_PREP: SavedPrep = { stratagems: [], secondaries: [], remindersEnabled: true }

/** A list that never said who sees its plan hides it, as one that says so does. */
export const draftKey = ({ startingPlanShown, ...draft }: RosterDraft) => JSON.stringify([draft, startingPlanShown === true])

/**
 * What a save sends: who sees the plan only where it differs from `was`, the roster it was edited from. A page or review left open would
 * otherwise turn back on what its owner has since turned off elsewhere.
 */
export const editedDraft = (draft: RosterDraft, was: Pick<RosterDraft, 'startingPlanShown'>): RosterDraft =>
  (draft.startingPlanShown === true) === (was.startingPlanShown === true) ? { ...draft, startingPlanShown: undefined } : draft

/**
 * The autosave compares against this, so opening a list is not an edit: saving it unchanged would move `updatedAt`,
 * which data updates are measured from.
 */
export function savedDraft(roster: SavedRoster, prep: SavedPrep): RosterDraft {
  return rosterDraftOf(rosterSetupOf(roster), {
    id: roster.id,
    picks: annotatedPicks(roster.picks),
    prep: { stratagems: prep.stratagems, secondaries: prep.secondaries, remindersEnabled: prep.remindersEnabled ?? true },
    source: roster.source,
  })
}

/** A list's setup as the setup dialog edits it, where a name the list was given automatically reads as none. */
export const rosterSetupOf = (roster: Omit<SavedRoster, 'id' | 'picks' | 'source'>): RosterSetup => ({
  name: roster.automaticName ? '' : roster.name,
  catalogueId: roster.catalogueId,
  detachmentIds: roster.detachmentIds,
  disposition: roster.disposition,
  limit: roster.limit,
  pointsBudget: roster.pointsBudget ?? null,
  waivedRules: roster.waivedRules ?? [],
  optionalRules: roster.optionalRules ?? [],
  borrowedDetachmentId: roster.borrowedDetachmentId ?? null,
  visibility: roster.visibility ?? 'private',
  startingPlanShown: roster.startingPlanShown ?? undefined,
})

/** A setup with the rest of a save, in the key order `draftKey` compares. */
export const rosterDraftOf = (
  setup: RosterSetup,
  list: { id?: string; picks: RosterDraft['picks']; prep: RosterDraft['prep']; source: RosterSource },
): RosterDraft => ({
  id: list.id,
  name: setup.name.trim(),
  catalogueId: setup.catalogueId,
  detachmentIds: setup.detachmentIds,
  disposition: setup.disposition,
  limit: setup.limit,
  pointsBudget: setup.pointsBudget,
  picks: list.picks,
  prep: list.prep,
  waivedRules: setup.waivedRules,
  optionalRules: setup.optionalRules,
  borrowedDetachmentId: setup.borrowedDetachmentId,
  visibility: setup.visibility,
  startingPlanShown: setup.startingPlanShown,
  source: list.source,
})

type ExportedRoster = Pick<
  SavedRoster,
  'catalogueId' | 'detachmentIds' | 'disposition' | 'limit' | 'pointsBudget' | 'picks' | 'optionalRules' | 'borrowedDetachmentId'
> & {
  waivedRules?: FormatRuleId[]
  startingPlanShown?: boolean | null
}

export const exportInput = (roster: ExportedRoster, name: string): Parameters<typeof exportRoster>[0]['data'] => ({
  ...savedRosterPriceInput({ ...roster, picks: withoutUnitNotes(roster.picks) }),
  name,
  pointsBudget: roster.pointsBudget,
  startingPlanShown: roster.startingPlanShown === true,
})
