import { distance } from 'fastest-levenshtein'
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
import { factsOnSheet, readText, type TextFacts } from '../core/textFacts'
import { recoveryIn, type CombatRecovery, type RecoveryReading } from '../core/combatRecovery'
import { heldRecordCombat } from './vsDataEffects'
import { abilityRecordFacts, vsHeldRuleFactsOf, vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'
import { actsOutsideCombat, FEEL_NO_PAIN_FACTS, recordedPhases, UNREAD_COMBAT, withUnreadPlacements } from './vsDataEffects'
import { COMBAT_PHASES } from '../core/combat'
import { titleCaseAbility } from './catalogueAbilityGrants'
import { abilityGrantsIn, allowancesIn, choicePicksIn, combatFactsIn, offeredOptionsOf } from './textFacts'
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
import { allowancesWhile, type BattleChoiceAllowance, type BattleChoicePick } from '../core/battleChoices'
import { datasheetCharacteristicKind, datasheetProfileKind, weaponPhase } from '../core/datasheetStructure'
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
import { carriedWargear, combatCarriers, type CombatCarrier, weaponProfiles } from '../core/combatLoadout'
import { normalizedName, normalizedNameVariants } from '../core/name'
import {
  onVsLines,
  vsCarriersFiring,
  vsCarriersOnBearerLines,
  vsCharacteristicGrants,
  vsDataFiring,
  vsGivenWeaponProfile,
  withBearerLines,
  withCatalogueChanges,
} from './vsCarrierProfiles'
import type { Datasheet } from '../contracts/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { detachmentKeywordsIn, unmetKeywordsAt, withoutUnmet } from './fieldedKeywords'
import { describeDatasheetAbilities, grantedArmyRuleOf } from './datasheetDescriptions'
import { routeSlug } from '../core/slug'
import { abilitySummaryRecords } from './abilitySummaryRecords'
import { detachmentEnhancementNames } from './catalogueDescriptions'
import { buildRosterPick, leadsInList, placedUnits, rosterDatasheetContext } from './rosterDatasheetContext'
import { vsDefinitionsOf, vsOwnSelections, vsPickKeywords, vsPickModelKeywords, vsUnitIdOf } from './vsDataBuild'
import { vsLinkedAbilities } from '../core/vsDataRoster'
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
import { normalizeCombatKeyword, WEAPON_ABILITY_KINDS } from '../core/combatKeywords'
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
  /** Absent where none: a device's frozen answer from before it was read holds none either. */
  battleChoicePicks?: BattleChoicePick[]
}
const datasheetReadOf = (loaded: LoadedCatalogue, combatant: ReturnType<typeof foughtCombatant>): DatasheetCombatant | null => {
  if (!combatant) return null
  return {
    ...readableCombatant(combatant),
    weaponAbilityRules: weaponAbilityRulesIn(loaded),
    battleChoiceAllowances: battleChoiceAllowancesFor(combatant, loaded),
    ...choicePicksOf(combatant, loaded),
  }
}

/**
 * The picks a unit's own abilities give, absent where none, for every read of a combatant: the simulator's catalogue
 * read of a list stands in for a battle's freeze, offline and before the freeze is in, so it must carry them too.
 */
export const choicePicksOf = (combatant: { selected: Datasheet }, loaded: Pick<LoadedCatalogue, 'index' | 'vsRoster'>) => {
  const picks = battleChoicePicksFor(combatant, loaded)
  return picks.length ? { battleChoicePicks: picks } : {}
}

/**
 * Whether a row is a core Feel No Pain, by its typed ability or its name, starred or not, which no record states
 * (`FEEL_NO_PAIN_FACTS`): one the catalogue built from words, or one VS Data types itself (`core-ability:`), which never
 * had words, as every row of a catalogue without the BSData tree is. Each is listed as the words read, for the defender.
 */
const wordedFeelNoPain = (ability: Pick<Datasheet['abilities'][number], 'id' | 'kind' | 'name' | 'core'>) =>
  ability.kind === 'core' && (ability.core?.ability === 'feel-no-pain' || /^feel\s+no\s+pain\b/.test(normalizeCombatKeyword(ability.name)))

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
      return ability.description ? allowancesIn(ability.description, factsOnSheet(facts, sheet.id), ability.id) : []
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
 * The picks of another rule's options that the unit's own abilities and enhancements give, each with the one giving it,
 * read as `battleChoiceAllowancesFor` reads allowances. Only the unit's own: a leader's pick for its unit is the attached
 * unit's one pick, so each member's combatant holding it would read as several.
 */
function battleChoicePicksFor(combatant: { selected: Datasheet }, loaded: Pick<LoadedCatalogue, 'index' | 'vsRoster'>): BattleChoicePick[] {
  const sheet = combatant.selected
  const facts = factsOnSheet(loaded.index.textFacts, sheet.id)
  return uniqueBy(
    [...sheet.abilities, ...(sheet.enhancements ?? [])].flatMap((ability) => {
      const recorded = abilityRecordFacts(loaded, ability, sheet.id)
      const picks = recorded
        ? (recorded.choicePicks ?? [])
        : ability.description
          ? choicePicksIn(ability.description, facts, ability.id)
          : []
      return picks.map((pick) => ({ ...pick, source: ability.name }))
    }),
    (pick) => JSON.stringify(pick),
  )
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
 * A weapon profile's name as either source prints it, so the two can be matched: sources that mark a mode, dash or bracket
 * it ("Plasma pistol (Supercharge)"), name a Hunter mode by its targets or not ("Choppa - Hunter (Hunter: MONSTER/VEHICLE)",
 * "Choppa HUNTER:Monster/Vehicle"), and case their letters apart.
 */
const printedName = (name: string) =>
  name
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s*\(([^)]+)\)\s*$/, ' - $1')
    .replace(/\s*[-–—]\s+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(?: - hunter)?(?: - | )hunter: ?[^-]*$/, ' - hunter')

