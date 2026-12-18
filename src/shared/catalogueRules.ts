import { normalizeRuleReference, ruleReferenceKeys } from '../core/ruleReference'
import type { LoadedCatalogue } from './catalogueIndex'
import { referencesIn } from './textFacts'
import { remember } from '../core/collections'
import { comparableText } from '../core/sourceText'
import { keywordRecordKey } from '../core/datasheet'
import type { TextFacts } from '../core/textFacts'
import { vsDefinitionsOf } from './vsDataBuild'

type RuleSource = Pick<LoadedCatalogue, 'keywords' | 'vsRoster'> & { index: Pick<LoadedCatalogue['index'], 'rules' | 'textFacts'> }

/** A rule the glossary names, and the VS Data army or Detachment rule record it is where only one has its name. */
export type NamedRuleText = { name: string; description: string; vsDataId?: string }

/**
 * The rules texts name, and the rules the VS Data records `records` reference (`references`): a caller passes a record
 * for a text whose words it does not hold, so the record names its rules instead.
 */
export function rulesReferencedIn(loaded: RuleSource, texts: readonly (string | null)[], records: readonly (TextFacts | undefined)[] = []) {
  return rulesNamed(loaded, [...referencesIn(texts, loaded.index.textFacts), ...records.flatMap((facts) => facts?.references ?? [])])
}

/** A rule's wordings by what they say, so one rule copied into several files is one wording; none where it has no words. */
type NamedRule = { name: string; descriptions: Map<string, string>; order: number; vsDataId?: string }
const wording = (description: string) => [comparableText(description), description] as const
type RuleNameIndex = {
  byName: Map<string, NamedRule[]>
  plainOf: Map<string, NamedRule[]>
  keywordFor: (name: string) => string | null
}
const ruleNameIndexCache = new WeakMap<RuleSource, RuleNameIndex>()

/**
 * The VS Data core or weapon keyword a name is (`keywordRecordKey`), as `Anti-FLY 3+` and `Scouts 6"` are Anti and
 * Scouts, among the rules version's keywords, or null. Only their names reach the catalogue, so a record is known by the
 * slug of its name, whatever its kind. A name that stars its value or qualifies it in brackets is the keyword it
 * qualifies, as `Feel No Pain 4+*` is Feel No Pain and `Conversion (Thunderkyn)` is Conversion.
 */
function keywordOf(loaded: Pick<RuleSource, 'keywords'>) {
  const slugs = new Set((loaded.keywords ?? []).map((name) => keywordRecordKey(name, () => true)?.replace(/^[^:]*:/, '')).filter(Boolean))
  const known = (key: string) => slugs.has(key.slice(key.indexOf(':') + 1))
  return (name: string) =>
    keywordRecordKey(name, known) ??
    keywordRecordKey(
      name
        .replaceAll(/\*|\^\^/g, '')
        .replace(/\s*\([^()]*\)\s*$/, '')
        .trim(),
      known,
    )
}

/** A rule name's key (`normalizeRuleReference`) with its apostrophes plain, as VS Data writes `Nurgle’s Gift (Aura)`. */
const ruleKey = (name: string) => normalizeRuleReference(plainApostrophes(name))
const plainApostrophes = (name: string) => name.replaceAll(/[‘’]/g, "'")

/**
 * The army and Detachment rule records of the rules version's VS Data release, by name: each army rule its factions
 * list, each rule its Detachments list, and each `shared.*` rule it gives several factions' units. A name several
 * records hold, as two factions' rules may share one, stands for none of them.
 */
function vsRuleRecords(loaded: RuleSource) {
  const definitions = vsDefinitionsOf(loaded)
  const links = loaded.vsRoster?.abilities
  const byName = new Map<string, { name: string; ids: Set<string> }>()
  if (!definitions || !links) return byName
  const ids = [
    ...definitions.all('faction').flatMap((faction) => faction.data.armyRules ?? []),
    ...definitions.all('detachment').flatMap((detachment) => detachment.data.rules ?? []),
    ...Object.values(links.unitRules ?? {}).flat(),
  ]
  for (const id of ids) {
    const name = links.names[id]
    if (!name) continue
    const key = ruleKey(name)
    const named = byName.get(key) ?? { name, ids: new Set<string>() }
    named.ids.add(id)
    byName.set(key, named)
  }
  return byName
}

/**
 * The rules VS Data's records name (`references`), by key, as a Ratlings' Demolition Gear names the core rule Keywords:
 * a catalogue rule of such a name is one a record's glossary lists, words or none.
 */
const vsReferencedNames = (loaded: RuleSource) =>
  new Set(Object.values(loaded.vsRoster?.facts ?? {}).flatMap((facts) => (facts.references ?? []).map(ruleKey)))

