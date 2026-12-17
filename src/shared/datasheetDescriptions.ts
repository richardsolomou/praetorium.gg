import { readText, type TextFacts } from '../core/textFacts'
import { suggestReminderTimings, suggestReminderWhileDestroyed, type ReminderSuggestion } from '../core/reminders'
import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { ruleReferenceMatches, splitWeaponKeywords } from '../core/ruleReference'
import { keywordRulesNamed, rulesNamed, rulesReferencedIn } from './catalogueRules'
import { datasheetIn, detachmentAbilitiesIn, vsDataAbilityIdOf } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { type LoadedRules, rulesFaction } from './rules'
import { joinKey } from '../core/text'
import { cardName } from './cardName'
import { DATACARDS_ATTRIBUTION } from './datacards'
import { factionContentOf } from './factionNames'
import { withoutUpgrade } from './mfm'
import { withoutFactionPrefix } from '../core/name'
import { keywordRecordKey } from '../core/datasheet'
import { isNonMatchedPlayIn } from './catalogueUnit'
import type { EnhancementEligibility } from '../contracts/factions'
import { enhancementAdmits, keywordsOf } from '../core/vsDataRoster'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import { remember } from '../core/collections'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { vsArmyRules, vsDetachmentRecord } from './detachmentRecords'
import { offeredDetachments } from './vsDataOffers'
import type { DetachmentRulesDetail } from '../contracts/factions'
import { abilityRecordFacts, vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'

/** The names, as `cardName`s, of the unit upgrades a faction's detachments offer, as their VS Data records type them. */
export function detachmentUpgradeNames(loaded: LoadedCatalogue, catalogueId: string, loadedRules: LoadedRules | null | undefined) {
  const options = loaded.detachments.get(catalogueId)?.options ?? []
  return new Set(
    options.flatMap((option) =>
      (vsDetachmentRecord(loaded, loadedRules ?? null, option.id)?.enhancements ?? []).flatMap((enhancement) =>
        enhancement.upgrade ? [cardName(enhancement.name.replace(/\s*\(upgrade\)$/i, ''))] : [],
      ),
    ),
  )
}

/**
 * When an alert for a rule suggests the rule acts: as its VS Data record's facts say, an empty list included, else as its
 * text's recorded facts say, else, for words the app states itself, as those words read. Undefined where none of them
 * suggests anything. The alert editor reads only this, never a rule's words.
 */
export function reminderSuggestionOf(
  loaded: Pick<LoadedCatalogue, 'index'>,
  description: string | null,
  vsFacts?: TextFacts,
): ReminderSuggestion | undefined {
  if (vsFacts?.reminder) return vsFacts.reminder
  if (description === null) return undefined
  return readText<ReminderSuggestion | undefined>(description, loaded.index.textFacts, ownWordsReminder, (found) => found.reminder)
}

function ownWordsReminder(words: string): ReminderSuggestion | undefined {
  const timings = suggestReminderTimings(words)
  const whileDestroyed = suggestReminderWhileDestroyed(words)
  if (!timings.length && !whileDestroyed) return undefined
  return { timings, ...(whileDestroyed ? { whileDestroyed: true as const } : {}) }
}

/**
 * The VS Data record of the army rule named `name` that a datasheet of `catalogueId` prints: its own faction's, else the one
 * faction's whose army rules list it, as a Shadow Legion Be'lakor is granted the Chaos Space Marines' Dark Pacts.
 */
function armyRuleRecordOf(loaded: LoadedCatalogue, catalogueId: string, name: string): string | undefined {
  const names = (id: string, ruleName: string) =>
    joinKey(ruleName) === joinKey(name) || id.slice(id.lastIndexOf('.') + 1) === routeSlug(name)
  const own = vsArmyRules(loaded, catalogueId).find((rule) => names(rule.id, rule.name))
  if (own) return own.id
  const nameOf = (id: string) => loaded.vsRoster?.abilities?.names[id] ?? id
  const listing = new Set(
    (vsDefinitionsOf(loaded)?.all('faction') ?? []).flatMap((faction) =>
      (faction.data.armyRules ?? []).filter((id) => names(id, nameOf(id))),
    ),
  )
  return listing.size === 1 ? [...listing][0] : undefined
}

/**
 * The record of the sheet's VS Data unit that an ability no profile links stands for, by its name: one the unit lists among
 * its abilities or army rules, else the unit's own record of that name, as VS Data keys a Crucible sheet's `<unit>.crucible`
 * without listing it. A name's qualifier after a colon is the sheet's wording of it: "Damaged: 1-4 Wounds Remaining" is a
 * Sicaran's Damaged, where its unit's record says no more.
 */
function unitRecordNamed(loaded: LoadedCatalogue, catalogueId: string, entryId: string, name: string): string | undefined {
  const unitId = vsUnitIdOf(loaded, catalogueId, entryId)
  const unit = unitId ? vsDefinitionsOf(loaded)?.get('unit', unitId) : undefined
  const names = loaded.vsRoster?.abilities?.names
  if (!unit || !names) return undefined
  const listed = [...(unit.data.abilities ?? []), ...(unit.data.armyRules ?? []), `${unit.id}.${routeSlug(name)}`]
  const named = (wanted: string) => listed.find((id) => names[id] !== undefined && joinKey(names[id]) === joinKey(wanted))
  return named(name) ?? (name.includes(':') ? named(name.slice(0, name.indexOf(':'))) : undefined)
}

/**
 * Whether VS Data lists `name` among the army rules of the sheet's book (`vsArmyRules`), as the Space Marines list Oath of
 * Moment and the Chaos Daemons no Warp Rifts: a unit another book offers plays that book's army rules, not its own. True
 * for a book VS Data lists none for, which keeps what the catalogue prints.
 */
function listsArmyRule(loaded: LoadedCatalogue, catalogueId: string, name: string) {
  const listed = vsArmyRules(loaded, catalogueId)
  const unqualified = (text: string) => joinKey(text.replace(/\s*\([^)]*\)\s*$/, ''))
  return (
    !listed.length ||
    listed.some((rule) => unqualified(rule.name) === unqualified(name) || rule.id.slice(rule.id.lastIndexOf('.') + 1) === routeSlug(name))
  )
}

