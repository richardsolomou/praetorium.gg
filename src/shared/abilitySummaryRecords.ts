import { uniqueBy } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { unitAbilitySlug } from '../core/summaryMarkdown'
import { vsDataAbilityIdOf } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { grantedArmyRuleOf } from './datasheetDescriptions'
import { vsDetachmentRecord } from './detachmentRecords'
import type { LoadedRules } from './rules'
import { vsUnitIdOf } from './vsDataBuild'

type HeldAbility = { id: string; name: string; kind: string; vsDataId?: string }

/**
 * The VS Data ability record a list's copy of a datasheet ability reads its summary by: the one its datasheet holds, the
 * one VS Data froze for its profile on that datasheet, the record of the datasheet's own unit its profile stands for, the
 * army rule a rule grants it as, or the Detachment's record of an Upgrade. A profile's alias to another unit's record is
 * shared across books, as an Imperial Titan's profile a chaos book's Titan prints, so it names none here. An Upgrade is
 * the one record of its name as VS Data spells it (`unitAbilitySlug`), as "Furious Assault (Upgrade)", across the
 * Detachments the list buys.
 */
export function abilitySummaryRecords(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  list: { catalogueId: string; detachmentIds: readonly string[] },
) {
  const aliases = loaded.vsRoster?.abilities?.records
  const enhancementRecords = list.detachmentIds.flatMap((id) => vsDetachmentRecord(loaded, rules, id)?.enhancements ?? [])
  const upgradeOf = (ability: HeldAbility) => {
    if (ability.kind !== 'upgrade') return undefined
    const slug = unitAbilitySlug(ability.name)
    const named = uniqueBy(
      enhancementRecords.filter((record) => unitAbilitySlug(record.name) === slug),
      (record) => record.id,
    )
    return named.length === 1 ? named[0]!.id : undefined
  }
  return (ability: HeldAbility, pick: Pick<RosterPick, 'entryId' | 'catalogueId'>): string | undefined => {
    const record = ability.vsDataId ? `ability:${ability.vsDataId}` : aliases?.bySheet[`${pick.entryId}/${ability.id}`]
    if (record !== undefined) return record?.startsWith('ability:') ? record.slice('ability:'.length) : undefined
    const catalogueId = pick.catalogueId ?? list.catalogueId
    const unit = vsUnitIdOf(loaded, catalogueId, pick.entryId)
    const profile = vsDataAbilityIdOf(loaded, catalogueId, pick.entryId, ability.id)
    return unit && profile?.startsWith(`${unit}.`) ? profile : (grantedArmyRuleOf(loaded, catalogueId, ability) ?? upgradeOf(ability))
  }
}