/** A printed name without its spaces and marks, as "Kratos battlecannon (Piercing)" and "Kratos Battle Cannon - Piercing". */
const squashedName = (name: string) => printedName(name).replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * A weapon's words without its mode, articles or plurals, as "The Axe of Morkai" and "➤ Axe Morkai - Strike" both name
 * one, and "Twin Power Fists" and "Twin power fist".
 */
const weaponWords = (name: string) =>
  printedName(name)
    .replace(/ - .*$/, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !['the', 'of', 'a', 'an'].includes(word))
    .map((word) => word.replace(/s$/, ''))
    .toSorted((left, right) => left.localeCompare(right))
    .join(' ')

/** A profile's mode as either source prints it, "" where it names none. */
const modeName = (name: string) => printedName(name).split(' - ').slice(1).join(' - ')

/** A model's name as either source prints it, without a `[Legends]` or other bracketed mark or plurals, as "Aggressors". */
const carrierName = (name: string) =>
  printedName(name.replace(/\s*\[[^\]]*\]\s*$/, ''))
    .split(' ')
    .map((word) => word.replace(/s$/, ''))
    .join(' ')

/**
 * An ability's name as either source prints it, without its bracketed marks or plurals, as "Infectious Murder‑madness
 * (Aura)" and "Infectious Murder-Madness", or "Bomb Squig (Once per turn, twice per battle, per unit)" and "Bomb Squigs".
 */
const abilityName = (name: string) =>
  name
    .replace(/(\s*[([][^)\]]*[)\]])+\s*$/, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => word.replace(/s$/, ''))
    .join('')

/**
 * Whether two abilities' names are one ability's as either source prints it: alike (`abilityName`), or a letter or two
 * apart ("Aqullon Optics", "Aquilon Optics"), or `loosely`, one part of the other ("Destroyer Hive", "The Destroyer Hive").
 */
const sameAbility = (left: string, right: string, loosely = false) => {
  const [mine, other] = [abilityName(left), abilityName(right)]
  if (!mine || !other) return false
  return distance(mine, other) <= 2 || (loosely && (mine.includes(other) || other.includes(mine)))
}

/** The characteristics of a weapon a profile that lacks one cannot fight with. */
const FIGHTING = new Set(['Range', 'A', 'S', 'AP', 'D'])

type SheetProfile = Datasheet['profiles'][number]
type CarriedWeapon = CombatCarrier['weapons'][number]

/**
 * `ours`, VS Data's profiles of one weapon, each with the one of `theirs`, the catalogue's of it, that prints the same
 * mode: by name, by its letters alone, by a mode one names in short ("overcharge", "overcharged"), and the one of each
 * left, as VS Data's "Ranged" for the catalogue's unnamed profile or "Scythe of Dust" for "Weapons of the Final Triarch".
 */
function sameModes(ours: readonly SheetProfile[], theirs: readonly SheetProfile[]) {
  const paired = new Map<SheetProfile, SheetProfile>()
  const free = (profile: SheetProfile) => ![...paired.values()].includes(profile)
  const tests = [
    (left: SheetProfile, right: SheetProfile) => printedName(left.name) === printedName(right.name),
    (left: SheetProfile, right: SheetProfile) => squashedName(left.name) === squashedName(right.name),
    (left: SheetProfile, right: SheetProfile) => {
      const [mine, other] = [modeName(left.name), modeName(right.name)]
      return (
        weaponWords(left.name) === weaponWords(right.name) &&
        mine !== '' &&
        other !== '' &&
        (mine.startsWith(other) || other.startsWith(mine))
      )
    },
  ]
  for (const test of tests)
    for (const profile of ours) {
      if (paired.has(profile)) continue
      // A melee profile pairs only with a melee one, as Hellflayers' Lashes of torment print a ranged and a melee profile of
      // one name.
      const found = theirs.find((other) => free(other) && samePhase(profile, other) && test(profile, other))
      if (found) paired.set(profile, found)
    }
  const unpaired = ours.filter((profile) => !paired.has(profile))
  const left = theirs.filter(free)
  if (unpaired.length === 1 && left.length === 1 && samePhase(unpaired[0]!, left[0]!)) paired.set(unpaired[0]!, left[0]!)
  return paired
}

/** Whether two weapon profiles attack in one phase, ranged or melee. */
const samePhase = (left: SheetProfile, right: SheetProfile) => weaponPhase(left.type) === weaponPhase(right.type)

/**
 * The profiles of each weapon a datasheet can print: as its default loadout prints them, with the changes the wargear
 * and abilities that loadout holds make to them, as a Corvus Blackstar's Auspex Array gives the twin lascannon it can
 * take Ignores Cover; else as the datasheet prints them alone.
 */
function everyPrinted(loadout: Datasheet | null, alone: Datasheet | null): SheetProfile[] {
  const printed = (loadout?.profiles ?? []).filter(isWeaponProfile)
  const named = new Set(printed.map((profile) => weaponWords(profile.name)))
  return [...printed, ...(alone?.profiles ?? []).filter((profile) => isWeaponProfile(profile) && !named.has(weaponWords(profile.name)))]
}