/**
 * The army rule's record an ability another rule grants by name stands for, as Disciples of Be'lakor grants Dark Pacts:
 * VS Data links no record to the grant, whose summary a roster's copy reads by this one.
 */
export const grantedArmyRuleOf = (loaded: LoadedCatalogue, catalogueId: string, ability: { id: string; name: string }) =>
  ability.id.startsWith('granted:') ? armyRuleRecordOf(loaded, catalogueId, ability.name) : undefined

const coreAbilityNames = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
const isCoreAbilityName = (loaded: LoadedCatalogue, name: string) =>
  remember(coreAbilityNames, loaded, () => new Set([...(loaded.keywords ?? [])].map(joinKey))).has(joinKey(name))

/** A datasheet shows wargear named after a detachment upgrade as that upgrade. */
export const describedAbilityKind = <Kind extends string>(ability: { kind: Kind; name: string }, upgradeNames: ReadonlySet<string>) =>
  ability.kind === 'wargear' && upgradeNames.has(cardName(ability.name)) ? ('upgrade' as const) : ability.kind

export function describeDatasheetAbilities(
  loaded: LoadedCatalogue,
  catalogueId: string,
  sheet: ReturnType<typeof datasheetIn>,
  loadedRules: LoadedRules | null | undefined,
  options: { reference?: boolean } = {},
) {
  if (!sheet) return null
  const faction = loaded.index.catalogues.get(catalogueId)
  const factionSlug = faction ? rulesFaction(loadedRules, routeSlug(faction.name)) : null
  const detachmentDetails = factionSlug ? [...(loadedRules?.detachmentDetails.get(factionSlug)?.values() ?? [])] : []
  const factionContent = faction ? factionContentOf(loaded, faction.name) : undefined
  const upgradeNames = detachmentUpgradeNames(loaded, catalogueId, loadedRules)
  const referenceAbilities = options.reference ? detachmentAbilitiesIn(loaded, catalogueId, sheet.id) : null
  const sourceAbilities = referenceAbilities?.abilities ?? sheet.abilities
  // A faction ability shows where VS Data lists it for the book, once: one VS Data gives the unit by its record
  // (`vsReleasedAbilities`), as Strategic Commander, is its own, and one the sheet also prints as a rule of that name, as
  // a Traitor Enforcer's Dark Pacts, is that rule.
  const visibleAbilities = sourceAbilities.filter(
    (ability) =>
      ability.kind !== 'faction' ||
      Boolean(ability.vsDataId) ||
      (listsArmyRule(loaded, catalogueId, ability.name) &&
        !sourceAbilities.some((other) => other.kind !== 'faction' && joinKey(other.name) === joinKey(ability.name))),
  )
  const describeAbility = (ability: (typeof visibleAbilities)[number]) => {
    const description =
      ability.description ??
      (ability.kind === 'core' && ability.source
        ? rulesNamed(loaded, [ability.name]).toSorted((left, right) => right.name.length - left.name.length)[0]?.description || null
        : null)
    // A VS Data ability the catalogue prints no text for is its record; a catalogue one is the record VS Data links on this sheet.
    const vsFacts = abilityRecordFacts(loaded, ability, sheet.id)
    // Where that record says nothing of when the rule acts, a granted chip reads its own record, a core row its core
    // ability's, as Deadly Demise's, and then a chip the record that states it, as Mortal Sorcery's Cabal of Sorcerers.
    const recorded =
      [vsFacts, grantedRecordFacts(loaded, ability.grantRecord), coreRuleFacts(loaded, ability), statedFacts(loaded, ability)].find(
        (facts) => facts?.reminder,
      ) ?? vsFacts
    const reminder = reminderSuggestionOf(loaded, description, recorded)
    return {
      ...ability,
      name: withoutUpgrade(ability.name),
      kind: describedAbilityKind(ability, upgradeNames),
      description,
      ...(reminder ? { reminder } : {}),
    }
  }
  // A reference sheet keys each ability VS Data links by its record, so the page, search and an agent's summary read the
  // one summary, its owner's where the profile's record is shared, whether or not the catalogue prints text for it.
  // Reminder facts were read above, by the profile's own link, as a roster's sheet reads them.
  // An ability the sheet prints by name alone is the army rule's record of that name, as a granted Dark Pacts; else one its
  // VS Data unit holds by that name (`unitRecordNamed`), as a Bondsman or a Damaged no profile links.
  const keyedByRecord = (ability: ReturnType<typeof describeAbility>, printed: (typeof visibleAbilities)[number]) => {
    // A core ability VS Data defines as one (`keywords`), as Support, is that core rule wherever a sheet prints it.
    if (!options.reference || ability.vsDataId || (ability.kind === 'core' && isCoreAbilityName(loaded, printed.name))) return ability
    const armyRule = printed.description ? undefined : armyRuleRecordOf(loaded, catalogueId, printed.name)
    const vsDataId =
      (ability.kind === 'core' ? undefined : vsDataAbilityIdOf(loaded, catalogueId, sheet.id, ability.id)) ??
      armyRule ??
      unitRecordNamed(loaded, catalogueId, sheet.id, printed.name)
    return vsDataId ? { ...ability, vsDataId } : ability
  }
  const abilities = visibleAbilities.map((ability) => keyedByRecord(describeAbility(ability), ability))
  const weaponAbilityNames = weaponKeywords(sheet.profiles)
  const takes = enhancementsTaken(loaded, catalogueId, sheet)
  const abilitiesByDetachment = new Map(
    referenceAbilities?.detachments.map((detachment) => [joinKey(canonicalDetachmentName(detachment.name)), detachment] as const) ?? [],
  )
  const detachments = faction
    ? sheetDetachments(loaded, catalogueId, loadedRules, detachmentDetails).map((detachment) => ({
        id: detachment.id,
        slug: routeSlug(detachment.name),
        name: detachment.name,
        abilities: (abilitiesByDetachment.get(joinKey(canonicalDetachmentName(detachment.name)))?.abilities ?? []).map(describeAbility),
        enhancements: detachment.enhancements.filter(takes),
      }))
    : []
  const describedDetachmentNames = new Set(detachments.map((detachment) => joinKey(canonicalDetachmentName(detachment.name))))
  for (const detachment of referenceAbilities?.detachments ?? []) {
    if (describedDetachmentNames.has(joinKey(canonicalDetachmentName(detachment.name)))) continue
    detachments.push({
      id: detachment.id,
      slug: routeSlug(detachment.name),
      name: detachment.name,
      abilities: detachment.abilities.map(describeAbility),
      enhancements: [],
    })
  }
  const suppliedDetachmentDescriptions = detachments.some((detachment) => detachment.enhancements.some((entry) => entry.description))
  return {
    ...sheet,
    abilities,
    keywordRules: mergeKeywordRules(
      [
        ...abilities.flatMap((ability) =>
          ability.description && weaponAbilityNames.some((name) => ruleReferenceMatches(name, ability.name))
            ? [{ name: ability.name, description: ability.description }]
            : [],
        ),
        // An ability with no words names the rules its VS Data record references: its own, else the army rule of its name
        // for a faction ability, else the core or weapon keyword its name is.
        ...rulesReferencedIn(
          loaded,
          abilities.map((ability) => ability.description),
          abilities.map((ability) => (ability.description ? undefined : wordlessAbilityFacts(loaded, catalogueId, sheet.id, ability))),
        ),
        ...rulesNamed(
          loaded,
          abilities.filter((ability) => ability.source).map((ability) => ability.name),
        ),
        // A row with no words that is a core or weapon keyword, as a Damaged row, names that keyword's rule,
        // whether or not its VS Data record references it.
        ...keywordRulesNamed(
          loaded,
          abilities.filter((ability) => !ability.description).map((ability) => ability.name),
        ),
        ...rulesNamed(loaded, weaponAbilityNames),
      ],
      sheet.keywordRules,
    ),
    detachments,
    attribution: suppliedDetachmentDescriptions ? (factionContent?.attribution ?? DATACARDS_ATTRIBUTION) : null,
  }
}

