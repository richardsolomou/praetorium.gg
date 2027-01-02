import type { Roster } from '../core/battle'
import { fieldedPicks } from '../core/printedDefaults'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import { STRATAGEM_RULES_PER_UNIT_MAX } from '../core/battleStratagems'
import { uniqueBy } from '../core/collections'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { heldRecordsOf, withFrozenCpGains } from './abilityCpGains'
import type { LoadedCatalogue } from './catalogueIndex'
import { withFrozenChoiceLimits } from './choiceLimits'

/** Online and offline fielding read each pick's held records once. */
export function withFrozenBattleRules<T extends Roster>(roster: T, loaded: LoadedCatalogue): T {
  let records: ReturnType<typeof heldRecordsOf> | undefined
  const recordsOf: typeof heldRecordsOf = (...read) => (records ??= heldRecordsOf(...read))
  const withChoices = withFrozenChoiceLimits(withFrozenCpGains(roster, loaded, recordsOf), loaded, recordsOf)
  return withFrozenStratagemRules(withChoices, loaded, recordsOf)
}

function withFrozenStratagemRules<T extends Roster>(roster: T, loaded: LoadedCatalogue, recordsOf: typeof heldRecordsOf): T {
  const built = roster.built
  if (!built) return roster
  const units = built.units.map(({ stratagemRules: _sent, ...unit }) => unit)
  const unfrozen = { ...roster, built: { ...built, units } }
  const facts = loaded.vsRoster?.facts
  const picks = fieldedPicks(built)
  if (!facts || !picks?.length) return unfrozen
  try {
    const current = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
    const list = { catalogueId: current.catalogueId, detachmentIds: current.detachmentIds, picks: current.picks ?? [] }
    const { held, placed } = recordsOf(loaded, list)
    if (placed.length !== units.length) return unfrozen
    // Frozen unit keys follow the built list in order. Never give a rule to the next unit when a pick stopped building.
    if (
      placed.some(
        ({ pickIndex }, at) => units[at]?.entryId !== picks[pickIndex]?.entryId && units[at]?.entryId !== list.picks[pickIndex]?.entryId,
      )
    )
      return unfrozen
    const armed = units.map((unit, at) => {
      const records = uniqueBy(held.get(placed[at]!.pickIndex) ?? [], ({ record }) => record)
      const stratagemRules = records.flatMap(({ record, name }) => {
        const ability = name.slice(0, ROSTER_NAME_MAX_LENGTH).trim()
        return ability ? (facts[record]?.coreStratagemUses ?? []).map((rule) => ({ ...rule, record, ability })) : []
      })
      return stratagemRules.length ? { ...unit, stratagemRules: stratagemRules.slice(0, STRATAGEM_RULES_PER_UNIT_MAX) } : unit
    })
    return { ...roster, built: { ...built, units: armed } }
  } catch (error) {
    console.error({ event: 'stratagem_rules_freeze_failed', catalogueId: built.catalogueId, error })
    return unfrozen
  }
}