/**
 * A VS pick on VS Data's lines, in the order its datasheet prints them (`inPrintedOrder`), from `printed`, the catalogue's
 * datasheet of the unit at its default loadout, `every`, the profiles of each weapon the datasheet can print (`everyPrinted`), and
 * `catalogue`, the carriers its default tree fields, which match each model to the catalogue's. Each line takes the
 * changes the catalogue makes to the profile it prints as, as a unit's abilities make to its weapons
 * (`withCatalogueChanges`).
 *
 * #184 in richardsolomou/richardsolomou-hedge: VS Data fills these before the cut-over, and these fallbacks go. What VS
 * Data lacks of the datasheet, the catalogue's gives: a weapon a model carries with no line, a characteristic a line
 * leaves out, a mode of a weapon, a model's own print of a weapon VS Data prints once, and an ability.
 */
function asPrinted(
  fielded: { sheet: Datasheet; carriers: CombatCarrier[] },
  printed: Datasheet | null,
  every: readonly SheetProfile[],
  catalogue: readonly CombatCarrier[],
  unread: (ability: Datasheet['abilities'][number]) => boolean,
  fights: (ability: Datasheet['abilities'][number]) => boolean,
  decided: (ability: AbilityNamed) => boolean,
  order: VsPrintedOrder,
) {
  // A wargear ability the default loadout prints, of wargear a choice gave up, as a Chaos Thunderhawk's cluster bombs
  // that its hellstrike missile battery replaces, isn't the pick's.
  const carried = new Set(fielded.carriers.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.wargear ?? [])))
  const givenUp = (ability: Datasheet['abilities'][number]) => {
    const wargear = ability.kind === 'wargear' ? order.wargear.get(weaponWords(ability.name)) : undefined
    return wargear !== undefined && !carried.has(wargear)
  }
  const abilities = printedAbilities(fielded.sheet.abilities, printed, unread, fights, decided, givenUp)
  const shown = (printed?.profiles ?? []).filter(isWeaponProfile)
  const ownById = new Map(fielded.sheet.profiles.filter(isWeaponProfile).map((profile) => [profile.id, profile]))
  // A line VS Data prints for an ability in brackets, as a Crucible Sentinel Commander's "Power fist (Martial Zealot)",
  // fires only while the model holds that ability, where VS Data's links decide it: VS Data gives the weapon the line
  // whichever of its abilities a choice leaves the model.
  const linedFires = (id: string) => {
    const ability = ownById.get(id)?.name.match(/\(([^)]+)\)\s*$/)?.[1]
    return !ability || !decided({ name: ability }) || fielded.sheet.abilities.some((held) => sameAbility(held.name, ability))
  }
  // A datasheet that prints no weapon at all, as none does with no catalogue tree, fills in nothing, but still fires a
  // bracketed ability's line only while the model holds it. One whose default loadout prints none still fills from every
  // weapon it can print, as a Crucible Flawless Champion's melee choices take the Precision the model gives them.
  if (!shown.length && !every.length) {
    const carriers = fielded.carriers.map((carrier) => ({
      ...carrier,
      weapons: carrier.weapons.map((weapon) =>
        weapon.profileIds ? { ...weapon, profileIds: weapon.profileIds.filter(linedFires) } : weapon,
      ),
    }))
    return inPrintedOrder({ ...fielded, carriers, sheet: { ...fielded.sheet, abilities } }, order)
  }
  const shownById = new Map(shown.map((profile) => [profile.id, profile]))
  // Each model with the catalogue's model of its name, the one of them that carries the same weapons where a choice splits
  // them, as a Devastator Centurion who swaps his bolters for a missile launcher; else the one that carries the same
  // weapons, else the same weapons but those VS Data prints no line for, as a Corsair Voidscarred's Faolchú; else the
  // only one.
  const sameWeapons = (left: CombatCarrier, right: CombatCarrier) =>
    JSON.stringify(left.weapons.map((weapon) => weaponWords(weapon.name)).toSorted((a, b) => a.localeCompare(b))) ===
    JSON.stringify(right.weapons.map((weapon) => weaponWords(weapon.name)).toSorted((a, b) => a.localeCompare(b)))
  const named = new Set(
    catalogue.filter((entry) => fielded.carriers.some((carrier) => carrierName(entry.name) === carrierName(carrier.name))),
  )
  const linedWeaponsOf = (carrier: CombatCarrier) => ({
    ...carrier,
    weapons: carrier.weapons.filter((weapon) => weapon.profileIds?.some((id) => ownById.has(id))),
  })
  const modelOf = (carrier: CombatCarrier) => {
    const alike = catalogue.filter((entry) => carrierName(entry.name) === carrierName(carrier.name))
    return (
      alike.find((entry) => sameWeapons(entry, carrier)) ??
      alike[0] ??
      catalogue.find((entry) => !named.has(entry) && sameWeapons(entry, carrier)) ??
      catalogue.find((entry) => !named.has(entry) && sameWeapons(entry, linedWeaponsOf(carrier))) ??
      (catalogue.length === 1 ? catalogue[0] : undefined)
    )
  }
  // The one weapon a model carries that the catalogue's model of it names nothing alike stands for the one weapon that
  // model holds that no weapon of VS Data's models names alike, as Canis Wolfborn's "Crushing teeth and jaws" for the
  // catalogue's "Teeth and claws" (#184: it fires those) and the Ironclad Dreadnought's "Dreadnought combat weapon" for
  // its "Dreadnought Fist" (it takes that one's place), as a Scout Biker Sergeant's power fist for the bolt pistol his
  // squadmates keep. One VS Data prints no line for can't stand for a weapon another of its models carries: that is that
  // model's, as the hyperphase weapons a Skorpekh Destroyer's Plasmacyte does not stand for.
  const everyWeapon = new Set(fielded.carriers.flatMap((carrier) => carrier.weapons.map((held) => weaponWords(held.name))))
  const renamed = (carrier: CombatCarrier, weapon: CarriedWeapon) => {
    const ours = weapon.profileIds?.some((id) => ownById.has(id))
      ? new Set(carrier.weapons.map((held) => weaponWords(held.name)))
      : everyWeapon
    const theirs = (modelOf(carrier)?.weapons ?? []).map((held) => weaponWords(held.name))
    const unmatched = carrier.weapons.filter((held) => !theirs.includes(weaponWords(held.name)))
    // A weapon VS Data names for the unit is no other's print: the default loadout's model of it holds one a choice gave
    // up, as the master-crafted bolter of a Captain who took a relic shield in its place.
    const left = theirs.filter((words) => !ours.has(words) && !order.named.has(words))
    return unmatched.length === 1 && unmatched[0] === weapon && left.length === 1 ? left[0] : undefined
  }
  const theirWeapon = (carrier: CombatCarrier, weapon: CarriedWeapon) => {
    const held = modelOf(carrier)?.weapons ?? []
    return (
      held.find((other) => weaponWords(other.name) === weaponWords(weapon.name)) ??
      held.find((other) => weaponWords(other.name) === renamed(carrier, weapon))
    )
  }
  // The catalogue's profiles of a weapon: those its model's weapon fires, else those the datasheet prints of its name. A
  // weapon VS Data prints a line for prints as the catalogue's weapon it stands for only where one name holds the other's
  // words, as the Harpy's Stranglethorn cannon for its Twin stranglethorn cannon: where a choice puts another weapon on the
  // catalogue's model, as a missile launcher on the Devastator Centurion Sergeant, that weapon is not its print.
  const within = (some: string, whole: string) => some.split(' ').every((word) => whole.split(' ').includes(word))
  const printedOf = (carrier: CombatCarrier, weapon: CarriedWeapon) => {
    const lined = weapon.profileIds?.some((id) => ownById.has(id))
    const standsFor = theirWeapon(carrier, weapon)
    const [own, its] = [weaponWords(weapon.name), standsFor && weaponWords(standsFor.name)]
    const theirs = !lined || (its && (within(own, its) || within(its, own))) ? standsFor : undefined
    const fires = (theirs?.profileIds ?? []).flatMap((id) => shownById.get(id) ?? [])
    if (fires.length) return fires
    const words = theirs ? weaponWords(theirs.name) : weaponWords(weapon.name)
    // One a choice gives, which the default loadout doesn't print, as a Long Fang Pack Leader's plasma gun, prints as the
    // datasheet prints it among every weapon it can take.
    const alike = (profile: SheetProfile) => weaponWords(profile.name) === words
    const printedAlike = shown.filter(alike)
    return printedAlike.length ? printedAlike : every.filter(alike)
  }
  // Each of VS Data's lines with the profile it prints as, for each model that carries it.
  const asShown = new Map<string, SheetProfile[]>()
  const modes = fielded.carriers.map((carrier) =>
    carrier.weapons.map((weapon) => {
      const ours = (weapon.profileIds ?? []).filter(linedFires).flatMap((id) => ownById.get(id) ?? [])
      const theirs = printedOf(carrier, weapon)
      const paired = sameModes(ours, theirs)
      for (const [line, profile] of paired) asShown.set(line.id, [...(asShown.get(line.id) ?? []), profile])
      return { ours, theirs, paired }
    }),
  )
  const shownAs = (profile: SheetProfile) =>
    asShown.get(profile.id)?.[0] ??
    shown.find((entry) => samePhase(entry, profile) && printedName(entry.name) === printedName(profile.name)) ??
    shown.find((entry) => samePhase(entry, profile) && squashedName(entry.name) === squashedName(profile.name))
  const fighting = (profile: SheetProfile) => JSON.stringify(profile.values.map(({ name, value }) => [name, value]))
  // #184: a characteristic VS Data's line of a weapon leaves out, from the profile it prints as.
  const filled = fielded.sheet.profiles.map((profile) => {
    const own = isWeaponProfile(profile) ? shownAs(profile) : undefined
    if (!own) return profile
    const lacking = own.values.some(
      (value) =>
        FIGHTING.has(value.name) && value.value !== '' && !profile.values.some((held) => held.name === value.name && held.value !== ''),
    )
    const whole = lacking
      ? {
          ...profile,
          values: own.values.map((value) => profile.values.find((held) => held.name === value.name && held.value !== '') ?? value),
        }
      : profile
    return withCatalogueChanges(whole, own)
  })
  const filledById = new Map(filled.map((profile) => [profile.id, profile]))
  const added: SheetProfile[] = []
  const add = (profile: SheetProfile) => {
    if (!added.includes(profile)) added.push(profile)
    return profile.id
  }
  const armed = fielded.carriers.map((carrier, at) => ({
    ...carrier,
    weapons: carrier.weapons.map((weapon, step) => {
      const { ours, theirs, paired } = modes[at]![step]!
      // #184: a weapon VS Data prints no line for fires the datasheet's profiles of it.
      if (!weapon.profileIds?.some((id) => ownById.has(id))) return theirs.length ? { ...weapon, profileIds: theirs.map(add) } : weapon
      const profileIds = weapon.profileIds.filter(linedFires).map((id) => {
        const line = ownById.get(id)
        const profile = line && paired.get(line)
        // #184: a model the datasheet prints its own profile of a weapon for, as a Stormboyz Nob's Slugga without the
        // Stormboys' Lethal Hits, where VS Data prints one line for both, fires its own.
        const split = profile && new Set(asShown.get(id)!.map(fighting)).size > 1
        return split &&
          fighting(profile) !== fighting(filledById.get(id)!) &&
          asShown.get(id)!.some((other) => fighting(other) === fighting(filledById.get(id)!))
          ? add(profile)
          : id
      })
      // #184: a mode of the weapon the datasheet prints and VS Data has no line for, as a Hunter mode, where each line VS
      // Data does print is one of the datasheet's modes. A line that is none prints the weapon otherwise, as the app's one
      // Titanic ghostglaive profile for the Wraithknight's Strike and Sweep, and the weapon fires VS Data's lines alone. A
      // profile of the name of one paired is another model's print of the weapon, as a Troupe's Shuriken Pistols, not a mode.
      const printings = new Set([...paired.values()].map((profile) => printedName(profile.name)))
      const missing = ours.every((line) => paired.has(line)) ? theirs.filter((profile) => !printings.has(printedName(profile.name))) : []
      return { ...weapon, profileIds: [...profileIds, ...missing.map(add)] }
    }),
  }))
  return inPrintedOrder({ sheet: { ...fielded.sheet, profiles: [...filled, ...added], abilities }, carriers: armed }, order)
}

