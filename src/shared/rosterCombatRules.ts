import { vsDataRecordOfBsdata } from './vsData'
import { joinsArmyByRule, vsArmyRules, vsDetachmentRecord, vsDetachmentStratagems, vsPrintedArmyRules } from './detachmentRecords'
import { alliedSource, outsideArmyFaction, vsOnlyUnitOf, vsUnitName } from './vsDataOffers'
import { foughtList, type FoughtList } from './rosterDetachments'
import { attachmentErrors } from '../core/attach'
import { feelNoPainRoll } from '../core/combatProfiles'
import { uniqueBy } from '../core/collections'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { attachedUnit, attachmentHost } from '../core/attachedUnits'
import { hasTextTokens } from '../core/sourceText'
import { readText, type TextFacts } from '../core/textFacts'
import { recoveryIn, type CombatRecovery, type RecoveryReading } from '../core/combatRecovery'
import { heldRecordCombat } from './vsDataEffects'
import { abilityRecordFacts, vsHeldRuleFactsOf, vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'
import { actsOutsideCombat, recordedPhases, UNREAD_COMBAT, withUnreadPlacements } from './vsDataEffects'
import { COMBAT_PHASES } from '../core/combat'
import { titleCaseAbility } from './catalogueAbilityGrants'
import { abilityGrantsIn, allowancesIn, combatFactsIn, offeredOptionsOf } from './textFacts'
import { recordedCombatText, type CombatFacts } from '../core/combatReading'
import {
  type CombatRule,
  type CombatRuleJudge,
  combatRuleChoices,
  combatRuleProjected,
  combatTargetAdmits,
  judgedCombatRule,
  woundsRemainingRange,
} from '../core/combatRules'
import { allowancesWhile, type BattleChoiceAllowance } from '../core/battleChoices'
import { datasheetCharacteristicKind, datasheetProfileKind } from '../core/datasheetStructure'
import type { RosterPick } from '../core/roster'
import {
  catalogueBearerLines,
  datasheetIn,
  datasheetAbilitiesIn,
  vsPrintedBearerLines,
  withDetachmentGrants,
  withVsLeaderGrants,
  withVsShownCharacteristics,
  withVsWargearGrants,
} from './catalogue'
import { combatCarriers, type CombatCarrier, weaponProfiles } from '../core/combatLoadout'
import { normalizedName, normalizedNameVariants } from '../core/name'
import {
  onVsLines,
  vsCarriersFiring,
  vsCarriersOnBearerLines,
  vsCharacteristicGrants,
  vsDataFiring,
  vsGivenWeaponProfile,
  withBearerLines,
} from './vsCarrierProfiles'
import type { Datasheet } from '../contracts/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { detachmentKeywordsIn, unmetKeywordsAt, withoutUnmet } from './fieldedKeywords'
import { describeDatasheetAbilities } from './datasheetDescriptions'
import { abilitySummaryRecords } from './abilitySummaryRecords'
import { detachmentEnhancementNames } from './catalogueDescriptions'
import { buildRosterPick, leadsInList, placedUnits, rosterDatasheetContext } from './rosterDatasheetContext'
import { vsOwnSelections, vsPickKeywords, vsPickModelKeywords, vsUnitIdOf } from './vsDataBuild'
import { vsOnlyCarriers, vsOnlyEntryNamed, vsOnlyJoiners, vsOnlyLines, vsOnlySaves, vsOnlySheet } from './vsOnlySheet'
import { withSaves } from './vsDataSaves'
import { vsFirstPickOf } from './vsDataPicks'
import { isVsOnlyEntry, VS_ONLY_ENTRY } from './vsDataPoints'
import { vsAbilityId, type VsBuiltUnit } from '../core/vsDataBuild'
import { attachmentIndexFor } from './vsBookAttachments'
import { rosterAttachmentErrors } from './pricing'
import type { LoadedRules } from './rules'
import { vsSpelledKey, vsWeaponKey } from './wargearSpellings'
import { keywordIdsBySelection, keywordNames } from '../core/evaluate'
import { isWeaponProfile, loadoutSheet, namespaceCarriers, namespaceSheet } from '../core/combatLoadouts'
import { attachedProfilePrefix } from '../core/combatScenario'
import { byId, remember } from '../core/collections'
import { WEAPON_ABILITY_KINDS } from '../core/combatKeywords'
import { rulesNamed } from './catalogueRules'

/**
 * What projections of one built roster can share: each unit's support abilities by its place in that roster, so share
 * it only between projections of the same `prepared` roster.
 */
/** A datasheet rule or profile by its ID, on the datasheet `sheet` holding it. */
type Holder = { id: string; sheet: string }
type RosterProjectionCache = { supportSources: Map<number, ReturnType<typeof datasheetAbilitiesIn>> }

export const rosterProjectionCache = (): RosterProjectionCache => ({ supportSources: new Map() })

type Projection = NonNullable<ReturnType<typeof rosterDatasheetContext>> & RosterProjectionCache

const weaponAbilityRulesByCatalogue = new WeakMap<LoadedCatalogue, ReturnType<typeof rulesNamed>>()
/** The weapon abilities a combatant's sheet explains, the same for every unit of a catalogue. */
export const weaponAbilityRulesIn = (loaded: LoadedCatalogue) =>
  remember(weaponAbilityRulesByCatalogue, loaded, () => rulesNamed(loaded, WEAPON_ABILITY_KINDS))

/**
 * One unit's combatant for its datasheet: a rule's option can give a weapon ability its weapons lack, so every weapon
 * ability's rule comes with it.
 */
export function datasheetCombatant(...[loaded, ...rest]: Parameters<typeof rosterCombatant>): DatasheetCombatant | null {
  return datasheetReadOf(loaded, rosterCombatant(loaded, ...rest))
}

/** `datasheetCombatant` for one unit of a list already holding only the Detachments it buys, as `foughtCombatant` reads. */
export function foughtDatasheetCombatant(...[loaded, ...rest]: Parameters<typeof foughtCombatant>): DatasheetCombatant | null {
  return datasheetReadOf(loaded, foughtCombatant(loaded, ...rest))
}

type DatasheetCombatant = NonNullable<ReturnType<typeof foughtCombatant>> & {
  weaponAbilityRules?: ReturnType<typeof rulesNamed>
  battleChoiceAllowances: BattleChoiceAllowance[]
}
const datasheetReadOf = (loaded: LoadedCatalogue, combatant: ReturnType<typeof foughtCombatant>): DatasheetCombatant | null =>
  combatant && {
    ...readableCombatant(combatant),
    weaponAbilityRules: weaponAbilityRulesIn(loaded),
    battleChoiceAllowances: battleChoiceAllowancesFor(combatant, loaded),
  }

/**
 * A combatant as a device holding no source's words fields it: a rule named by its words' token takes part only where
 * its reading is recorded, never a guessed one.
 */
export function readableCombatant<T extends { rules: CombatRule[]; companions: { rules: CombatRule[] }[] }>(combatant: T): T {
  const readable = (rules: CombatRule[]) => rules.filter((rule) => rule.reading || !hasTextTokens(rule.description))
  return {
    ...combatant,
    rules: readable(combatant.rules),
    companions: combatant.companions.map((member) => ({ ...member, rules: readable(member.rules) })),
  }
}

/**
 * What a combatant's abilities and enhancements, and those of the units leading it, allow the battle choices of its rules,
 * as a second Order, each matched to the rules it widens by name: read from each ability's own VS Data record where it is
 * one (`abilityRecordFacts`), else from the facts recorded for its words' tokens, so a device holding no words answers as
 * the server does. A rule the list's VS Data records bring, as a Detachment's or the
 * army's, holds no words, so the options it offers are its record's (`options.offered`), read by its ID.
 */
function battleChoiceAllowancesFor(
  combatant: { selected: Datasheet; rules: CombatRule[]; companions: { selected: Datasheet }[] },
  loaded: Pick<LoadedCatalogue, 'index' | 'vsRoster'>,
): BattleChoiceAllowance[] {
  const facts = loaded.index.textFacts
  const stated = [combatant.selected, ...combatant.companions.map((member) => member.selected)].flatMap((sheet) =>
    [...sheet.abilities, ...(sheet.enhancements ?? [])].flatMap((ability) => {
      const recorded = abilityRecordFacts(loaded, ability, sheet.id)
      if (recorded) return recorded.battleChoiceAllowances ?? []
      return ability.description ? allowancesIn(ability.description, facts) : []
    }),
  )
  const offered = combatant.rules.map((rule) => ({
    name: rule.name,
    options: (rule.vsDataId
      ? (vsRecordFactsOf(loaded, `ability:${rule.vsDataId}`)?.offeredOptions ?? [])
      : offeredOptionsOf(rule.description, facts)
    ).map((options) => options.toLowerCase()),
  }))
  return allowancesWhile(stated, combatant.companions.length > 0).map((allowance) => ({
    ...allowance,
    rules: offered.filter((rule) => rule.options.includes(allowance.options.toLowerCase())).map((rule) => rule.name),
  }))
}

/**
 * A VS pick armed with the weapons its Enhancement gives, held by the model the catalogue gives them to, at the
 * catalogue's profiles, or, where no catalogue carrier holds one, the weapon VS Data's record types it giving. VS Data's
 * Enhancement records carry no wargear, so its carriers never hold them; a bearer whose VS Data carrier already holds
 * the weapon, by name since VS Data fires its own line IDs, is not given it twice.
 */
export function withEnhancementWeapons(
  loaded: Pick<LoadedCatalogue, 'index' | 'vsRoster' | 'keywords'>,
  pick: RosterPick,
  sheet: Datasheet,
  catalogue: readonly CombatCarrier[],
  armed: { sheet: Datasheet; carriers: CombatCarrier[] },
): { sheet: Datasheet; carriers: CombatCarrier[] } {
  const enhancement = pick.vs?.enhancement
  if (!enhancement) return armed
  // The map files an Enhancement under every rules version's option ID; only this catalogue's resolve to a definition.
  const granted = new Set(
    Object.entries(loaded.vsRoster?.enhancements ?? {}).flatMap(([key, id]) => {
      const definition = id === enhancement ? loaded.index.definitions.get(key.slice(key.indexOf('/') + 1)) : undefined
      return definition ? weaponProfiles(definition, loaded.index).map((profile) => profile.id) : []
    }),
  )
  // The bearer is VS Data's model of the catalogue carrier's name, else the unit's first model.
  const first = armed.carriers.findIndex((carrier) => !carrier.unitWide)
  const bearerOf = (model: string) => {
    const named = armed.carriers.findIndex((carrier) => !carrier.unitWide && normalizedNameVariants(carrier.name).includes(model))
    return named < 0 ? first : named
  }
  // VS Data may spell a weapon it arms the bearer with otherwise, as Thief of Secrets for BSData's The Thief of Secrets.
  const holds = (at: number, name: string) => {
    const held = new Set(armed.carriers[at]?.weapons.map((weapon) => vsWeaponKey(weapon.name)))
    return held.has(vsSpelledKey(name, held))
  }
  const given = catalogue.flatMap((carrier) => {
    const at = bearerOf(normalizedName(carrier.name))
    return carrier.weapons
      .filter((weapon) => weapon.profileIds?.some((id) => granted.has(id)) && !holds(at, weapon.name))
      .map((weapon) => ({ at, weapon }))
  })
  if (!given.length) {
    // A pick no catalogue carrier arms, as one fighting on VS Data's lines alone, takes the weapon VS Data's record of the
    // Enhancement gives (`givenWeapon`), held by the unit's first model.
    const catalogueArms = catalogue.some((carrier) => carrier.weapons.some((weapon) => weapon.profileIds?.some((id) => granted.has(id))))
    const typed = catalogueArms ? undefined : vsRecordFactsOf(loaded, `ability:${enhancement}`)?.givenWeapon
    if (!typed || first < 0 || holds(first, typed.weapon)) return armed
    const profile = vsGivenWeaponProfile(`given:${enhancement}`, typed, loaded.keywords ?? [])
    const weapon = { name: typed.weapon, count: 1, profileIds: [profile.id] }
    const carriers = armed.carriers.map((carrier, at) => (at === first ? { ...carrier, weapons: [...carrier.weapons, weapon] } : carrier))
    return { sheet: loadoutSheet(armed.sheet, [...armed.sheet.profiles.filter(isWeaponProfile), profile], carriers), carriers }
  }
  const carriers = armed.carriers.map((carrier, at) => {
    const borne = given.filter((entry) => entry.at === at).map(({ weapon }) => weapon)
    return borne.length ? { ...carrier, weapons: [...carrier.weapons, ...borne] } : carrier
  })
  const profiles = sheet.profiles.filter((profile) => given.some(({ weapon }) => weapon.profileIds?.includes(profile.id)))
  return { sheet: loadoutSheet(armed.sheet, [...armed.sheet.profiles.filter(isWeaponProfile), ...profiles], carriers), carriers }
}

/**
 * A VS pick's datasheet and carriers as the simulator fields them: its catalogue tree follows its VS Data choices only
 * where the options map places them (`vsShellLoadout`), so each carried weapon names the profiles it fires and the
 * datasheet counts each weapon from the carriers VS Data fields. A unit the catalogue builds, as a pick whose saved VS
 * Data choices this release no longer holds, records its bearers' lines (`catalogueBearerLines`), which its catalogue
 * carriers stand on; `built` is its VS Data build, if it has one.
 */
function vsFielding(
  loaded: LoadedCatalogue,
  catalogueId: string,
  pick: RosterPick,
  built: VsBuiltUnit | undefined,
  sheet: Datasheet | null,
  carriers: CombatCarrier[] | undefined,
  catalogue: () => CombatCarrier[],
) {
  if (!sheet || !carriers)
    return {
      sheet: sheet && !built ? withBearerLines(sheet, catalogueBearerLines(loaded, catalogueId, pick.entryId, sheet.abilities)) : sheet,
      carriers,
    }
  const { entryId } = pick
  // A VS pick VS Data prints lines for fights on them alone, as its sheet does (`combatSheetIn`); its tree, which holds only
  // the choices a catalogue entry mirrors, gives it no lines, weapons or carriers.
  const own = built && vsOnlyLines(loaded, catalogueId, entryId, built.unit.unit)
  // Its lines are read by its unit's own entry (`vs:<unit>`), as its panel reads them, which a Legends or Crucible
  // datasheet's catalogue picks keep to the printed datasheet under (`battleFromDatasheet`).
  const linesEntry = own ? `${VS_ONLY_ENTRY}${built.unit.unit}` : entryId
  const printed = own ? new Map<string, Set<string>>() : vsPrintedBearerLines(loaded, catalogueId, entryId, pick.vs)
  const printedSheet = own ? null : datasheetIn(loaded, catalogueId, entryId)
  const weapons = (printedSheet?.profiles ?? []).filter(isWeaponProfile)
  const catalogueCarriers = own ? [] : catalogue()
  const firing = vsCarriersFiring(carriers, [...sheet.profiles.filter(isWeaponProfile), ...weapons], catalogueCarriers)
  const fielded = loadoutSheet(sheet, weapons, firing)
  // The weapons VS Data prints stand in for the catalogue's, which a weapon VS Data has none for keeps.
  const vs = vsDataFiring(loaded.vsProfiles, catalogueId, linesEntry, firing, fielded.profiles.filter(isWeaponProfile), Boolean(own))
  const armed = withEnhancementWeapons(
    loaded,
    pick,
    sheet,
    catalogueCarriers,
    vs
      ? {
          sheet: loadoutSheet(
            { ...sheet, profiles: sheet.profiles.filter((profile) => !isWeaponProfile(profile)) },
            vs.weapons,
            vs.carriers,
          ),
          carriers: vsCarriersOnBearerLines(vs.carriers, sheet.profiles, printed),
        }
      : { sheet: fielded, carriers: vsCarriersOnBearerLines(firing, sheet.profiles, printed) },
  )
  const lined = onVsLines(
    loaded.vsProfiles,
    catalogueId,
    linesEntry,
    { ...armed, sheet: withBearerLines(armed.sheet, printed) },
    vsCharacteristicGrants(loaded),
  )
  // A unit no datasheet prints stands on VS Data's lines alone, each model on its own (`vsOnlyCarriers`).
  const lines = own || (printedSheet ? undefined : vsOnlyLines(loaded, catalogueId, entryId))
  return lines && lined.carriers ? { ...lined, carriers: vsOnlyCarriers(lines, lined.carriers, lined.sheet.profiles) } : lined
}

/**
 * The datasheet a pick fights from: for a VS pick, the one VS Data's records make (`vsOnlySheet`), with what its list's
 * Detachment rules give it, as its sheet in the list reads; for any other pick, or a VS pick VS Data prints no lines for,
 * its catalogue datasheet.
 */
function combatSheetIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  pick: RosterPick,
  vs: VsBuiltUnit | undefined,
  context: Parameters<typeof datasheetIn>[3],
) {
  const own = vsOnlySheet(loaded, catalogueId, pick.entryId, vs?.unit)
  if (!own) return datasheetIn(loaded, catalogueId, pick.entryId, context)
  // With what the wargear it carries gives its own unit, as its sheet in the list shows (`vsWargearGrantsOf`).
  const sheet = vs ? withVsWargearGrants(loaded, vs.unit, own) : own
  if (!context) return sheet
  // Its grants reach the models VS Data fields it with (`detachmentGrantsIn`), with those its leaders give it; its lines
  // take what the rules it holds and stands with change, as its sheet in the list shows them.
  const fielding = vs ? { ...context, vsUnit: vs.unit } : context
  const granted = withVsLeaderGrants(loaded, catalogueId, fielding, withDetachmentGrants(loaded, catalogueId, fielding, sheet))
  return withVsShownCharacteristics(loaded, catalogueId, fielding, granted)
}

