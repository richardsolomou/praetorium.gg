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
  byKeyword: Map<string, NamedRule[]>
  keywordFor: (name: string) => string | null
}
const ruleNameIndexCache = new WeakMap<RuleSource, RuleNameIndex>()

/**
 * The VS Data core or weapon keyword a name is (`keywordRecordKey`), as `Anti-FLY 3+` and `Scouts 6"` are Anti and
 * Scouts, among the rules version's keywords, or null. Only their names reach the catalogue, so a record is known by the
 * slug of its name, whatever its kind.
 */
function keywordOf(loaded: Pick<RuleSource, 'keywords'>) {
  const slugs = new Set((loaded.keywords ?? []).map((name) => keywordRecordKey(name, () => true)?.replace(/^[^:]*:/, '')).filter(Boolean))
  return (name: string) => keywordRecordKey(name, (key) => slugs.has(key.slice(key.indexOf(':') + 1)))
}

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
    const key = normalizeRuleReference(name)
    const named = byName.get(key) ?? { name, ids: new Set<string>() }
    named.ids.add(id)
    byName.set(key, named)
  }
  return byName
}

/**
 * Every rule a glossary can name: the catalogue's by its words, then VS Data's weapon and core abilities and its army
 * and Detachment rule records, whose summaries say what they do. A name the catalogue holds keeps its words, and carries
 * the VS Data record of that name where there is one; a name only VS Data holds has no words to carry. A catalogue rule
 * that is a VS Data core or weapon keyword, or the one army or Detachment rule record of its name, is named by its name
 * alone, words or none, so a glossary finds the same rules whether the catalogue's words are read or not; `byKeyword`
 * finds each keyword's rules by the record it is.
 */
function ruleNameIndex(loaded: RuleSource): RuleNameIndex {
  return remember(ruleNameIndexCache, loaded, () => {
    const index = new Map<string, NamedRule[]>()
    const byKeyword = new Map<string, NamedRule[]>()
    const keywordFor = keywordOf(loaded)
    const keyed = (keyword: string | null, rule: NamedRule) => {
      if (keyword) byKeyword.set(keyword, [...(byKeyword.get(keyword) ?? []), rule])
    }
    const records = vsRuleRecords(loaded)
    let order = 0
    for (const rule of loaded.index.rules.values()) {
      const keyword = rule.name ? keywordFor(rule.name) : null
      const recorded = rule.name ? records.get(normalizeRuleReference(rule.name))?.ids.size === 1 : false
      if (!rule.name || !(rule.description || keyword || recorded)) continue
      const key = normalizeRuleReference(rule.name)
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
      keyed(keyword, named)
    }
    const unworded = (name: string, vsDataId?: string): NamedRule => ({
      name,
      descriptions: new Map(),
      order: order++,
      ...(vsDataId ? { vsDataId } : {}),
    })
    // A keyword no catalogue rule is goes by VS Data's name for it, as `Anti-` is Anti.
    for (const name of loaded.keywords ?? []) {
      const keyword = keywordFor(name)
      if (keyword && byKeyword.has(keyword)) continue
      const named = unworded(name.replace(/-$/, ''))
      const key = normalizeRuleReference(named.name)
      if (!index.has(key)) index.set(key, [named])
      keyed(keyword, named)
    }
    // A name several records hold names none: with no words of its own either, it has nothing to show, so it stays out.
    for (const [key, { name, ids }] of records) {
      if (ids.size !== 1) continue
      const vsDataId = [...ids][0]!
      const bucket = index.get(key)
      if (!bucket) index.set(key, [unworded(name, vsDataId)])
      else for (const rule of bucket) rule.vsDataId ??= vsDataId
    }
    return { byName: index, byKeyword, keywordFor }
  })
}

/**
 * The rules `names` name: by name, and a name none matches by the VS Data core or weapon keyword it is, as `Anti-FLY 3+`
 * is Anti and `Feel No Pain X+` is Feel No Pain. A rule whose copies word it differently is none.
 */
export function rulesNamed(loaded: RuleSource, names: readonly string[]): NamedRuleText[] {
  const { byName, byKeyword, keywordFor } = ruleNameIndex(loaded)
  const matched = new Set<NamedRule>()
  for (const reference of names) {
    const found = ruleReferenceKeys(reference).flatMap((key) => byName.get(key) ?? [])
    const keyword = found.length ? null : keywordFor(reference)
    // The keyword itself, as Feel No Pain, rather than each valued rule of it, as Feel No Pain 5+.
    const plain = keyword ? (byKeyword.get(keyword) ?? []).toSorted((left, right) => left.name.length - right.name.length)[0] : undefined
    for (const candidate of plain ? [plain] : found) matched.add(candidate)
  }
  return [...matched]
    .toSorted((left, right) => left.order - right.order)
    .flatMap(({ name, descriptions, vsDataId }) =>
      descriptions.size <= 1 ? [{ name, description: descriptions.values().next().value ?? '', ...(vsDataId ? { vsDataId } : {}) }] : [],
    )
}