/**
 * A VS pick's weapons in the order its datasheet prints them (`unit.weapons`), each weapon's modes in theirs
 * (`wargear.profiles`), as the simulator lists them: a profile VS Data prints no line for fires after the modes of the
 * weapon it stands for, and a weapon VS Data orders none of, after those it does. Each weapon is counted from the models
 * that hold it (`loadoutSheet`), as a VS pick's sheet is.
 */
function inPrintedOrder(fielded: { sheet: Datasheet; carriers: CombatCarrier[] }, order: VsPrintedOrder) {
  const weaponAt = (weapon: CarriedWeapon) => {
    const at = order.weapons.indexOf(weapon.wargear?.[0] ?? '')
    return at < 0 ? order.weapons.length : at
  }
  const modeAt = (weapon: CarriedWeapon, id: string) => {
    const modes = order.modes(weapon.wargear?.[0] ?? '')
    const at = modes.indexOf(id)
    return at < 0 ? modes.length + (weapon.profileIds ?? []).indexOf(id) : at
  }
  const carriers = fielded.carriers.map((carrier) => ({
    ...carrier,
    weapons: carrier.weapons
      .toSorted((left, right) => weaponAt(left) - weaponAt(right))
      .map((weapon) =>
        weapon.profileIds
          ? { ...weapon, profileIds: weapon.profileIds.toSorted((left, right) => modeAt(weapon, left) - modeAt(weapon, right)) }
          : weapon,
      ),
  }))
  // Each profile where the first weapon that fires it stands; one no model fires keeps its place after them.
  const place = new Map<string, readonly [number, number]>()
  for (const carrier of carriers)
    for (const weapon of carrier.weapons)
      for (const id of weapon.profileIds ?? []) if (!place.has(id)) place.set(id, [weaponAt(weapon), modeAt(weapon, id)])
  const placeOf = (profile: SheetProfile) => place.get(profile.id) ?? [Infinity, Infinity]
  const ordered = fielded.sheet.profiles.filter(isWeaponProfile).toSorted((left, right) => {
    const [[weapon, mode], [otherWeapon, otherMode]] = [placeOf(left), placeOf(right)]
    return weapon - otherWeapon || mode - otherMode
  })
  return {
    sheet: loadoutSheet(
      { ...fielded.sheet, profiles: fielded.sheet.profiles.filter((profile) => !isWeaponProfile(profile)) },
      ordered,
      carriers,
    ),
    carriers,
  }
}