/**
 * The Detachments a sheet lists, each with every Enhancement it offers: the book's Detachments as VS Data records them
 * (`offeredDetachments`), with the Enhancements their records list (`vsDetachmentRecord`), priced as VS Data prices them.
 * No card lends a row, a name, words or who may take it, so the list stands without the Game Datacards cards. A rules
 * version VS Data keeps no roster definitions for lists its cards' Detachments instead.
 */
function sheetDetachments(
  loaded: LoadedCatalogue,
  catalogueId: string,
  loadedRules: LoadedRules | null | undefined,
  cards: readonly DetachmentRulesDetail[],
): Pick<DetachmentRulesDetail, 'id' | 'name' | 'enhancements'>[] {
  if (!loaded.vsRoster) return [...cards]
  return offeredDetachments(loaded, catalogueId).flatMap((option) => {
    const record = vsDetachmentRecord(loaded, loadedRules ?? null, option.id)
    if (!record) return []
    const prices = new Map((loaded.vsPoints?.detachments[option.id]?.enhancements ?? []).map((row) => [row.id, row.points]))
    const enhancements = record.enhancements.flatMap((enhancement) =>
      enhancement.upgrade
        ? []
        : [
            {
              name: enhancement.name,
              points: prices.get(enhancement.id) ?? null,
              description: null,
              eligibility: null,
              vsDataId: enhancement.id,
            },
          ],
    )
    return [{ id: routeSlug(option.name), name: option.name, enhancements }]
  })
}