/**
 * A VS pick's sheet with the keywords VS Data gives it in its list, its datasheet's and those its list, allegiance and
 * wargear add, and those only some of its models have; any other pick's sheet as the catalogue reads it.
 */
function withVsKeywords(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetContext>[1],
  context: Projection,
  pickIndex: number,
  sheet: Datasheet,
): Datasheet {
  const built = placedUnits(context.unitSelections).find((unit) => unit.pickIndex === pickIndex)?.vs
  const keywords = vsKeywordsAt(loaded, data, context, pickIndex)
  if (!built) {
    // A catalogue pick's sheet without a keyword its VS Data unit grants only under a condition the list doesn't meet, and
    // with those its Detachments' rules give it. Its unit keywords only, as the simulator has read them since #2852; its
    // model keywords stay as the catalogue reads them.
    const fielded = detachmentKeywordsIn(loaded, data)(withoutUnmet(sheet.keywords, unmetKeywordsAt(loaded, data, context, pickIndex)))
    return fielded === sheet.keywords ? sheet : { ...sheet, keywords: fielded }
  }
  if (!keywords) return sheet
  const { modelKeywords: _catalogue, ...rest } = sheet
  const modelKeywords = vsPickModelKeywords(loaded, built)
  // A keyword its wargear grants is the unit's from any model that bears it, which VS Data's keywords count only where
  // the unit fields one model (`withKeywordChanges`), as an assault launcher's EXPLOSIVES on one Centurion of three.
  const held = new Set(keywords.map((keyword) => keyword.toUpperCase()))
  const granted = (sheet.grantedKeywords ?? []).flatMap(({ keyword }) => (held.has(keyword.toUpperCase()) ? [] : [keyword]))
  return { ...rest, keywords: [...keywords, ...granted], ...(modelKeywords.length ? { modelKeywords } : {}) }
}