/**
 * A VS unit's weapons and each weapon's modes in the order its datasheet prints them (`inPrintedOrder`), the words of
 * each of those weapons' names (`weaponWords`), and every wargear its models start with or can take, by those words.
 */
type VsPrintedOrder = {
  weapons: readonly string[]
  modes: (wargear: string) => readonly string[]
  named: ReadonlySet<string>
  wargear: ReadonlyMap<string, string>
}

const vsPrintedOrder = (loaded: LoadedCatalogue, unit: string): VsPrintedOrder => {
  const definitions = vsDefinitionsOf(loaded)
  const weapons = definitions?.get('unit', unit)?.data.weapons ?? []
  const wordsOf = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const name = definitions?.get('wargear', id)?.name
      return name ? [[weaponWords(name), id] as const] : []
    })
  const held = (definitions?.modelsOf(unit) ?? []).flatMap((model) => Object.keys(model.data.wargear))
  return {
    weapons,
    modes: (wargear) => definitions?.get('wargear', wargear)?.data.profiles ?? [],
    named: new Set(wordsOf(weapons).map(([words]) => words)),
    wargear: new Map([...wordsOf(held), ...wordsOf(weapons)]),
  }
}

/** A VS pick's abilities, with what the catalogue's datasheet prints of them that VS Data lacks (`asPrinted`). */
function printedAbilities(
  held: Datasheet['abilities'],
  printed: Datasheet | null,
  unread: (ability: Datasheet['abilities'][number]) => boolean,
  fights: (ability: Datasheet['abilities'][number]) => boolean,
  decided: (ability: AbilityNamed) => boolean,
  givenUp: (ability: Datasheet['abilities'][number]) => boolean,
) {
  // #184: an ability of the datasheet that reads as combat (`fights`) and VS Data has none of the name of, as a
  // Deathwing Strikemaster's Tactical Precision, or gives no combat reading of (`unread`), as Longstrike's Armour Hunter.
  // An invulnerable save VS Data gives the unit's lines (`withSaves`), not an ability.
  const theirs = (printed?.abilities ?? []).filter(
    (ability) =>
      (ability.kind === 'datasheet' || ability.kind === 'wargear') &&
      !/invulnerable save/i.test(ability.name) &&
      fights(ability) &&
      !givenUp(ability),
  )
  return [
    ...held.map((ability) => {
      const printedAbility = theirs.find((entry) => sameAbility(entry.name, ability.name))
      return printedAbility && unread(ability) ? printedAbility : ability
    }),
    // Loosely, so none VS Data holds under a longer or shorter name is held twice. One VS Data's links decide for the unit
    // (`decided`) it holds only as they say, as a Crucible Sentinel Commander's Martial Zealot, which a pick that takes
    // Dauntless Veteran in its place leaves off.
    ...theirs.filter((ability) => !decided(ability) && !held.some((own) => sameAbility(own.name, ability.name, true))),
  ]
}