// Whether VS Data admits an Enhancement on a unit, by faction, unit and Enhancement: the same for every pick of the
// datasheet, and a sheet read for each loadout would otherwise read every unit's keywords again for each Enhancement.
const vsAdmitted = new WeakMap<VsDataDefinitions, Map<string, boolean>>()

/**
 * Whether the datasheet may take a Detachment's Enhancement: as the Enhancement's rule facts admit some model of the
 * datasheet's VS Data unit under that Detachment, with or without an allegiance the unit may take there (and carry the
 * wargear it needs), carrying any wargear the Enhancement needs. A datasheet VS Data does not define, or an Enhancement
 * it has no record of, is read from its Game Datacards card's wording instead. Beside VS Data's reading, so is a Warhammer
 * Legends or Crucible datasheet, which no app build prints to check VS Data's copy against, and any datasheet of an
 * earlier rules version, whose frozen maps can still name another faction's unit of the same name.
 */
function enhancementsTaken(loaded: LoadedCatalogue, catalogueId: string, sheet: NonNullable<ReturnType<typeof datasheetIn>>) {
  const definitions = vsDefinitionsOf(loaded)
  const unitId = vsUnitIdOf(loaded, catalogueId, sheet.id)
  const unit = unitId ? definitions?.get('unit', unitId) : undefined
  const card = cardEligibility(sheet)
  if (!definitions || !unit) return card
  const alsoCard = isNonMatchedPlayIn(loaded, catalogueId, sheet.id) || Boolean(loaded.edition && !loaded.edition.default)
  const faction = loaded.vsRoster?.books[catalogueId.slice(catalogueId.indexOf('~') + 1)] ?? unit.data.faction
  const carried = [
    ...definitions.modelsOf(unit.id).flatMap((model) => Object.keys(model.data.wargear)),
    ...Object.keys(unit.data.wargear ?? {}),
    ...definitions.optionsOf(unit.id).flatMap((option) => option.data.choices),
  ]
  const reachable = new Set([...carried, ...carried.flatMap((id) => Object.keys(definitions.get('wargear', id)?.data.includes ?? {}))])
  const reachableNames = new Set([...reachable].map((id) => (definitions.get('wargear', id)?.name ?? id).toLowerCase()))
  // Every model fielded, each taking one option choice at a time, so a keyword a piece of wargear gives counts.
  const models = Object.fromEntries(definitions.modelsOf(unit.id).map((model) => [model.id, model.data.max]))
  const loadouts = [
    {},
    ...definitions.optionsOf(unit.id).flatMap((option) => option.data.choices.map((choice) => ({ [option.id]: { [choice]: 1 } }))),
  ]
  const admitted = remember(vsAdmitted, definitions, () => new Map<string, boolean>())
  const admits = (enhancement: Definition<'enhancement'>) =>
    remember(admitted, `${faction}\u0000${unit.id}\u0000${enhancement.id}`, () => admitsUncached(enhancement))
  const admitsUncached = (enhancement: Definition<'enhancement'>) => {
    const { detachment } = enhancement.data
    const roster = { faction, detachments: [detachment], units: [] }
    const offered = (unit.data.allegiances ?? []).filter((offer) => !offer.detachment || offer.detachment === detachment)
    const allegiances = offered.flatMap((offer) =>
      offer.choices.filter((choice) => !offer.requires?.[choice] || reachable.has(offer.requires[choice])),
    )
    return (
      (enhancement.data.eligibility.requiredWargear ?? []).every((name) => reachableNames.has(name.toLowerCase())) &&
      [undefined, ...allegiances].some((allegiance) => {
        const picked = { unit: unit.id, size: unit.data.sizes[0], ...(allegiance ? { allegiance } : {}) }
        return loadouts.some((options) =>
          enhancementAdmits(definitions, enhancement, picked, keywordsOf(definitions, roster, { ...picked, models, options })),
        )
      })
    )
  }
  return (enhancement: { vsDataId?: string; eligibility: EnhancementEligibility | null }) => {
    const record = enhancement.vsDataId ? definitions.get('enhancement', enhancement.vsDataId) : undefined
    return record ? admits(record) || (alsoCard && card(enhancement)) : card(enhancement)
  }
}