/** A VS pick's keywords in its list, as `vsPickKeywords` reads them; null for any other pick. */
function vsKeywordsAt(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetContext>[1],
  context: Pick<Projection, 'unitSelections'>,
  pickIndex: number,
) {
  const placed = placedUnits(context.unitSelections)
  const vsOf = (index: number) => placed.find((unit) => unit.pickIndex === index)?.vs
  if (!vsOf(pickIndex)) return null
  // A list's keywords hang on its Detachments and units, never on its points, so the battle size is not read.
  const list = { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, limit: 0 }
  return vsPickKeywords(
    loaded,
    list,
    data.picks.map((pick, index) => ({ entryId: pick.entryId, vs: vsOf(index) })),
    pickIndex,
  )
}

type RosterData = Parameters<typeof rosterDatasheetContext>[1] & { inactivePicks?: number[] }
type CombatantOptions = {
  /** The leaders and bodyguards that could join, which the simulator offers; a loadout search reads none of them. */
  attachmentChoices?: boolean
  cache?: RosterProjectionCache
  /** Marks what the list's other units bring with the picks that bring it (`CombatRule['sourcePicks']`), as a freeze reads it. */
  sourcePicks?: boolean
}

/**
 * One unit of a list as the simulator fields it, under the Detachments the list buys alone (`foughtList`), its attachments
 * checked under them too. Selections prepared for a list holding one it does not buy are built again; a caller fielding
 * many units of one list takes `foughtCombatant`, with selections prepared from the fought list.
 */
export function rosterCombatant(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: RosterData,
  prepared?: Parameters<typeof rosterDatasheetContext>[2],
  options?: CombatantOptions,
) {
  const fought = foughtList(loaded, data)
  return foughtCombatant(loaded, rules, fought, fought === data ? prepared : undefined, options)
}