/**
 * Every rule a glossary can name: the catalogue's by its words, then VS Data's weapon and core abilities and its army
 * and Detachment rule records, whose summaries say what they do. A name the catalogue holds keeps its words, and carries
 * the VS Data record of that name where there is one; a name only VS Data holds has no words to carry. A catalogue rule
 * that is a VS Data core or weapon keyword, or the one army or Detachment rule record of its name, is named by its name
 * alone, words or none, and so is one a VS Data record names (`vsReferencedNames`), so a glossary finds the same rules
 * whether the catalogue's words are read or not. `plainOf`
 * finds the rules named a keyword itself, with no value, by the record it is.
 */
function ruleNameIndex(loaded: RuleSource): RuleNameIndex {
  return remember(ruleNameIndexCache, loaded, () => {
    const index = new Map<string, NamedRule[]>()
    const plainOf = new Map<string, NamedRule[]>()
    const keywordFor = keywordOf(loaded)
    const records = vsRuleRecords(loaded)
    const referenced = vsReferencedNames(loaded)
    let order = 0
    for (const rule of loaded.index.rules.values()) {
      const keyword = rule.name ? keywordFor(rule.name) : null
      const recorded = rule.name ? records.get(ruleKey(rule.name))?.ids.size === 1 : false
      if (!rule.name || !(rule.description || keyword || recorded || referenced.has(ruleKey(rule.name)))) continue
      const key = ruleKey(rule.name)
      const bucket = index.get(key) ?? []
      if (!index.has(key)) index.set(key, bucket)
      const existing = bucket.find((candidate) => candidate.name === rule.name)
      if (existing) {
        if (rule.description && !existing.descriptions.has(comparableText(rule.description)))
          existing.descriptions.set(...wording(rule.description))
        continue
      }
      const named: NamedRule = {
        name: rule.name,
        descriptions: new Map(rule.description ? [wording(rule.description)] : []),
        order: order++,
      }
      bucket.push(named)
    }
    const unworded = (name: string, vsDataId?: string): NamedRule => ({
      name,
      descriptions: new Map(),
      order: order++,
      ...(vsDataId ? { vsDataId } : {}),
    })
    // A keyword no catalogue rule is named goes by VS Data's name for it, as `Anti-` is Anti, even where the catalogue
    // holds only valued rules of it, as Feel No Pain 5+.
    for (const name of loaded.keywords ?? []) {
      const plain = name.replace(/-$/, '')
      const key = ruleKey(plain)
      if (!index.has(key)) index.set(key, [unworded(plain)])
      const keyword = keywordFor(name)
      if (keyword) plainOf.set(keyword, index.get(key)!)
    }
    // A name several records hold names none: with no words of its own either, it has nothing to show, so it stays out.
    for (const [key, { name, ids }] of records) {
      if (ids.size !== 1) continue
      const vsDataId = [...ids][0]!
      const bucket = index.get(key)
      if (!bucket) index.set(key, [unworded(name, vsDataId)])
      else for (const rule of bucket) rule.vsDataId ??= vsDataId
    }
    return { byName: index, plainOf, keywordFor }
  })
}

/**
 * The rules `names` name: by name, and a name none matches by the plain rule of the VS Data core or weapon keyword it
 * is, as `Feel No Pain X+` is Feel No Pain, never a valued rule of it. A rule whose copies word it differently is none.
 */
export function rulesNamed(loaded: RuleSource, names: readonly string[]): NamedRuleText[] {
  const { byName, plainOf, keywordFor } = ruleNameIndex(loaded)
  const matched = new Set<NamedRule>()
  for (const reference of names) {
    const found = ruleReferenceKeys(plainApostrophes(reference)).flatMap((key) => byName.get(key) ?? [])
    const keyword = found.length ? null : keywordFor(reference)
    for (const candidate of found.length ? found : (keyword && plainOf.get(keyword)) || []) matched.add(candidate)
  }
  return namedTexts(matched)
}

/**
 * The plain rule of each VS Data core or weapon keyword `names` are, as a `Damaged: 1-6 Wounds Remaining` row is Damaged
 * and a `Feel No Pain 5+*` row Feel No Pain: for ability rows with no words, whose VS Data record need not reference the
 * keyword the row itself is.
 */
export function keywordRulesNamed(loaded: RuleSource, names: readonly string[]): NamedRuleText[] {
  const { plainOf, keywordFor } = ruleNameIndex(loaded)
  return namedTexts(
    new Set(
      names.flatMap((name) => {
        const keyword = keywordFor(name)
        return (keyword && plainOf.get(keyword)) || []
      }),
    ),
  )
}

/** Matched rules in index order, each with its one wording, and none whose copies word it differently. */
const namedTexts = (matched: ReadonlySet<NamedRule>): NamedRuleText[] =>
  [...matched]
    .toSorted((left, right) => left.order - right.order)
    .flatMap(({ name, descriptions, vsDataId }) =>
      descriptions.size <= 1 ? [{ name, description: descriptions.values().next().value ?? '', ...(vsDataId ? { vsDataId } : {}) }] : [],
    )