function cardEligibility(sheet: NonNullable<ReturnType<typeof datasheetIn>>) {
  const keywords = new Set(sheet.keywords.map((keyword) => routeSlug(withoutFactionPrefix(keyword))))
  if (!keywords.has('character') || keywords.has('epic-hero')) return () => false
  const named = (keyword: string) => keywords.has(routeSlug(keyword)) || routeSlug(sheet.name) === routeSlug(keyword)
  return ({ eligibility }: { eligibility: EnhancementEligibility | null }) =>
    eligibility !== null &&
    eligibility.anyOf.some((required) => required.every(named)) &&
    eligibility.excluded.every((keyword) => !named(keyword)) &&
    (eligibility.requiredAbilities ?? []).every((name) => sheet.abilities.some((ability) => routeSlug(ability.name) === routeSlug(name))) &&
    (eligibility.requiredWargear ?? []).every((name) =>
      sheet.profiles.some((profile) => /weapons?/i.test(profile.type) && joinKey(profile.name) === joinKey(name)),
    )
}

/**
 * Every keyword the weapons on this sheet carry, printed or added: a modifier appends
 * to the characteristic rather than announcing what it added, so the whole line is read.
 */
const weaponKeywords = (profiles: NonNullable<ReturnType<typeof datasheetIn>>['profiles']) =>
  profiles.flatMap((profile) => profile.values.flatMap((value) => (value.name === 'Keywords' ? splitWeaponKeywords(value.value) : [])))