/** `rosterCombatant` for a list already holding only the Detachments it buys, with any selections prepared from it. */
export function foughtCombatant(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: FoughtList<RosterData>,
  prepared?: Parameters<typeof rosterDatasheetContext>[2],
  { attachmentChoices = true, cache = rosterProjectionCache(), sourcePicks = false }: CombatantOptions = {},
) {
  data = {
    ...data,
    picks: data.picks.map((pick, index) => (data.inactivePicks?.includes(index) ? { ...pick, attachedTo: undefined } : pick)),
  }
  const projected = rosterDatasheetContext(loaded, data, prepared)
  const context: Projection | undefined = projected && {
    ...projected,
    ...cache,
    companions: projected.companions.filter((selectionIndex) =>
      projected.unitSelections.some((unit) => unit.selectionIndex === selectionIndex && !data.inactivePicks?.includes(unit.pickIndex)),
    ),
  }
  if (!context || data.pickIndex === null) return null
  const selectedPick = data.picks[data.pickIndex]
  if (!selectedPick) return null
  const selectedUnit = context.unitSelections.find((unit) => unit.pickIndex === data.pickIndex)
  const catalogueCarriers = (selectionIndex: number) =>
    combatCarriers(context.selections[selectionIndex]!, loaded.index, {
      primaryCatalogueId: data.catalogueId,
      roster: context.selections.filter((_, at) => at !== selectionIndex),
    })
  const fielded = vsFielding(
    loaded,
    data.catalogueId,
    selectedPick,
    selectedUnit?.vs,
    combatSheetIn(loaded, data.catalogueId, selectedPick, selectedUnit?.vs, { ...context, forCombat: true }),
    selectedUnit?.carriers,
    () => catalogueCarriers(context.unitSelectionIndex),
  )
  const described = describeDatasheetAbilities(loaded, selectedPick.catalogueId ?? data.catalogueId, fielded.sheet, rules)
  if (!described) return null
  const sheet = withVsKeywords(loaded, data, context, data.pickIndex, described)
  const neighbours = rosterNeighbours(loaded, data, context, sheet)
  const members = [data.pickIndex, ...attachedUnit(data.picks, data.pickIndex)].filter((index) => !data.inactivePicks?.includes(index))
  // `unloaded` marks a member whose datasheet is missing, which no estimate can stand in for; a rule the pairing breaks
  // still leaves every member's datasheet readable.
  const projectionErrors: { entryId: string; entryName: string; message: string; unloaded: true }[] = []
  const companions = members
    .filter((index) => index !== data.pickIndex)
    .flatMap((pickIndex) => {
      const pick = data.picks[pickIndex]!
      const unit = placedUnits(context.unitSelections).find((candidate) => candidate.pickIndex === pickIndex)
      const unavailable = () => {
        projectionErrors.push({
          entryId: pick.entryId,
          entryName: pick.entryId,
          message: 'attached unit could not be loaded',
          unloaded: true,
        })
        return []
      }
      if (!unit) return unavailable()
      let leading: boolean | undefined
      const memberContext = {
        ...context,
        unitSelectionIndex: unit.selectionIndex,
        companions: placedUnits(context.unitSelections)
          .filter((candidate) => members.includes(candidate.pickIndex) && candidate.pickIndex !== pickIndex)
          .map((candidate) => candidate.selectionIndex),
        // Each member leads by its own role, not the selected pick's.
        leads: () => (leading ??= leadsInList(loaded, data, context, pickIndex)),
      }
      const member = vsFielding(
        loaded,
        data.catalogueId,
        pick,
        unit.vs,
        combatSheetIn(loaded, data.catalogueId, pick, unit.vs, { ...memberContext, forCombat: true }),
        unit.carriers,
        () => catalogueCarriers(unit.selectionIndex),
      )
      const read = describeDatasheetAbilities(loaded, pick.catalogueId ?? data.catalogueId, member.sheet, rules)
      if (!read) return unavailable()
      const selected = withVsKeywords(loaded, data, context, pickIndex, read)
      const prefix = attachedProfilePrefix(pickIndex)
      const carriers = member.carriers ?? catalogueCarriers(unit.selectionIndex)
      return [
        vsOnlySaved(loaded, data.catalogueId, pick, unit.vs, {
          pickIndex,
          models: unit.models,
          selected: namespaceSheet(selected, prefix),
          carriers: namespaceCarriers(carriers, prefix),
          rules: rosterCombatRules(loaded, rules, { ...data, pickIndex }, memberContext, selected, undefined, sourcePicks),
        }),
      ]
    })
  // A VS pick as VS Data builds it, with the wargear it carries, as the list's price check reads it; its catalogue tree
  // holds only the choices a catalogue entry mirrors. Any other pick by its tree.
  const selections = data.picks.map((pick, index) => {
    const vs = context.vsUnits[index]
    const own = vs && vsOwnSelections(loaded, pick.entryId, vs)
    if (own) return own
    const unit = placedUnits(context.unitSelections).find((candidate) => candidate.pickIndex === index)
    return unit ? context.selections[unit.selectionIndex] : undefined
  })
  const keywordIds = new Map<string, string[][]>()
  // A unit can take an attachment by a keyword the list gives it, as Bridgehead Strike makes Tempestus Scions Battleline.
  const given = detachmentKeywordsIn(loaded, data)
  const keywords = data.picks.map((pick, index) => {
    const unit = placedUnits(context.unitSelections).find((candidate) => candidate.pickIndex === index)
    if (!unit) return undefined
    // A unit only VS Data defines has no catalogue keywords; its VS pick's are its own.
    if (isVsOnlyEntry(pick.entryId)) return vsKeywordsAt(loaded, data, context, index) ?? undefined
    const catalogueId = pick.catalogueId ?? data.catalogueId
    const ids = remember(keywordIds, catalogueId, () =>
      keywordIdsBySelection(context.selections, loaded.index, { primaryCatalogueId: catalogueId }),
    )
    return given(withoutUnmet(keywordNames(ids[unit.selectionIndex] ?? [], loaded.index), unmetKeywordsAt(loaded, data, context, index)))
  })
  // Each pick's VS Data unit as the list's book names it, which its attachments are matched by (`AttachmentParty.vsUnit`).
  const unitIdsOf = (picks: readonly { entryId: string }[]) => picks.map((pick) => loaded.vs?.saved.unit(data.catalogueId, pick.entryId))
  // Each unit only VS Data defines by its name, which no catalogue datasheet gives it, as pricing's check reads it.
  const unitNamesOf = (picks: readonly { entryId: string }[]) =>
    picks.map((pick) => {
      const unit = isVsOnlyEntry(pick.entryId) ? vsOnlyUnitOf(loaded, data.catalogueId, pick.entryId) : undefined
      return unit && vsUnitName(unit)
    })
  const hostIndex = attachmentHost(data.picks, data.pickIndex)
  const hostPick = data.picks[hostIndex]!
  const hostSheet = hostIndex === data.pickIndex ? sheet : companions.find((member) => member.pickIndex === hostIndex)?.selected
  // A unit only VS Data defines joins as it is first added to a list, by its first VS pick, as no catalogue tree builds it,
  // and is checked by its own selections alone (`vsOwnSelections`).
  const vsOnlyPick = (entryId: string) => {
    const vs = isVsOnlyEntry(entryId) ? vsFirstPickOf(loaded, data, entryId) : undefined
    return vs ? { vs } : {}
  }
  const candidateSelection = (entryId: string, built: NonNullable<ReturnType<typeof buildRosterPick>>) =>
    built.selection ?? (built.vs && isVsOnlyEntry(entryId) ? vsOwnSelections(loaded, entryId, built.vs) : undefined)
  // A catalogue host's sheet relates the catalogue's joiners only; VS Data's records name the units only it defines, and
  // let some join hosts they don't name, as an X-101 joins a unit a Tech-Priest leads, which the check below judges.
  const vsJoiners = hostSheet ? vsOnlyJoiners(loaded, data.catalogueId, hostSheet.name, true) : []
  // A character the army decides the role of, as Cato Sicarius leading or supporting, is offered once; its role is the list's.
  const optionsFor = (replaceIndex?: number) =>
    uniqueBy(
      [
        ...(hostSheet?.leaders ?? []).map((member) => ({ ...member, kind: 'leader' as const })),
        ...(hostSheet?.supporters ?? []).map((member) => ({ ...member, kind: 'support' as const })),
        ...vsJoiners.map((member) => ({ ...member, kind: member.kind ?? ('leader' as const) })),
      ],
      (member) => member.entryId ?? member.name,
    ).flatMap((member) => {
      if (!member.entryId || data.picks.some((pick, index) => index !== replaceIndex && pick.entryId === member.entryId)) return []
      const candidate = {
        entryId: member.entryId,
        catalogueId: hostPick.catalogueId ?? data.catalogueId,
        attachedTo: hostIndex,
        ...vsOnlyPick(member.entryId),
      }
      const built = buildRosterPick(loaded, data.catalogueId, context.detachments, candidate)
      if (!built) return []
      const proposed =
        replaceIndex === undefined
          ? [...data.picks, candidate]
          : data.picks.map((pick, index) => (index === replaceIndex ? candidate : pick))
      const proposedSelections =
        replaceIndex === undefined
          ? [...selections, candidateSelection(candidate.entryId, built)]
          : selections.map((selection, index) => (index === replaceIndex ? candidateSelection(candidate.entryId, built) : selection))
      const groupIds = new Set(proposed.flatMap((pick, index) => (attachmentHost(proposed, index) === hostIndex ? [pick.entryId] : [])))
      if (
        attachmentErrors(
          proposed,
          attachmentIndexFor(loaded, data.catalogueId),
          proposedSelections,
          keywords,
          data.detachmentIds,
          unitNamesOf(proposed),
          unitIdsOf(proposed),
        ).some((error) => groupIds.has(error.entryId))
      )
        return []
      return [
        {
          entryId: candidate.entryId,
          catalogueId: candidate.catalogueId,
          ...(candidate.vs ? { vs: candidate.vs } : {}),
          factionSlug: member.route?.catalogueId,
          name: member.name,
          nonMatchedPlay: member.nonMatchedPlay,
          kind: member.kind,
        },
      ]
    })
  const bodyguardOptions = () =>
    data.picks.length === 1
      ? uniqueBy(sheet.attachments, (member) => member.entryId ?? member.name).flatMap((member) => {
          // A host no catalogue datasheet prints is a unit only VS Data defines, by the name the record gives it.
          const entryId = member.entryId ?? vsOnlyEntryNamed(loaded, data.catalogueId, member.name)
          if (!entryId) return []
          const candidate = { entryId, catalogueId: hostPick.catalogueId ?? data.catalogueId, ...vsOnlyPick(entryId) }
          const built = buildRosterPick(loaded, data.catalogueId, context.detachments, candidate)
          if (
            !built ||
            attachmentErrors(
              [candidate, { ...selectedPick, attachedTo: 0 }],
              attachmentIndexFor(loaded, data.catalogueId),
              [candidateSelection(candidate.entryId, built), selections[0]],
              [],
              data.detachmentIds,
              unitNamesOf([candidate, selectedPick]),
              unitIdsOf([candidate, selectedPick]),
            ).length
          )
            return []
          return [
            {
              ...candidate,
              factionSlug: member.route?.catalogueId,
              name: member.name,
              nonMatchedPlay: member.nonMatchedPlay,
              kind: 'bodyguard' as const,
            },
          ]
        })
      : []
  const attachmentOptions =
    attachmentChoices && selectedPick.attachedTo === undefined && data.picks.length < 8 ? [...optionsFor(), ...bodyguardOptions()] : []
  const attachmentReplacements = attachmentChoices
    ? Object.fromEntries(members.filter((index) => data.picks[index]?.attachedTo === hostIndex).map((index) => [index, optionsFor(index)]))
    : {}
  return vsOnlySaved(loaded, data.catalogueId, selectedPick, selectedUnit?.vs, {
    selected: sheet,
    /**
     * Whether the unit and every unit standing with it are VS picks, whose sheets leave to their rules what those rules
     * change; a unit the catalogue builds in whole or part prints it on its sheet, as main did.
     */
    vsOnly: members.every((index) => placedUnits(context.unitSelections).some((unit) => unit.pickIndex === index && unit.vs)),
    models: selectedUnit!.models,
    /** The size the pick asked for that its rules do not field, when they moved it. */
    refusedModels: selectedUnit!.refusedModels,
    carriers: fielded.carriers ?? catalogueCarriers(context.unitSelectionIndex),
    rules: rosterCombatRules(loaded, rules, data, context, sheet, neighbours, sourcePicks),
    recovery: rosterRecovery(loaded, sheet, neighbours, sourcePicks),
    companions,
    attachmentOptions,
    attachmentReplacements,
    attachmentErrors: [
      ...projectionErrors,
      // The list's own check, as pricing reads it, with the names, VS Data units and fielded keywords it gives each unit.
      ...rosterAttachmentErrors(
        {
          catalogueId: data.catalogueId,
          detachmentIds: data.detachmentIds,
          disposition: null,
          waivedRules: ['warlord'],
          limit: 2000,
          units: data.picks,
        },
        loaded,
      )
        // The errors about this unit and those standing with it, by their place in the list, as copies of a datasheet differ.
        .filter((error) => members.includes(error.position))
        .map(({ position: _position, kind: _kind, ...error }) => error),
    ],
  })
}