/**
 * A VS pick's datasheet and carriers as the simulator fields them: each carried weapon names the profiles it fires and
 * the datasheet counts each weapon from the carriers VS Data fields. A unit the catalogue builds, as a pick whose saved VS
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
  printedFor: (everyWeapon?: boolean) => Datasheet | null,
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
  const onLines = onVsLines(
    loaded.vsProfiles,
    catalogueId,
    linesEntry,
    { ...armed, sheet: withBearerLines(armed.sheet, printed) },
    vsCharacteristicGrants(loaded),
  )
  // Its tree gives it no lines: VS Data gives the order its datasheet prints its weapons in, and the datasheet the
  // catalogue prints of it, read as its sheet is, the changes its abilities make to them and what VS Data's lines lack of
  // one (`asPrinted`).
  const lined = own
    ? asPrinted(
        onLines,
        printedFor(),
        everyPrinted(printedFor(true), datasheetIn(loaded, catalogueId, entryId)),
        catalogue(),
        (ability) => Boolean(ability.vsDataId) && !vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`)?.combat,
        // A printed ability fights by its words; one printed without words, by the record its profile is on this datasheet,
        // as a Fortification profile reads the record VS Data aliases it to.
        (ability) =>
          ability.description
            ? Boolean(combatFactsIn(ability.description, factsOnSheet(loaded.index.textFacts, entryId), ability.id))
            : Boolean(vsHeldRuleFactsOf(loaded, ability.id, entryId)?.combat),
        decidedBy(loaded, built.unit.unit, entryId),
        vsPrintedOrder(loaded, built.unit.unit),
      )
    : onLines
  // A unit no datasheet prints stands on VS Data's lines alone, each model on its own (`vsOnlyCarriers`).
  const lines = own || (printedSheet ? undefined : vsOnlyLines(loaded, catalogueId, entryId))
  return lines && lined.carriers ? { ...lined, carriers: vsOnlyCarriers(lines, lined.carriers, lined.sheet.profiles) } : lined
}

/** An ability as `decidedBy` reads it: by its name, and by its records where it has them. */
type AbilityNamed = Pick<Datasheet['abilities'][number], 'name'> & Partial<Pick<Datasheet['abilities'][number], 'id' | 'vsDataId'>>

/**
 * Whether VS Data's links decide a catalogue ability for a VS unit: its record, or its name, is one the unit holds or a
 * choice of it gives (`vsLinkedAbilities`), so the catalogue's default is no fallback for one a choice leaves off.
 */
