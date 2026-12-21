import { readText, type TextFacts } from '../core/textFacts'
import { suggestReminderTimings, suggestReminderWhileDestroyed, type ReminderSuggestion } from '../core/reminders'
import { routeSlug } from '../core/slug'
import { ruleReferenceMatches, splitWeaponKeywords } from '../core/ruleReference'
import { keywordRulesNamed, rulesNamed, rulesReferencedIn } from './catalogueRules'
import { datasheetIn, referenceAbilitiesIn, unitRecordNamed, vsDataAbilityIdOf } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { joinKey } from '../core/text'
import { cardName } from './cardName'
import { withoutUpgrade } from './mfm'
import { keywordRecordKey } from '../core/datasheet'
import { remember } from '../core/collections'
import { vsDefinitionsOf } from './vsDataBuild'
import { vsArmyRules, vsDetachmentRecord } from './detachmentRecords'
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
  const upgradeNames = detachmentUpgradeNames(loaded, catalogueId, loadedRules)
  const sourceAbilities = options.reference ? referenceAbilitiesIn(loaded, catalogueId, sheet.id) : sheet.abilities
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
        // for a faction ability, else the core or weapon keyword its name is. One with words also names those its own record
        // references, as a text many sheets share joins no one record: each Fortification ability's names Pistol.
        ...rulesReferencedIn(
          loaded,
          abilities.map((ability) => ability.description),
          abilities.map((ability) =>
            ability.description
              ? ownRecordReferences(loaded, ability, sheet.id)
              : wordlessAbilityFacts(loaded, catalogueId, sheet.id, ability),
          ),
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
  }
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

/**
 * Whether `rule` is the rule an ability's name leads with: the whole name, or the rule before a colon or a space and a
 * qualifier, as `Damaged: 1-9 wounds remaining` and `Deadly Demise D3` are. Blast only starts `Blastmaster`.
 */
function leadsName(name: string, rule: string) {
  const lower = name.toLowerCase()
  const lead = rule.toLowerCase()
  return lower === lead || (lower.startsWith(lead) && [':', ' '].includes(lower.charAt(lead.length)))
}

/**
 * The rules an ability row's own VS Data record references (`abilityRecordFacts`), except the one its name leads with
 * (`leadsName`), as a `Damaged: 1-9 wounds remaining` row's Damaged, which the row itself states.
 */
function ownRecordReferences(loaded: LoadedCatalogue, ability: { id: string; name: string; vsDataId?: string }, sheet: string) {
  const references = abilityRecordFacts(loaded, ability, sheet)?.references?.filter((rule) => !leadsName(ability.name, rule))
  return references?.length ? { references } : undefined
}