/** A member a VS pick fields, with the invulnerable saves its lines print (`vsOnlySaves`); any other as it is. */
function vsOnlySaved<T extends Parameters<typeof withSaves>[0]>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  pick: RosterPick,
  vs: VsBuiltUnit | undefined,
  member: T,
) {
  const lines = isVsOnlyEntry(pick.entryId) || vs ? vsOnlyLines(loaded, catalogueId, pick.entryId, vs?.unit.unit) : undefined
  return lines ? withSaves(member, vsOnlySaves(lines)) : member
}

/** A rule that restores this unit's wounds or models between attacks: its own, a character's leading it, or another unit's nearby. */
export type RosterRecoveryRule = {
  name: string
  source: string
  scope: 'unit' | 'attached' | 'nearby'
  /** A nearby unit's rule needs that unit in range, so it starts off, as an aura's does in combat. */
  active: boolean
  recovery: CombatRecovery[]
  /** The other unit that brings a nearby rule, as `CombatRule['sourcePicks']`, set only for a frozen projection. */
  sourcePicks?: number[]
  /** What a frozen projection, which keeps every unit's copy of a rule, keeps one of them by, as `rosterRecovery` does. */
  dedupeKey?: string
}

/** The unit's recovery rules, and those of its own and its leaders' rules that restore wounds in a way no reader types yet. */
export type RosterRecovery = { rules: RosterRecoveryRule[]; unread: { name: string; source: string }[] }

/**
 * A recovery reading with each activation VS Data's `heals` names by its record ID (`recoveryOfHeals`) named as the record
 * is, as a catalogue rule's words name it, so an Orb's heal and a Reanimator's extra meet a unit's Reanimation Protocols
 * however each was read: by its words, by the facts its words join, or by its record alone on a VS sheet.
 */
function namedRecovery(loaded: LoadedCatalogue, reading: RecoveryReading | null | undefined): RecoveryReading | null {
  if (!reading || 'unread' in reading) return reading ?? null
  const names = loaded.vsRoster?.abilities?.names ?? {}
  const named = (id: string) => names[id] ?? id
  return {
    recovery: reading.recovery.map((effect) =>
      'extra' in effect
        ? { ...effect, extra: named(effect.extra) }
        : effect.activates
          ? { ...effect, activates: named(effect.activates) }
          : effect,
    ),
  }
}

