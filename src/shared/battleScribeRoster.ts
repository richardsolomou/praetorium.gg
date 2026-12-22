import { abilityRecordKey } from '../core/datasheet'
import type { RosterPick } from '../core/roster'
import { textNickname } from '../core/textRoster'
import type { LoadedCatalogue } from './catalogueIndex'
import { grantedArmyRuleOf } from './datasheetDescriptions'
import { bookNameIn } from './factionNames'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { rosterLoadoutDatasheets, savedPickRead } from './rosterReads'
import { vsDataUnitXml } from './vsDataBattleScribeRoster'
import { vsDefinitionsOf, vsListOf } from './vsDataBuild'
import type { LoadedRules } from './rules'
import { describedOrder, type RosterAbility, type RosterFileDescription, rosterXml } from './battleScribeXml'

/**
 * A list as the BattleScribe `.ros` XML that New Recruit writes and Yellowscribe reads into Tabletop Simulator: each
 * unit built as a VS Data pick from VS Data (`vsDataUnitXml`). A unit VS Data doesn't build is left out, and
 * `battleScribeRosterFile` names it.
 *
 * Ability descriptions stay text tokens, so the file carries no rules text; the browser swaps each for its VS Data
 * summary before saving it, by the record `battleScribeRosterFile` names for it at the same place in the file's order.
 */
export const battleScribeRoster = (...args: Parameters<typeof battleScribeRosterFile>) => battleScribeRosterFile(...args).xml

/** `battleScribeRoster`'s XML, with the record each description in it stands for, in the order the file writes them. */
export function battleScribeRosterFile(
  data: { name: string; catalogueId: string; detachmentIds: string[]; units: RosterPick[] },
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  priced: { points: number; units: readonly { key: number; points: number }[] },
) {
  const roster = { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, picks: data.units }
  const prepared = rosterDatasheetSelections(loaded, roster)
  const vsUnits = new Map(
    priced.units.flatMap((unit) => {
      const vs = prepared.vsUnits[unit.key]
      return vs ? [[unit.key, vs.unit] as const] : []
    }),
  )
  const definitions = vsUnits.size ? vsDefinitionsOf(loaded) : null
  const list = vsListOf(loaded, data.catalogueId, data.detachmentIds)
  const vsRoster = { ...list, faction: list.faction ?? '', units: [...vsUnits.values()] }
  const descriptions: RosterFileDescription[] = []
  // Each unit written adds the records of its descriptions in the order its XML writes them.
  const described = (catalogueId: string, owner: string, abilities: readonly RosterAbility[]) => {
    for (const ability of describedOrder(abilities)) {
      const record = abilityRecordKey(ability)
      const vsDataId = ability.vsDataId ?? grantedArmyRuleOf(loaded, catalogueId, ability)
      descriptions.push({
        catalogueId,
        owner,
        id: ability.id,
        name: ability.name,
        ...(vsDataId ? { vsDataId } : {}),
        ...(record ? { record } : {}),
        ...(ability.condition ? { condition: ability.condition } : {}),
      })
    }
  }
  // The list read with each pick in its own book, once per book a VS pick is read with, as each VS pick's sheet reads it.
  const ownBookRosters = new Map<string, ReturnType<typeof rosterDatasheetSelections>>()
  const ownBookRoster = (read: NonNullable<ReturnType<typeof savedPickRead>>) => {
    const known = ownBookRosters.get(read.catalogueId)
    if (known) return known
    const built = rosterDatasheetSelections(loaded, read, { picksInOwnBook: true })
    ownBookRosters.set(read.catalogueId, built)
    return built
  }
  const unitXmlOf = (unit: (typeof priced.units)[number]) => {
    const pick = data.units[unit.key]
    if (!pick) return null
    const catalogueId = pick.catalogueId ?? data.catalogueId
    const nickname = textNickname(pick.nickname ?? '')
    // A VS pick is written from VS Data with the abilities its sheet in the list shows (`rosterLoadoutDatasheets`); it is
    // written without abilities rather than left out where no sheet describes it.
    const picked = vsUnits.get(unit.key)
    if (!picked || !definitions) return null
    const read = savedPickRead({ catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, picks: data.units }, unit.key)
    const own = read && rosterLoadoutDatasheets(loaded, read, rules, ownBookRoster(read)).selected
    const abilities = own ? [...own.abilities, ...(own.enhancements ?? [])] : []
    const xml = vsDataUnitXml({ picked, entryId: pick.entryId, points: unit.points, nickname, abilities }, vsRoster, definitions)
    if (xml) described(catalogueId, pick.entryId, abilities)
    return xml
  }
  // The pick index of each priced unit the file can't write, as a pick VS Data doesn't build.
  const leftOut: number[] = []
  const units = priced.units.flatMap((unit) => {
    const xml = unitXmlOf(unit)
    if (!xml) leftOut.push(unit.key)
    return xml ? [xml] : []
  })
  const xml = rosterXml({
    name: data.name,
    catalogueId: data.catalogueId,
    catalogueName: bookNameIn(loaded, data.catalogueId) ?? '',
    points: priced.points,
    units,
  })
  return { xml, descriptions, leftOut }
}

