import { remember } from '../core/collections'
import { hasTextTokens } from '../core/sourceText'
import type { TextFacts } from '../core/textFacts'
import { suggestReminderTimings, suggestReminderWhileDestroyed, type ReminderSuggestion } from '../core/reminders'
import { routeSlug } from '../core/slug'
import { ruleReferenceMatches, splitWeaponKeywords } from '../core/ruleReference'
import { keywordRulesNamed, rulesNamed, rulesReferencedIn } from './catalogueRules'
import type { Datasheet } from '../contracts/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import type { LoadedRules } from './rules'
import { joinKey } from '../core/text'
import { cardName } from './cardName'
import { withoutUpgrade } from './mfm'
import { keywordRecordKey } from '../core/datasheet'
import { vsDefinitionsOf } from './vsDataBuild'
import { vsArmyRules, vsDetachmentRecord } from './detachmentRecords'
import { abilityRecordFacts, vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'

/** As `cardName`s. */
export function detachmentUpgradeNames(loaded: LoadedCatalogue, catalogueId: string, loadedRules: LoadedRules | null | undefined) {
  // A pick can name any book, so only one the army data holds is kept.
  if (!loaded.detachments.has(catalogueId)) return upgradeNamesOf(loaded, catalogueId, loadedRules)
  const byRules = remember(upgradesByRules, loaded, () => new Map<LoadedRules | null, Map<string, ReadonlySet<string>>>())
  const byBook = remember(byRules, loadedRules ?? null, () => new Map<string, ReadonlySet<string>>())
  return remember(byBook, catalogueId, () => upgradeNamesOf(loaded, catalogueId, loadedRules))
}
const upgradesByRules = new WeakMap<LoadedCatalogue, Map<LoadedRules | null, Map<string, ReadonlySet<string>>>>()

function upgradeNamesOf(loaded: LoadedCatalogue, catalogueId: string, loadedRules: LoadedRules | null | undefined): ReadonlySet<string> {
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
 * From its record's facts, an empty list included, else from words the app states itself; the alert
 * editor reads only this, never a rule's words.
 */
export function reminderSuggestionOf(description: string | null, vsFacts?: TextFacts): ReminderSuggestion | undefined {
  if (vsFacts?.reminder) return vsFacts.reminder
  return description === null || hasTextTokens(description) ? undefined : ownWordsReminder(description)
}

function ownWordsReminder(words: string): ReminderSuggestion | undefined {
  const timings = suggestReminderTimings(words)
  const whileDestroyed = suggestReminderWhileDestroyed(words)
  if (!timings.length && !whileDestroyed) return undefined
  return { timings, ...(whileDestroyed ? { whileDestroyed: true as const } : {}) }
}

/**
 * Its own faction's, else the one faction's whose army rules list it, as a Shadow Legion Be'lakor
 * is granted Dark Pacts.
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
 * A unit another book offers plays the sheet's book's army rules, not its own; true for a book VS
 * Data lists none for, which keeps what the catalogue prints.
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
 * As Disciples of Be'lakor grants Dark Pacts: VS Data links no record to such a grant, so a
 * roster's copy reads this one's summary.
 */
export const grantedArmyRuleOf = (loaded: LoadedCatalogue, catalogueId: string, ability: { id: string; name: string }) =>
  ability.id.startsWith('granted:') ? armyRuleRecordOf(loaded, catalogueId, ability.name) : undefined

/** A datasheet shows wargear named after a detachment upgrade as that upgrade. */
export const describedAbilityKind = <Kind extends string>(ability: { kind: Kind; name: string }, upgradeNames: ReadonlySet<string>) =>
  ability.kind === 'wargear' && upgradeNames.has(cardName(ability.name)) ? ('upgrade' as const) : ability.kind

export function describeDatasheetAbilities(
  loaded: LoadedCatalogue,
  catalogueId: string,
  sheet: Datasheet | null,
  loadedRules: LoadedRules | null | undefined,
) {
  if (!sheet) return null
  const upgradeNames = detachmentUpgradeNames(loaded, catalogueId, loadedRules)
  const sourceAbilities = sheet.abilities
  // A faction ability shows once, where VS Data lists it for the book: one the unit is given by
  // record is its own, and one the sheet also prints as a rule of that name is that rule.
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
    const vsFacts = abilityRecordFacts(loaded, ability, sheet.id)
    // Where that record says nothing of when the rule acts, the granted record, the core ability's,
    // as Deadly Demise's, and then the record that states it, as Mortal Sorcery's, are asked in
    // turn.
    const recorded =
      [vsFacts, grantedRecordFacts(loaded, ability.grantRecord), coreRuleFacts(loaded, ability), statedFacts(loaded, ability)].find(
        (facts) => facts?.reminder,
      ) ?? vsFacts
    const reminder = reminderSuggestionOf(description, recorded)
    return {
      ...ability,
      name: withoutUpgrade(ability.name),
      kind: describedAbilityKind(ability, upgradeNames),
      description,
      ...(reminder ? { reminder } : {}),
      ...(vsFacts?.enemyEffects ? { enemyEffects: vsFacts.enemyEffects } : {}),
    }
  }
  const abilities = visibleAbilities.map((ability) => describeAbility(ability))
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
        // An ability with words also names the rules its own record references, as a text many
        // sheets share joins no one record.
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
        // A wordless row that is a keyword, as a Damaged row, names that keyword's rule, whether or
        // not its VS Data record references it.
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
 * A modifier appends to the characteristic rather than announcing what it added, so the whole line
 * is read.
 */
const weaponKeywords = (profiles: Datasheet['profiles']) =>
  profiles.flatMap((profile) => profile.values.flatMap((value) => (value.name === 'Keywords' ? splitWeaponKeywords(value.value) : [])))

/**
 * Its own record, else a faction ability's army rule of its name, else the keyword its name is, as
 * `Feel No Pain 5+`.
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
 * Only where every grant names one record that grants nothing: one that does is the granting
 * rule's, whose reminder is when that rule acts, not the chip.
 */
function statedFacts(loaded: LoadedCatalogue, ability: { grantStatedIn?: string }) {
  const facts = grantedRecordFacts(loaded, ability.grantStatedIn)
  return facts?.abilityGrants?.grants.length ? undefined : facts
}

/** As `Deadly Demise D6` is `core-ability:deadly-demise`. */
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
 * The whole name, or the rule before a colon or a space and a qualifier, as `Deadly Demise D3`;
 * Blast only starts `Blastmaster`.
 */
function leadsName(name: string, rule: string) {
  const lower = name.toLowerCase()
  const lead = rule.toLowerCase()
  return lower === lead || (lower.startsWith(lead) && [':', ' '].includes(lower.charAt(lead.length)))
}

/**
 * The rule its name leads with is left out, as a `Damaged: 1-9 wounds remaining` row states Damaged
 * itself.
 */
function ownRecordReferences(loaded: LoadedCatalogue, ability: { id: string; name: string; vsDataId?: string }, sheet: string) {
  const references = abilityRecordFacts(loaded, ability, sheet)?.references?.filter((rule) => !leadsName(ability.name, rule))
  return references?.length ? { references } : undefined
}