/**
 * The facts of the VS Data record an ability row with no words is: its own (`abilityRecordFacts`), else for a faction
 * ability the army rule of its name, as a Dark Pacts row, else the core or weapon keyword its name is
 * (`keywordRecordKey`), as a `Feel No Pain 5+` row.
 */
function wordlessAbilityFacts(
  loaded: LoadedCatalogue,
  catalogueId: string,
  sheet: string,
  ability: { id: string; name: string; kind: string; vsDataId?: string },
) {
  const own = abilityRecordFacts(loaded, ability, sheet)
  if (own) return own
  const armyRule = ability.kind === 'faction' ? armyRuleRecordOf(loaded, catalogueId, ability.name) : undefined
  if (armyRule) return vsRecordFactsOf(loaded, `ability:${armyRule}`)
  const key = keywordRecordKey(ability.name, (candidate) => Boolean(vsRecordFactsOf(loaded, candidate as VsRuleKey)))
  return key ? vsRecordFactsOf(loaded, key as VsRuleKey) : undefined
}

const grantedRecordFacts = (loaded: LoadedCatalogue, record: string | undefined) =>
  record ? vsRecordFactsOf(loaded, `ability:${record}`) : undefined

/**
 * The facts of the VS Data record a granted chip's every grant names as stating it (`grantStatedIn`), where that record
 * grants nothing: one that does is the granting rule's, whose reminder is when that rule acts, not the chip.
 */
function statedFacts(loaded: LoadedCatalogue, ability: { grantStatedIn?: string }) {
  const facts = grantedRecordFacts(loaded, ability.grantStatedIn)
  return facts?.abilityGrants?.grants.length ? undefined : facts
}

/** The facts of the VS Data core ability a core row is by its name (`keywordRecordKey`), as `Deadly Demise D6` is `core-ability:deadly-demise`. */
function coreRuleFacts(loaded: LoadedCatalogue, ability: { kind: string; name: string }) {
  if (ability.kind !== 'core') return undefined
  const has = (key: string) => key.startsWith('core-ability:') && Boolean(vsRecordFactsOf(loaded, key as VsRuleKey))
  const key = keywordRecordKey(ability.name, has)
  return key ? vsRecordFactsOf(loaded, key as VsRuleKey) : undefined
}

function mergeKeywordRules<T extends { name: string }>(preferred: readonly T[], fallback: readonly T[]) {
  return [...new Map([...fallback, ...preferred].map((rule) => [rule.name.toLowerCase(), rule])).values()]
}
