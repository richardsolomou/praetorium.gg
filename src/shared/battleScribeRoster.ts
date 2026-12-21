import { type CatalogueIndex, type Definition, type Profile as CatalogueProfile, resolve } from '../core/catalogue'
import { fieldedCount, fieldedPerStored } from '../core/collective'
import { abilityRecordKey, type Datasheet, type DatasheetCharacteristicKind } from '../core/datasheet'
import { datasheetCharacteristicKindOf } from '../core/datasheetStructure'
import type { Selection } from '../core/evaluate'
import type { RosterPick } from '../core/roster'
import { textNickname } from '../core/textRoster'
import { selectedDatasheetIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { describeDatasheetAbilities, grantedArmyRuleOf } from './datasheetDescriptions'
import { bookNameIn } from './factionNames'
import { placedUnits, rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'
import { rosterLoadoutDatasheets, savedPickRead } from './rosterReads'
import { vsDataUnitXml } from './vsDataBattleScribeRoster'
import { vsDefinitionsOf, vsListOf } from './vsDataBuild'
import { isVsOnlyEntry } from './vsDataPoints'
import type { LoadedRules } from './rules'
import {
  abilitiesXml,
  categoriesXml,
  costXml,
  describedOrder,
  profileXml,
  type RosterAbility,
  type RosterFileDescription,
  rosterXml,
  selectionXml,
} from './battleScribeXml'

/**
 * A list as the BattleScribe `.ros` XML that New Recruit writes and Yellowscribe reads into Tabletop Simulator: each
 * unit built as a VS Data pick from VS Data (`vsDataUnitXml`), with or without a catalogue tree; while a tree is served,
 * any other as the catalogue built it, with its keywords as categories, its model and weapon profiles as the builder
 * evaluates them, and its abilities. A unit neither builds is left out, and `battleScribeRosterFile` names it.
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
  const { index } = loaded
  const roster = { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, picks: data.units }
  const prepared = rosterDatasheetSelections(loaded, roster)
  // A pick built as a VS Data pick is written from VS Data, with or without a catalogue tree; any other from the
  // catalogue's tree of it while one is served. A unit only VS Data defines stands in the roster by its own ID, which no
  // tree selection answers, so it is written from VS Data alone.
  const placed = new Set(
    placedUnits(prepared.unitSelections).flatMap((unit) =>
      isVsOnlyEntry(data.units[unit.pickIndex]?.entryId ?? '') ? [] : [unit.pickIndex],
    ),
  )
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
    // A VS pick is written from VS Data with the abilities its sheet in the list shows (`rosterLoadoutDatasheets`), read
    // from its VS unit rather than its catalogue tree; it is written without abilities rather than left out where no sheet
    // describes it.
    const picked = vsUnits.get(unit.key)
    if (picked && definitions) {
      const read = savedPickRead({ catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, picks: data.units }, unit.key)
      const own = read && rosterLoadoutDatasheets(loaded, read, rules, ownBookRoster(read)).selected
      const abilities = own ? [...own.abilities, ...(own.enhancements ?? [])] : []
      const xml = vsDataUnitXml({ picked, entryId: pick.entryId, points: unit.points, nickname, abilities }, vsRoster, definitions)
      if (xml) {
        described(catalogueId, pick.entryId, abilities)
        return xml
      }
    }
    const context = placed.has(unit.key) ? rosterDatasheetContext(loaded, { ...roster, pickIndex: unit.key }, prepared) : null
    const sheet =
      context && describeDatasheetAbilities(loaded, catalogueId, selectedDatasheetIn(loaded, catalogueId, pick.entryId, context), rules)
    const selection = context?.selections[context.unitSelectionIndex]
    if (!sheet || !selection) return null
    described(catalogueId, selection.id, [...sheet.abilities, ...(sheet.enhancements ?? [])])
    return unitXml(selection, sheet, unit.points, nickname, index)
  }
  // The pick index of each priced unit the file can't write, as a catalogue pick with no catalogue tree.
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

type Profile = Datasheet['profiles'][number]

/** The characteristic names BattleScribe's 40k data prints, which tools reading `.ros` match exactly. */
const CHARACTERISTIC: Partial<Record<DatasheetCharacteristicKind, string>> = {
  movement: 'M',
  toughness: 'T',
  save: 'SV',
  wounds: 'W',
  leadership: 'LD',
  'objective-control': 'OC',
  'invulnerable-save': 'InSv',
  range: 'Range',
  attacks: 'A',
  'ballistic-skill': 'BS',
  'weapon-skill': 'WS',
  strength: 'S',
  'armour-penetration': 'AP',
  damage: 'D',
  keywords: 'Keywords',
}
const PRINTED_TYPES = new Set(['Unit', 'Ranged Weapons', 'Melee Weapons'])

function unitXml(selection: Selection, sheet: Datasheet, points: number, nickname: string | undefined, index: CatalogueIndex) {
  const shown = sheet.profiles.filter((profile) => PRINTED_TYPES.has(profile.type))
  const printed = new Map(shown.map((profile) => [profile.id, profile]))
  const printedByName = new Map(shown.map((profile) => [profileKey(profile.type, profile.name), profile]))
  const placed = new Set<string>()
  // What a choice carries comes from the evaluated sheet, so a stat a rule changes is printed changed. The sheet keeps one
  // of several identical profiles, as two Tomb Crawler options' twin gauss reapers, so another's is found by its name;
  // it also leaves out some a second kind of model carries, as a Cyber-mastiff's bite, which print as the catalogue has them.
  const profilesOf = (definition: Definition) =>
    profilesIn(definition, index).flatMap((raw) => {
      const profile =
        printed.get(raw.id) ??
        (raw.name && raw.typeName ? printedByName.get(profileKey(raw.typeName, raw.name)) : undefined) ??
        unevaluated(raw)
      if (!profile) return []
      placed.add(profile.id)
      return [statProfileXml(profile)]
    })
  // BattleScribe numbers a choice by the unit's total and writes no groups, so a group's choices sit under its holder.
  const children = (node: Selection, carried: number, perStored: number): string[] => {
    const holder = index.definitions.get(node.id)
    return (node.selections ?? []).flatMap((child) => {
      const definition = index.definitions.get(child.id)
      const stored = child.count ?? 1
      const count = fieldedCount(definition, holder, index, stored, carried, perStored)
      const within = fieldedPerStored(definition, index, stored, count, perStored)
      const type = definition && resolve(definition, index).type
      if (!definition || !type) return children(child, count, within)
      if (count < 1) return []
      return [
        selectionXml(
          { entryId: child.id, name: nameIn(definition, index, child.id), number: count, type },
          profilesOf(definition),
          [],
          children(child, count, within),
        ),
      ]
    })
  }
  const root = index.definitions.get(selection.id)!
  const own = profilesOf(root)
  const nested = children(selection, 1, 1)
  // A statline no model choice carries, such as the one most squads keep on the unit, is the unit's.
  const unplaced = [...printed.values()].filter((profile) => profile.type === 'Unit' && !placed.has(profile.id)).map(statProfileXml)
  const { profiles: described, rules } = abilitiesXml([...sheet.abilities, ...(sheet.enhancements ?? [])])
  return selectionXml(
    {
      entryId: selection.id,
      name: nameIn(root, index, selection.id),
      number: 1,
      type: resolve(root, index).type ?? 'unit',
      customName: nickname,
    },
    [...unplaced, ...own, ...described],
    [rules, categoriesXml(sheet.keywords), costXml(points)],
    nested,
  )
}

const nameIn = (definition: Definition, index: CatalogueIndex, entryId: string) =>
  resolve(definition, index).name ?? definition.name ?? entryId

function statProfileXml(profile: Profile) {
  const values = profile.values.map((value) => ({
    name: CHARACTERISTIC[datasheetCharacteristicKindOf(value)] ?? value.name,
    value: value.value,
  }))
  // BattleScribe writes a weapon without keywords as "-", and readers expect the characteristic to be there.
  if (profile.type !== 'Unit' && !values.some((value) => value.name === 'Keywords')) values.push({ name: 'Keywords', value: '-' })
  return profileXml(profile.id, profile.name, profile.type, values)
}

const profileKey = (type: string, name: string) => `${type}\0${name.toLowerCase()}`

/** A catalogue profile as it stands before any rule changes it, for one the evaluated sheet does not print. */
function unevaluated(profile: CatalogueProfile): Profile | undefined {
  if (!profile.name || !profile.typeName || !PRINTED_TYPES.has(profile.typeName) || profile.hidden || !profile.characteristics)
    return undefined
  const values = profile.characteristics.flatMap((value) => (value.name && value.$text ? [{ name: value.name, value: value.$text }] : []))
  return { id: profile.id, name: profile.name, type: profile.typeName, values }
}

/** The profiles an entry and the link to it write or link, which BattleScribe hangs off the selection. */
function profilesIn(definition: Definition, index: CatalogueIndex) {
  const profiles = new Map<string, CatalogueProfile>()
  for (const holder of new Set([definition, resolve(definition, index)])) {
    for (const group of [holder, ...(holder.infoGroups ?? [])]) {
      for (const profile of group.profiles ?? []) profiles.set(profile.id, profile)
      for (const link of group.infoLinks ?? []) {
        const linked = link.type === 'profile' ? index.shared.get(link.targetId) : undefined
        if (link.type === 'profile') profiles.set(link.targetId, linked && 'typeName' in linked ? linked : { id: link.targetId })
      }
    }
  }
  return [...profiles.values()]
}
