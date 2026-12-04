import type { Roster } from '../core/battle'
import { catalogueEditionId } from '../core/catalogueEdition'
import { frozenReminders, rosterSnapshot } from '../core/rosterSnapshot'
import { rosterWithoutUnitNotes } from '../core/unitNotes'
import type { AbilityReminder } from '../core/reminders'
import { fieldingReminders } from '../shared/reminderAbilities'
import { ROSTER_NOT_USABLE } from '../core/rosterUse'
import { app } from './app'
import { requireCatalogue } from './requireCatalogue'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { frozenCombatIn } from '../shared/frozenCombat'
import type { LoadedRules } from '../shared/rules'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { servedVsDataUnits } from './servedVsData'
import { calculateRosterPrice, savedRosterPriceInput } from '../shared/pricing'

import { rosterProblems } from '../core/rosterLegality'

/**
 * A battle may field a roster a friend lent; a sealed event entry is sealed from the entrant's own rosters, without alerts,
 * which its battles field as they stand. A referee fielding one of their lists `for` a player freezes that player's
 * alerts onto it and leaves the list's notes out, since both are owner-only and the seat is the player's.
 */
export async function rosterForUse(userId: string, rosterId: string, options: { lent?: boolean; sealing?: boolean; for?: string } = {}) {
  const usable = await app().service.rosterService.usableRoster(userId, rosterId)
  if (!usable || (usable.lentBy && !options.lent)) {
    throw new Response(options.lent ? 'this roster is not yours or lent to you' : 'you do not own this roster', { status: 403 })
  }
  const { roster: saved, lentBy } = usable
  // The player fielding a list brings their own alerts, a borrowed list included.
  const settings = options.sealing ? [] : await app().repository.abilityRemindersByUser(options.for ?? userId)
  const frozen = await frozenRoster(saved, settings, options)
  return { saved, snapshot: { ...(options.for ? rosterWithoutUnitNotes(frozen) : frozen), ...(lentBy ? { lentBy } : {}) } }
}

type UsableRoster = Parameters<typeof rosterSnapshot>[0] &
  Parameters<typeof savedRosterPriceInput>[0] &
  Parameters<typeof rosterProblems>[1]

/**
 * A list priced, checked, and frozen the way a battle fields it, whoever holds it, with its player's alerts. A sealed
 * list's points answer to its event instead, where allies who share points may spend past their own saved total.
 */
async function frozenRoster(saved: UsableRoster, settings: readonly AbilityReminder[], options: { sealing?: boolean } = {}) {
  const catalogue = await requireCatalogue(saved.catalogueId)
  const rules = await app().rulesFor(saved.catalogueId)
  if (!rules) throw new Response('army rules data is not available', { status: 409 })
  const priced = calculateRosterPrice(savedRosterPriceInput(saved), catalogue, rules)
  if (!priced) throw new Response('army data is not available', { status: 409 })
  const problem = rosterProblems(priced, saved).find(({ kind }) => !options.sealing || kind !== 'over-limit')
  if (problem) throw new Response(`${ROSTER_NOT_USABLE}: ${problem.message}`, { status: 409 })
  const details = unitBattleDetailsIn(
    catalogue,
    saved.catalogueId,
    saved.picks.map((pick) => pick.entryId),
  )
  const snapshot = rosterSnapshot(
    { ...saved, reminders: fieldingReminders(catalogue, rules, saved, priced.units, settings) },
    priced,
    details,
  )
  // A sealed list is shown as sealed, so it takes its freeze only when a battle fields it (`fieldedSealedList`).
  return options.sealing ? snapshot : withFrozenCombat(snapshot, catalogue, rules)
}

/**
 * A fielded list with what the simulator reads of its units frozen into it (`frozenCombatIn`), with VS Data's saves as the
 * simulator's read joins them, so its battle reads them as fielded once the catalogue moves on.
 */
export async function withFrozenCombat<T extends Roster>(snapshot: T, catalogue: LoadedCatalogue, rules: LoadedRules | null): Promise<T> {
  const built = snapshot.built
  if (!built?.picks?.length) return snapshot
  // The simulator's battle read falls back on the catalogue, so a list the freeze can't project still fields.
  try {
    const units = await servedVsDataUnits(built.catalogueId)
    const roster = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks: built.picks })
    const frozenCombat = frozenCombatIn(
      catalogue,
      rules,
      { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: roster.picks ?? [] },
      (combatant) => withVsDataSaves(combatant, units),
    )
    return { ...snapshot, frozenCombat }
  } catch (error) {
    console.error({ event: 'combat_freeze_failed', catalogueId: built.catalogueId, error })
    return snapshot
  }
}

/** Whether a list's catalogue ID names a rules version the snapshot no longer holds. */
export const unheldRulesVersion = async (catalogueId: string) =>
  Boolean(catalogueEditionId(catalogueId)) && !(await app().catalogueFor(catalogueId))

/**
 * A sealed list as a battle fields it: with its player's alerts, and with the model lines a list sealed before
 * units were split into them lacks. A list the catalogue no longer prices into its sealed units gains neither.
 */
export async function fieldedSealedList(roster: Roster, userId: string): Promise<Roster> {
  // An older sealed list carries the alerts it was sealed with, which never field.
  const { reminders: _sealed, ...list } = roster
  const built = roster.built
  if (!built?.picks) return list
  const { catalogueId } = built
  const [catalogue, rules, settings] = await Promise.all([
    app().catalogueFor(catalogueId),
    app().rulesFor(catalogueId),
    app().repository.abilityRemindersByUser(userId),
  ])
  if (!catalogue || !rules) return list
  const fielded = await withFrozenCombat(list, catalogue, rules)
  const saved = {
    catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    disposition: built.disposition,
    limit: built.limit,
    picks: built.picks,
    waivedRules: built.waivedRules ?? [],
  }
  const priced = calculateRosterPrice(savedRosterPriceInput(saved), catalogue, rules)
  if (!priced || priced.units.map((unit) => unit.entryId).join() !== built.units.map((unit) => unit.entryId).join()) return fielded
  const units = built.units.map((unit, index) => {
    const { modelLines: lines, wounds } = priced.units[index] ?? {}
    // Lines read off a sheet whose wounds the list was not sealed with would disagree with the wounds it froze.
    const sealedWounds = wounds === undefined || wounds === unit.wounds
    return unit.modelLines || !lines || !sealedWounds || lines.reduce((total, line) => total + line.models, 0) !== unit.models
      ? unit
      : { ...unit, modelLines: lines.map((line) => ({ ...line, wargear: line.wargear.map((piece) => ({ ...piece })) })) }
  })
  return {
    ...fielded,
    built: { ...built, units },
    ...(settings.length
      ? { reminders: frozenReminders(fieldingReminders(catalogue, rules, saved, priced.units, settings), priced.units) }
      : {}),
  }
}