function rosterRecovery(
  loaded: LoadedCatalogue,
  sheet: Datasheet,
  { attached, others, unitKeywords }: ReturnType<typeof rosterNeighbours>,
  sourcePicks = false,
): RosterRecovery {
  const scopeOf = (pickIndex: number) => (attached.includes(pickIndex) ? ('attached' as const) : ('nearby' as const))
  // The unit's own rules, then its leaders', then other units', so a leader's copy of a rule stands ahead of a nearby one's.
  const holders = [
    { scope: 'unit' as const, pickIndex: -1, name: sheet.name, abilities: [...sheet.abilities, ...(sheet.enhancements ?? [])] },
    ...others
      .flatMap(({ unit, source }) =>
        source
          ? [
              {
                scope: scopeOf(unit.pickIndex),
                pickIndex: unit.pickIndex,
                name: source.name,
                abilities: [...source.abilities, ...(source.enhancements ?? [])],
              },
            ]
          : [],
      )
      .toSorted((left, right) => Number(left.scope === 'nearby') - Number(right.scope === 'nearby')),
  ]
  const rules: (RosterRecoveryRule & { pickIndex: number })[] = []
  const unread: RosterRecovery['unread'] = []
  for (const holder of holders)
    for (const ability of holder.abilities) {
      // A VS sheet's rule prints no words (`vsOnlySheet`), so it heals by its VS Data record's `heals` alone.
      const reading = namedRecovery(
        loaded,
        ability.description
          ? readText(ability.description, loaded.index.textFacts, recoveryIn, (facts) => facts.recovery ?? null)
          : ability.vsDataId
            ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`)?.recovery
            : null,
      )
      if (!reading) continue
      const own = holder.scope !== 'nearby'
      if ('unread' in reading) {
        if (own) unread.push({ name: ability.name, source: holder.name })
        continue
      }
      // Another unit's heal, as a nearby Technomancer's repair or a Command Barge's Orb, is left out: only its auras, which
      // add to the unit's own heals, are offered.
      const recovery = reading.recovery.filter((effect) =>
        effect.reach.to === 'own' ? own : (own || 'extra' in effect) && combatTargetAdmits(effect.reach.target, unitKeywords),
      )
      if (recovery.length)
        rules.push({ name: ability.name, source: holder.name, pickIndex: holder.pickIndex, scope: holder.scope, active: own, recovery })
    }
  // A rule every member holds, as the army's rule, is the unit's alone, and an aura several units bring applies once
  // (22.01). A once-per-battle heal is a use of each member that brings one.
  const keyOf = (rule: (typeof rules)[number]) =>
    JSON.stringify(
      rule.recovery.some((effect) => 'heals' in effect && effect.oncePerBattle) ? [rule.pickIndex, rule.name] : [rule.name, rule.recovery],
    )
  const sameRule = (rule: (typeof rules)[number]) => rules.filter((other) => other.scope !== 'nearby' && keyOf(other) === keyOf(rule))
  // A rule one member of an attached unit brings lasts only while that member stands.
  const alone = (rule: (typeof rules)[number]) => attached.length > 0 && rule.scope !== 'nearby' && sameRule(rule).length === 1
  const settled = (kept: (typeof rules)[number]) => {
    const { pickIndex: _pickIndex, ...rule } = kept
    if (!alone(kept)) return rule
    return { ...rule, recovery: rule.recovery.map((effect) => ('heals' in effect ? { ...effect, source: rule.source } : effect)) }
  }
  return {
    // A freeze keeps every unit's copy, each marked with its unit and with the key it is kept once by, so a read leaves out
    // the fallen units' copies before keeping one, as this does with them already left out (`frozenCombatants`).
    rules: sourcePicks
      ? rules.map((kept) => ({
          ...settled(kept),
          dedupeKey: keyOf(kept),
          ...(kept.scope === 'nearby' ? { sourcePicks: [kept.pickIndex] } : {}),
        }))
      : uniqueBy(rules, keyOf).map(settled),
    unread: uniqueBy(unread, (rule) => rule.name),
  }
}

/** What a unit only VS Data defines brings the units beside it, by the sheet it fights from (`vsOnlySheet`). */
function vsOnlySource(loaded: LoadedCatalogue, catalogueId: string, pick: RosterPick, vs: VsBuiltUnit | undefined) {
  const sheet = vsOnlySheet(loaded, catalogueId, pick.entryId, vs?.unit)
  return sheet && { name: sheet.name, abilities: sheet.abilities, enhancements: sheet.enhancements ?? [], keywords: sheet.keywords }
}

/** The other units of the roster, by their support abilities, which of them stand in this unit, and the keywords of all it holds. */
function rosterNeighbours(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetContext>[1] & { inactivePicks?: number[] },
  context: Projection,
  sheet: Datasheet,
) {
  const attached = attachedUnit(data.picks, data.pickIndex!).filter((index) => !data.inactivePicks?.includes(index))
  const fielded = placedUnits(context.unitSelections)
  // A unit every member of which is a VS pick reads as VS Data fields it; one with a pick the catalogue builds reads as
  // the catalogue does, whole, as its sheets do (`vsOnlyAt`).
  const vsOnly = (pickIndex: number) =>
    [pickIndex, ...attachedUnit(data.picks, pickIndex)].every((index) => fielded.some((unit) => unit.pickIndex === index && unit.vs))
  const others = fielded.flatMap((unit) => {
    if (unit.pickIndex === data.pickIndex || data.inactivePicks?.includes(unit.pickIndex)) return []
    const pick = data.picks[unit.pickIndex]!
    const vs = vsOnly(unit.pickIndex)
    // A VS pick brings what its VS sheet holds, as it fights from it; any other pick what its catalogue datasheet does.
    const own = unit.vs ? vsOnlyLines(loaded, data.catalogueId, pick.entryId, unit.vs.unit.unit) : undefined
    const source = remember(
      context.supportSources,
      unit.selectionIndex,
      () =>
        (own
          ? null
          : datasheetAbilitiesIn(loaded, pick.catalogueId ?? data.catalogueId, pick.entryId, {
              selections: context.selections,
              unitSelectionIndex: unit.selectionIndex,
              ...(vs ? { vsAtSelection: context.vsAtSelection, vsRoster: context.vsRoster } : {}),
            })) ?? vsOnlySource(loaded, data.catalogueId, pick, unit.vs),
    )
    // A VS pick's keywords are VS Data's, as its own sheet's are, and stand with the unit it joins with no sheet to read.
    const keywords = vsKeywordsAt(loaded, data, context, unit.pickIndex)
    const read = source ?? (keywords ? { name: pick.entryId, abilities: [], enhancements: [], keywords } : null)
    // A unit only VS Data defines has no catalogue words to read, so its rules read by VS Data's facts even in a unit the
    // catalogue builds the rest of, as a Ministorum Priest's Holy Hatred reaches the Sisters of Battle Squad it leads.
    return [{ unit, vs: vs || isVsOnlyEntry(pick.entryId) || Boolean(own), source: read && keywords ? { ...read, keywords } : read }]
  })
  const unitKeywords = [
    ...new Set([
      ...sheet.keywords,
      ...others.flatMap(({ unit, source }) => (attached.includes(unit.pickIndex) ? (source?.keywords ?? []) : [])),
    ]),
  ]
  return { attached, others, unitKeywords }
}

function rosterCombatRules(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: Parameters<typeof rosterDatasheetContext>[1] & { inactivePicks?: number[] },
  context: Projection,
  sheet: Datasheet,
  neighbours = rosterNeighbours(loaded, data, context, sheet),
  sourcePicks = false,
) {
  const selectedPick = data.picks[data.pickIndex!]!
  const modelProfiles = sheet.profiles.filter((profile) => datasheetProfileKind(profile.type) === 'unit')
  const candidates: CombatRule[] = []
  const { attached, others, unitKeywords } = neighbours
  const supportKeywords = [sheet.keywords]
  const models = context.unitSelections.find((unit) => unit.pickIndex === data.pickIndex)?.models
  /**
   * A rule's combat by its own VS Data record, by the ID of the rule or profile `holder` on its datasheet
   * (`heldRecordCombat`). A record stating no combat block, as an Enhancement's conditional save, is no word that the
   * rule takes no part, so the simulator keeps listing it as not calculated.
   */
  const recordedCombat = (description: string, holder?: Holder) =>
    heldRecordCombat(
      holder && vsHeldRuleFactsOf(loaded, holder.id, holder.sheet),
      combatFactsIn(description, loaded.index.textFacts, holder?.id),
    )
  /**
   * `holder` is the datasheet rule or profile the description is, which identical words on another datasheet may not read
   * alike; `vsFacts` are the facts of a VS Data ability the catalogue prints no text for, read in place of its words.
   */
  const add = (rule: CombatRule, judge: Pick<CombatRuleJudge, 'origin' | 'attached'>, holder?: Holder, vsFacts?: TextFacts) => {
    // Another unit's ability, an army or Detachment rule and a Stratagem ask of the unit, which an Attached unit is whole
    // with all its members' keywords: a Plasmancer leading Immortals is in a NECRONS BATTLELINE unit, so Illuminor Szeras's
    // aura reaches him as it does them. What only some models have stays theirs (`partialKeywords`), so an effect for every
    // model with a keyword still reads this member's own.
    const whole = judge.origin === 'support' || judge.origin === 'listed'
    const keywords = whole ? unitKeywords : sheet.keywords
    const partialKeywords = [
      ...(sheet.modelKeywords ?? []).flatMap((group) => group.keywords),
      ...keywords.filter((keyword) => !sheet.keywords.includes(keyword)),
    ]
    const placed: CombatRule = {
      ...rule,
      appliedDefences: (['save', 'invulnerable-save', 'toughness'] as const).filter(
        (kind) =>
          modelProfiles.length &&
          modelProfiles.every((profile) =>
            profile.values.some((value) => datasheetCharacteristicKind(value.name) === kind && combatRuleProjected(rule, value.modifiers)),
          ),
      ),
      models,
      ...(partialKeywords.length ? { partialKeywords } : {}),
    }
    // Every unit's keywords are known only once the roster is read; `supportKeywords` fills as it is.
    const placement: CombatRuleJudge = { ...judge, keywords, unitKeywords, supportKeywords }
    const recorded = vsFacts ? vsFacts.combat : recordedCombat(rule.description, holder)
    // A token or VS Data ability without combat facts does something unknown, which the simulator lists as not calculated.
    if (recorded === undefined && (vsFacts || hasTextTokens(rule.description))) {
      candidates.push({ ...placed, keywords: sheet.keywords })
      return
    }
    const judged = judgedCombatRule(placed, placement, recorded === undefined ? undefined : recordedCombatText(recorded))
    if (judged) candidates.push(namedForItsRange(judged))
  }
  // The unit's own copy of a record, by identity alone: its VS Data id where it has one, else the record VS Data's aliases
  // verify its datasheet profile is (`vsDataRecordOfBsdata`), never a name alike.
  const aliases = loaded.vsRoster?.abilities?.records
  const recordOf = (ability: Pick<(typeof sheet.abilities)[number], 'id' | 'vsDataId'>, entryId = selectedPick.entryId) =>
    ability.vsDataId ? `ability:${ability.vsDataId}` : aliases && vsDataRecordOfBsdata(aliases, ability.id, entryId)
  // A rule with no name of its own to read by, as one another unit brings or an Enhancement, shows the first record its
  // words print, whoever's it is, so the record `abilitySummaryRecords` names is the one that reads it as its own. A
  // profile's alias to another unit's record is left to the summary's own reading under the unit's owner
  // (`combatRuleLookup`).
  const summaryRecordOf = abilitySummaryRecords(loaded, rules, data)
  const summaryOf = (ability: Pick<(typeof sheet.abilities)[number], 'id' | 'name' | 'vsDataId' | 'kind'>, pick: RosterPick) => {
    const own = summaryRecordOf(ability, pick)
    return own ? { summaryVsDataId: own } : {}
  }
  // The Detachments the list buys, which `foughtCombatant` reads it under alone.
  const options = loaded.detachments.get(data.catalogueId)?.options.filter((option) => data.detachmentIds.includes(option.id)) ?? []
  // A datasheet's copy of an army rule holds only in a list of the Army Faction its record names, as a War Dog's Harbingers
  // of Dread does in a Chaos Knights list and not in a Titanicus Traitoris one.
  // A Detachment rule that grants the rule regardless, as Disciples of Be'lakor grants Dark Pacts, lifts no condition here:
  // the datasheet copies such grants reach link no record, so they read as they did.
  const heldOutsideArmyFaction = (ability: (typeof sheet.abilities)[number]) => {
    const record = recordOf(ability)
    return Boolean(record && outsideArmyFaction(loaded, data.catalogueId, vsRecordFactsOf(loaded, record as VsRuleKey)))
  }
  // A pick VS Data builds has carriers holding the abilities their wargear brings by VS Data's id (`vsAbilityId`), which a
  // wargear ability the catalogue prints, as a Bullgryn's Brute Shield, names by its record, so its bearer-only effects
  // reach its bearers alone rather than every model. One whose VS Data reference retired is built by the catalogue, whose
  // carriers hold the catalogue's id.
  const builtByVs = Boolean(placedUnits(context.unitSelections).find((unit) => unit.pickIndex === data.pickIndex)?.vs)
  const heldById = (ability: (typeof sheet.abilities)[number]) => {
    const record = builtByVs && !ability.vsDataId ? recordOf(ability) : undefined
    return record?.startsWith('ability:') ? vsAbilityId(record.slice('ability:'.length)) : ability.id
  }
  /**
   * Drops the switch a datasheet profile offers when VS Data defines the unit but holds no record for the profile, and
   * the abilities only such profiles grant: the rule is retired, as Lion El'Jonson's The Watchers since MFM 1.7, which
   * the catalogue still prints. A profile that offers no switch stays, as a Knight's printed invulnerable save, which
   * VS Data states as a characteristic rather than an ability record.
   */
  const withoutRetiredSwitches = () => {
    if (!aliases || !vsUnitIdOf(loaded, selectedPick.catalogueId ?? data.catalogueId, selectedPick.entryId)) return
    const retired = new Set(
      sheet.abilities
        .filter(
          (ability) =>
            ability.kind === 'datasheet' &&
            !recordOf(ability) &&
            candidates.some((rule) => rule.id === `unit:${ability.id}` && combatRuleChoices(rule).length > 0),
        )
        .map((ability) => ability.id),
    )
    if (!retired.size) return
    // A granted ability's ID lists the IDs of the rules granting it, then the JSON of how, where it is qualified
    // (`grantedAbilitiesInAttachedUnit`). A VS Data source's ID holds a colon too, so it never matches a retired one.
    const grantedOnlyByRetired = (id: string) =>
      id.startsWith('unit:granted:') &&
      id
        .slice('unit:granted:'.length)
        .split(':[')[0]!
        .split(':')
        .every((source) => retired.has(source))
    const kept = candidates.filter(
      (rule) => !(rule.id.startsWith('unit:') && retired.has(rule.id.slice('unit:'.length))) && !grantedOnlyByRetired(rule.id),
    )
    candidates.splice(0, candidates.length, ...kept)
  }
  for (const ability of [...sheet.abilities, ...(sheet.enhancements ?? [])]) {
    // A weapon ability's definition the sheet links only explains what the unit's own rules and weapons give (`weaponRule`).
    if (ability.weaponRule || heldOutsideArmyFaction(ability)) continue
    // A VS pick's carriers hold the abilities their wargear brings by this id, so an effect only its bearer gains reaches them alone.
    // A core ability a VS sheet types, or one granted with VS Data's typing of it, as a Shadowloom's Stealth
    // (`vsWargearGrantsOf`), prints no words (`vsOnlySheet`), so it reads by VS Data's shared record of it, as core.stealth
    // gives the Benefit of Cover; a Feel No Pain, which has none, the target reads by its name.
    const core =
      ability.core?.ability ??
      (ability.kind === 'core' && ability.id.startsWith('core-ability:') ? ability.id.slice('core-ability:'.length) : undefined)
    const typedCore = !ability.vsDataId && !ability.description && core ? vsRecordFactsOf(loaded, `ability:core.${core}`) : undefined
    const vsFacts = ability.vsDataId ? (vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) ?? {}) : typedCore
    if (!ability.description && !vsFacts) continue
    const grants = vsFacts ? (vsFacts.abilityGrants?.grants ?? []) : abilityGrantsIn(ability.description!, loaded.index.textFacts).grants
    add(
      {
        id: `unit:${ability.id}`,
        name: ability.name,
        source: sheet.name,
        description: ability.description ?? '',
        scope: 'unit',
        ...summaryOf(ability, selectedPick),
        ...(ability.kind === 'upgrade' && ability.source ? { appliedAs: [ability.source] } : {}),
        ...(ability.kind === 'wargear' ? { heldBy: heldById(ability) } : {}),
        // Projection applies a Feel No Pain as a core ability, by its typed roll or its name (`feelNoPainRoll`), and one limited
        // to models with a keyword, or to the leader, to those models alone, by the ability VS Data types the grant as, else
        // by its name.
        included:
          feelNoPainRoll(ability) !== null ||
          grants.some(
            (grant) =>
              !('condition' in grant && grant.condition) &&
              !grant.option &&
              (grant.recipient === 'models' || grant.recipient === 'leader') &&
              feelNoPainRoll({
                kind: 'core',
                name: grant.recipient === 'models' ? grant.name : titleCaseAbility(grant.written),
                ...(grant.core ? { core: grant.core } : {}),
              }) !== null,
          ),
      },
      { origin: 'own', attached: selectedPick.attachedTo !== undefined },
      { id: ability.id, sheet: selectedPick.entryId },
      vsFacts,
    )
  }
  withoutRetiredSwitches()
  for (const { unit, vs, source } of others) {
    if (source) supportKeywords.push(source.keywords)
    const leads = attached.includes(unit.pickIndex)
    for (const ability of [...(source?.abilities ?? []), ...(source?.enhancements ?? [])]) {
      if (ability.kind === 'core' || ability.kind === 'faction') continue
      // A VS unit's abilities read as VS Data's combat reading states them, where it has one, as its own do.
      const stated = vs && ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : undefined
      const vsFacts = stated?.combat ? stated : undefined
      if (!ability.description && !vsFacts) continue
      add(
        {
          id: `roster:${ability.id}`,
          name: ability.name,
          source: source!.name,
          description: ability.description ?? '',
          scope: 'nearby',
          ...summaryOf(ability, data.picks[unit.pickIndex]!),
          ...(ability.kind === 'upgrade' && ability.source ? { appliedAs: [ability.source] } : {}),
          ...(sourcePicks ? { sourcePicks: [unit.pickIndex] } : {}),
        },
        // A rule of a character leading a unit asks of the unit they make, as whether it holds a Cult Demagogue, which the
        // sheet of the unit it leads holds no keyword for.
        { origin: 'support', attached: leads },
        { id: ability.id, sheet: data.picks[unit.pickIndex]!.entryId },
        vsFacts,
      )
    }
  }
  if (rules) {
    // Only the Detachments the list buys (`options`) bring rules and Stratagems.
    // A book's army rules, its Detachments' rules and their Stratagems are VS Data's records (`detachmentRecords`), each
    // read by its record's combat facts alone. A record whose own facts place it wholly outside a fight is left out, as the
    // rules version's cards were (`actsOutsideCombat`). Any other record without a reading is listed as not calculated: its
    // facts read a combat block VS Data never wrote as `combat: null`, so it reads as one VS Data holds back
    // (`UNREAD_COMBAT`), as does each placement a record's block reads nothing for (`withUnreadPlacements`).
    const factsOf = (id: string): TextFacts | undefined => vsRecordFactsOf(loaded, `ability:${id}`)
    // A rule VS Data says fights only by what it grants, each of which the unit's sheet already holds, is applied there, as
    // Heralds of the Throne's Fights First, which the catalogue gives an Emissaries Imperatus list's Custodes units.
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
    const grantsHeld = (facts: TextFacts) =>
      facts.noCombat &&
      facts.fightBlocks?.join() === 'grants' &&
      !facts.unreadEffects &&
      !facts.pickedGrants &&
      Boolean(facts.abilityGrants?.grants.length) &&
      facts.abilityGrants!.grants.every((grant) => {
        const given = 'written' in grant ? grant.written : grant.name
        return 'keyword' in grant && grant.keyword
          ? sheet.keywords.some((keyword) => same(keyword, given))
          : sheet.abilities.some((ability) => same(ability.name, given))
      })
    const recorded = (facts: TextFacts | undefined): (TextFacts & { combat: CombatFacts }) | null => {
      if (!facts) return { combat: UNREAD_COMBAT }
      if (actsOutsideCombat(facts) || grantsHeld(facts)) return null
      return { ...facts, combat: facts.combat ? withUnreadPlacements(facts.combat) : UNREAD_COMBAT }
    }
    // A unit's own copy of a record stands in for the record only where the record states a combat block, which the copy
    // then reads (`heldRecordCombat`), never its words.
    const readsOnSheet = (id: string) =>
      Boolean(factsOf(id)?.combat) &&
      sheet.abilities.some(
        (ability) =>
          recordOf(ability) === `ability:${id}` &&
          candidates.some((rule) => rule.id === `unit:${ability.id}` && (rule.reading?.compiled || rule.reading?.legacy.length)),
      )
    // Another member of the attached unit whose own sheet holds the record reads it there, and its copy can reach the
    // whole unit, so the army's copy on this member would count it twice.
    const heldByAttached = (id: string) =>
      Boolean(factsOf(id)?.combat) &&
      others.some(
        ({ unit, source }) =>
          attached.includes(unit.pickIndex) &&
          (source?.abilities ?? []).some((ability) => recordOf(ability, data.picks[unit.pickIndex]!.entryId) === `ability:${id}`),
      )
    // An army rule reaches the army's own units, never an ally's: Inquisitor Draxus leading Skitarii takes no Doctrina
    // Imperatives, though its record names no keyword for the units it reaches. A unit another faction's book holds is the
    // army's own where one of its army rules gives the unit the army's Faction keyword, as Cults of the Dark Gods gives a
    // Chaos Space Marines list's Khorne Berzerkers.
    const armyRules = vsArmyRules(loaded, data.catalogueId)
    const allied =
      Boolean(alliedSource(loaded, data.catalogueId, selectedPick.entryId)) && !joinsArmyByRule(loaded, data.catalogueId, sheet.keywords)
    // An army rule no datasheet prints reaches a unit through what its datasheet does print, as T'au Drones does through
    // each drone the unit fits: that wargear's own record reads what it does, and is listed as not calculated where it
    // reads nothing. Where the army rule's record reads nothing of its own, only the roles its words take, listing it too
    // would say again what the wargear says, on every unit, drones or none. One that reads any effect is kept.
    const printed = vsPrintedArmyRules(loaded)
    const readsOnlyThroughSheets = (id: string) => {
      const facts = factsOf(id)
      return Boolean(
        printed &&
        !printed.has(id) &&
        facts?.combat &&
        !facts.unreadEffects &&
        facts.combat.leaves.every((leaf) => !leaf.compiled && !leaf.legacy.length && leaf.shown === undefined),
      )
    }
    for (const rule of allied ? [] : armyRules) {
      if (readsOnlyThroughSheets(rule.id)) continue
      const facts = recorded(factsOf(rule.id))
      if (!facts) continue
      // Orders reach any unit an officer chooses, as the army's own rule, so every unit fields it and officers' own copies
      // step aside; any other army rule reaches the army's units as a Detachment's does, the placement VS Data reads it in
      // (its `army` contexts), unless the unit, or a member attached to it, prints it as its own ability and reads it there.
      const orders = Boolean(facts.combat?.judging.orders)
      if (!orders && (readsOnSheet(rule.id) || heldByAttached(rule.id))) continue
      add(
        {
          id: `army:${rule.id}`,
          name: rule.name,
          source: 'Army rule',
          description: '',
          scope: orders ? 'unit' : 'detachment',
          vsDataId: rule.id,
        },
        { origin: orders ? 'army' : 'listed' },
        undefined,
        facts,
      )
    }
    const written = options.flatMap((option) => vsDetachmentStratagems(loaded, rules, option.id))
    // A core Stratagem reads the VS Data record its key names, as a Detachment's does. One whose record writes no combat
    // block, as Rapid Ingress's, takes no part: every list holds the core Stratagems, and none of these changes an attack.
    const core = rules.core.flatMap((stratagem) => {
      const vsDataId = currentStratagemId(stratagem.key)
      return factsOf(vsDataId)?.combat ? [{ id: stratagem.key, name: stratagem.name, cp: stratagem.cp, vsDataId }] : []
    })
    for (const stratagem of [...written, ...core]) {
      // A Stratagem reads its combat by its VS Data record alone, as its rules do: one VS Data states takes no part is left
      // out, one it holds no reading for is not calculated. Its card gives its name and cost.
      const recordedFacts = recorded(factsOf(stratagem.vsDataId))
      if (recordedFacts === null) continue
      // A record's Stratagem fights in the phases its own effects reach, whatever phase its card is used in, as Black
      // Crusade, used in the Movement phase, keeps its shooting effects. One that states no effect is listed in both.
      const reached = recordedPhases(recordedFacts.combat)
      add(
        {
          id: `stratagem:${stratagem.id}`,
          name: stratagem.name,
          source: stratagem.cp === null ? 'Stratagem' : `${stratagem.cp} CP`,
          description: '',
          scope: 'stratagem',
          phases: reached.length ? reached : [...COMBAT_PHASES],
          vsDataId: stratagem.vsDataId,
        },
        { origin: 'listed' },
        undefined,
        recordedFacts,
      )
    }
    for (const option of options) {
      // The catalogue projects a detachment rule's always-on part under the detachment's name, or under the enhancement that brings a model into it.
      const appliedAs = [option.name, ...detachmentEnhancementNames(loaded, option.name)]
      // An aura VS Data records apart from the rule that grants it plays by its own record: VS Data keeps an effect the two
      // share on the aura's record alone, so neither counts it twice.
      for (const rule of vsDetachmentRecord(loaded, rules, option.id)?.rules ?? []) {
        // A rule held under another Army Faction than the list's, as Brood Brothers Auxilia's outside a GENESTEALER CULTS
        // army, does nothing in it (`vsDetachmentRules` leaves it out alike).
        if (outsideArmyFaction(loaded, data.catalogueId, factsOf(rule.id))) continue
        const facts = recorded(factsOf(rule.id))
        if (facts)
          add(
            {
              id: `detachment:${option.id}:${rule.name}`,
              name: rule.name,
              source: option.name,
              description: '',
              scope: 'detachment',
              appliedAs,
              vsDataId: rule.id,
            },
            { origin: 'listed' },
            undefined,
            facts,
          )
      }
    }
  }
  // A freeze keeps each unit's judged copy of a rule several bring, which a read keeps one of by its ID once the fallen
  // units' copies are left out, as this keeps the last (`frozenCombatants`).
  return sourcePicks ? candidates : [...byId(candidates).values()]
}

/**
 * A Damaged bracket named for the wounds its calculated choice holds for, where the printed name gives another range, as
 * Be'lakor's record reads its "1-6 wounds remaining" for 1-7: the simulator names a rule as it calculates it.
 */
function namedForItsRange(rule: CombatRule): CombatRule {
  const printed = /(\d+)[-–](\d+)( wounds remaining)$/i.exec(rule.name)
  if (!printed) return rule
  const ranges = new Set(
    combatRuleChoices(rule).flatMap(({ label }) => {
      const range = woundsRemainingRange(label)
      return range ? [`${range.min}-${range.max}`] : []
    }),
  )
  const [range] = ranges
  if (ranges.size !== 1 || range === `${printed[1]}-${printed[2]}`) return rule
  return { ...rule, name: `${rule.name.slice(0, printed.index)}${range}${printed[3]}` }
}