function decidedBy(loaded: LoadedCatalogue, unit: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const links = loaded.vsRoster?.abilities
  const linked = definitions ? vsLinkedAbilities(definitions, unit) : new Set<string>()
  let names: string[] | undefined
  return (ability: AbilityNamed) => {
    const record =
      ability.vsDataId ?? (ability.id && links && vsDataRecordOfBsdata(links.records, ability.id, entryId)?.replace(/^ability:/, ''))
    if (record && linked.has(record)) return true
    names ??= [...linked].map((id) => links?.names[id] ?? id)
    return names.some((name) => sameAbility(name, ability.name))
  }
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
  // The datasheet the catalogue prints of a pick as its own choices make it, which no leader or Detachment changes, a VS
  // pick's at its default loadout: a VS pick takes what they give from their rules (`asPrinted`).
  const printedAlone = (pick: RosterPick, everyWeapon = false) => {
    const alone = rosterDatasheetContext(loaded, { ...data, detachmentIds: [], picks: [{ ...pick, attachedTo: undefined }], pickIndex: 0 })
    return datasheetIn(
      loaded,
      data.catalogueId,
      pick.entryId,
      alone && { ...alone, forCombat: true, ...(everyWeapon ? { everyWeapon } : {}) },
    )
  }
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
    (everyWeapon) => printedAlone(selectedPick, everyWeapon),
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
        (everyWeapon) => printedAlone(pick, everyWeapon),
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
    // A pick no catalogue tree defines, as a unit only VS Data defines or any pick of a rules version with no tree, has no
    // catalogue keywords; its VS pick's are its own, the ones its list gives it among them.
    if (!loaded.index.definitions.has(pick.entryId)) return vsKeywordsAt(loaded, data, context, index) ?? undefined
    const catalogueId = pick.catalogueId ?? data.catalogueId
    const ids = remember(keywordIds, catalogueId, () =>
      keywordIdsBySelection(context.selections, loaded.index, { primaryCatalogueId: catalogueId }),
    )
    return given(withoutUnmet(keywordNames(ids[unit.selectionIndex] ?? [], loaded.index), unmetKeywordsAt(loaded, data, context, index)))
  })
  // Each pick's VS Data unit as the list's book names it, which its attachments are matched by (`AttachmentParty.vsUnit`).
  const unitIdsOf = (picks: readonly { entryId: string }[]) => picks.map((pick) => loaded.vs?.saved.unit(data.catalogueId, pick.entryId))
  // Each pick no catalogue tree defines by its VS Data name, which no catalogue datasheet gives it, as pricing's check
  // reads it.
  const unitNamesOf = (picks: readonly { entryId: string }[]) =>
    picks.map((pick) => {
      const unit = !loaded.index.definitions.has(pick.entryId) ? vsOnlyUnitOf(loaded, data.catalogueId, pick.entryId) : undefined
      return unit && vsUnitName(unit)
    })
  const hostIndex = attachmentHost(data.picks, data.pickIndex)
  const hostPick = data.picks[hostIndex]!
  const hostSheet = hostIndex === data.pickIndex ? sheet : companions.find((member) => member.pickIndex === hostIndex)?.selected
  // A joiner no catalogue tree defines, as a unit only VS Data defines or any of a rules version with no tree, joins as it
  // is first added to a list, by its first VS pick, and is checked by its own selections alone (`vsOwnSelections`), so a
  // condition on its wargear is judged on what that pick carries.
  const vsOnlyPick = (entryId: string) => {
    const vs = !loaded.index.definitions.has(entryId) ? vsFirstPickOf(loaded, data, entryId) : undefined
    return vs ? { vs } : {}
  }
  const candidateSelection = (entryId: string, built: NonNullable<ReturnType<typeof buildRosterPick>>) =>
    built.selection ?? (built.vs && !loaded.index.definitions.has(entryId) ? vsOwnSelections(loaded, entryId, built.vs) : undefined)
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
    {
      scope: 'unit' as const,
      pickIndex: -1,
      sheet: sheet.id,
      name: sheet.name,
      abilities: [...sheet.abilities, ...(sheet.enhancements ?? [])],
    },
    ...others
      .flatMap(({ unit, sheet: entryId, source }) =>
        source
          ? [
              {
                scope: scopeOf(unit.pickIndex),
                pickIndex: unit.pickIndex,
                sheet: entryId,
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
  // A rule VS Data records as returning destroyed models (`restores`) restores between turns in a way no recovery reads,
  // whether its words or its record alone are read.
  const recordedRecovery = (facts: TextFacts | undefined): RecoveryReading | null =>
    facts?.recovery ?? (facts?.modelReturns ? { unread: true } : null)
  // A unit's own VS rule that types no heal but names another rule, kept until the rules it heals by are known.
  const referring: { name: string; source: string; references: string[] }[] = []
  for (const holder of holders)
    for (const ability of holder.abilities) {
      const own = holder.scope !== 'nearby'
      // A VS sheet's rule prints no words (`vsOnlySheet`), so it heals by its VS Data record alone.
      const record = !ability.description && ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : undefined
      const reading = namedRecovery(
        loaded,
        ability.description
          ? readText(ability.description, factsOnSheet(loaded.index.textFacts, holder.sheet), recoveryIn, recordedRecovery, ability.id)
          : recordedRecovery(record),
      )
      if (!reading) {
        if (own && record?.references?.length) referring.push({ name: ability.name, source: holder.name, references: record.references })
        continue
      }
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
  // A VS rule naming one the unit heals by changes how it heals, as Their Number is Legion changes the Necron Warriors'
  // Reanimation Protocols roll, in a way its record types no field for: unread, as its words are on a catalogue sheet.
  const healsBy = new Set(rules.filter((rule) => rule.scope !== 'nearby').map((rule) => rule.name))
  for (const { references, ...rule } of referring) if (references.some((name) => healsBy.has(name))) unread.push(rule)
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
    return [
      {
        unit,
        sheet: pick.entryId,
        vs: vs || isVsOnlyEntry(pick.entryId) || Boolean(own),
        source: read && keywords ? { ...read, keywords } : read,
      },
    ]
  })
  const unitKeywords = [
    ...new Set([
      ...sheet.keywords,
      ...others.flatMap(({ unit, source }) => (attached.includes(unit.pickIndex) ? (source?.keywords ?? []) : [])),
    ]),
  ]
  return { attached, others, unitKeywords }
}

/**
 * The combat of a rule VS Data has no reading of yet: no record, or one without a combat block. It reads as
 * `UNREAD_COMBAT` does, but is its own object, so a rule reading it is told apart as a data gap (`CombatRule.unrecorded`)
 * from one whose block VS Data holds back, which reads `UNREAD_COMBAT` itself.
 */
const UNRECORDED_COMBAT: CombatFacts = { ...UNREAD_COMBAT }

/**
 * A unit's own VS Data ability by its record, told apart as the army's rules are: one VS Data never wrote, or wrote no
 * combat block for, reads `UNRECORDED_COMBAT`, so it is listed as not calculated, as a data gap, rather than dropped. A
 * record VS Data says takes no part (`noCombat`), or whose facts place it outside a fight (`actsOutsideCombat`), keeps
 * its `combat: null` and stays out; one whose block VS Data holds back reads `UNREAD_COMBAT`, recorded, so no gap.
 */
const ownRecordFacts = (facts: TextFacts | undefined): TextFacts =>
  !facts
    ? { combat: UNRECORDED_COMBAT }
    : !facts.combat && !facts.noCombat && !actsOutsideCombat(facts)
      ? { ...facts, combat: UNRECORDED_COMBAT }
      : facts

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
  const supportKeywords: CombatRuleJudge['supportKeywords'][number][] = [{ keywords: sheet.keywords }]
  const models = context.unitSelections.find((unit) => unit.pickIndex === data.pickIndex)?.models
  // The wargear each line of a VS pick's models carries, which settles a choice of its own rules that needs some.
  const vsCarriers = context.vsUnits[data.pickIndex!]?.carriers
  const carried = vsCarriers && carriedWargear(vsCarriers)
  /**
   * A rule's combat by its own VS Data record, by the ID of the rule or profile `holder` on its datasheet
   * (`heldRecordCombat`). A record stating no combat block, as an Enhancement's conditional save, is no word that the
   * rule takes no part, so the simulator keeps listing it as not calculated.
   */
  const recordedCombat = (description: string, holder?: Holder) =>
    heldRecordCombat(
      holder && vsHeldRuleFactsOf(loaded, holder.id, holder.sheet),
      combatFactsIn(description, factsOnSheet(loaded.index.textFacts, holder?.sheet), holder?.id),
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
      ...(carried && judge.origin === 'own' ? { carried } : {}),
    }
    // Every unit's keywords are known only once the roster is read; `supportKeywords` fills as it is.
    const placement: CombatRuleJudge = { ...judge, keywords, unitKeywords, supportKeywords }
    const recorded = vsFacts ? vsFacts.combat : recordedCombat(rule.description, holder)
    // A token or VS Data ability without combat facts does something unknown, which the simulator lists as not calculated.
    if (recorded === undefined && (vsFacts || hasTextTokens(rule.description))) {
      candidates.push({ ...placed, keywords: sheet.keywords, unrecorded: true })
      return
    }
    // A record VS Data never wrote, or wrote no combat block for, reads as `UNRECORDED_COMBAT`, a data gap; one whose block
    // VS Data holds back, or that states effects elsewhere (`withUnreadPlacements`), is recorded, so no gap.
    const judged = judgedCombatRule(
      recorded === UNRECORDED_COMBAT ? { ...placed, unrecorded: true } : placed,
      placement,
      recorded === undefined ? undefined : recordedCombatText(recorded),
    )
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
  /**
   * The record a granted ability the catalogue prints no words for stands for by its name: the army rule's it names, as
   * Disciples of Be'lakor grants Dark Pacts (`grantedArmyRuleOf`), else the core rule's, as a rule granting Stealth
   * outright gives the Benefit of Cover. A chip the catalogue stars beside its condition holds only under its grant's
   * condition or while an option is chosen, and stands for none: its granting rule applies it then, while a record read
   * by the chip's name would apply it always. The catalogue leaves such a chip untyped for the same reason, and stars
   * it alone (`abilitiesFromDetachments`, `grantedAbilitiesInAttachedUnit`); one on some bearers, or while a leader's
   * rule applies, it types, so it reads by its name as its typed core would.
   */
  const namedRecordFacts = (ability: (typeof sheet.abilities)[number]) => {
    if (ability.condition && ability.name.endsWith('*')) return undefined
    const armyRule = grantedArmyRuleOf(loaded, selectedPick.catalogueId ?? data.catalogueId, ability)
    if (armyRule) return vsRecordFactsOf(loaded, `ability:${armyRule}`)
    return ability.kind === 'core' ? vsRecordFactsOf(loaded, `ability:core.${routeSlug(ability.name.replace(/\*$/, ''))}`) : undefined
  }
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
    const stated = ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : undefined
    const vsFacts = ability.vsDataId ? (stated ?? {}) : (typedCore ?? (ability.description ? undefined : namedRecordFacts(ability)))
    // A profile the catalogue prints no words for reads the record it is on its datasheet, through its holder, as one with
    // words does (`recordedCombat`), and is left out where that record states no combat, as another unit's is.
    const held = ability.description || vsFacts ? undefined : vsHeldRuleFactsOf(loaded, ability.id, selectedPick.entryId)
    // A Feel No Pain the catalogue prints no words for, which no record states, reads as its words did: VS Data's shared
    // record of it names the rule but states no combat.
    const named = ability.description || vsFacts?.combat || held?.combat || !wordedFeelNoPain(ability) ? undefined : FEEL_NO_PAIN_FACTS
    if (!ability.description && !vsFacts && !held?.combat && !named) continue
    const grants = named
      ? []
      : vsFacts
        ? (vsFacts.abilityGrants?.grants ?? [])
        : held
          ? (held.abilityGrants?.grants ?? [])
          : abilityGrantsIn(ability.description!, factsOnSheet(loaded.index.textFacts, selectedPick.entryId), ability.id).grants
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
      named ?? (ability.vsDataId ? ownRecordFacts(stated) : vsFacts),
    )
  }
  withoutRetiredSwitches()
  for (const { unit, vs, source } of others) {
    if (source) supportKeywords.push({ keywords: source.keywords, ...(sourcePicks ? { pick: unit.pickIndex } : {}) })
    const leads = attached.includes(unit.pickIndex)
    for (const ability of [...(source?.abilities ?? []), ...(source?.enhancements ?? [])]) {
      if (ability.kind === 'core' || ability.kind === 'faction') continue
      // A VS unit's abilities read as VS Data's combat reading states them, where it has one, as its own do.
      const stated = vs && ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : undefined
      const vsFacts = stated?.combat ? stated : undefined
      const held = ability.description || vsFacts ? undefined : vsHeldRuleFactsOf(loaded, ability.id, data.picks[unit.pickIndex]!.entryId)
      if (!ability.description && !vsFacts && !held?.combat) continue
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
    // facts read a combat block VS Data never wrote as `combat: null`, so it reads as a data gap (`UNRECORDED_COMBAT`); one
    // VS Data holds back reads as `UNREAD_COMBAT`, as does each placement a record's block reads nothing for
    // (`withUnreadPlacements`).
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
      if (!facts) return { combat: UNRECORDED_COMBAT }
      if (actsOutsideCombat(facts) || grantsHeld(facts)) return null
      return {
        ...facts,
        combat: facts.combat ? withUnreadPlacements(facts.combat) : facts.noCombat ? UNREAD_COMBAT : UNRECORDED_COMBAT,
      }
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
