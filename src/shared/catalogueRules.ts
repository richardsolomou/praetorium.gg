import { bracketedRuleReferences, normalizeRuleReference, ruleReferenceKeys } from '../core/ruleReference'
import type { LoadedCatalogue } from './catalogueIndex'
import { withoutText } from '../core/sourceText'
import { remember } from '../core/collections'
import { keywordRecordKey } from '../core/datasheet'
import type { TextFacts } from '../core/textFacts'
import { vsDefinitionsOf } from './vsDataBuild'

type RuleSource = Pick<LoadedCatalogue, 'keywords' | 'vsRoster'>

/** A rule the glossary names, and the VS Data army or Detachment rule record it is where only one has its name. */
export type NamedRuleText = { name: string; description: string; vsDataId?: string }

/**
 * The rules texts name, and the rules the VS Data records `records` reference (`references`): a caller passes a record
 * for a text whose words it does not hold, so the record names its rules instead.
 */
export function rulesReferencedIn(loaded: RuleSource, texts: readonly (string | null)[], records: readonly (TextFacts | undefined)[] = []) {
  return rulesNamed(loaded, [
    ...texts.flatMap((text) => (text ? referencedRuleNames(withoutText(text)) : [])),
    ...records.flatMap((facts) => facts?.references ?? []),
  ])
}

/** The rule names a text marks out: in bold, between carets, or in brackets. */
function referencedRuleNames(text: string): string[] {
  return [
    ...[...text.matchAll(/\*\*(.*?)\*\*|\^\^(.*?)\^\^/g)].flatMap((match) => {
      const name = (match[1] ?? match[2] ?? '').replaceAll(/\*\*|\^\^/g, '')
      return name ? [name] : []
    }),
    ...bracketedRuleReferences(text).filter((name): name is string => Boolean(name)),
  ]
}

/** A rule a glossary can name, in the order it was found, with the VS Data record it is where only one has its name. */
type NamedRule = { name: string; order: number; vsDataId?: string }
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
 * Every rule a glossary can name: VS Data's weapon and core abilities and its army and Detachment rule records, whose
 * summaries say what they do, each by its name alone with no words to carry. `plainOf` finds the rules named a keyword
 * itself, with no value, by the record it is.
 */
function ruleNameIndex(loaded: RuleSource): RuleNameIndex {
  return remember(ruleNameIndexCache, loaded, () => {
    const index = new Map<string, NamedRule[]>()
    const plainOf = new Map<string, NamedRule[]>()
    const keywordFor = keywordOf(loaded)
    const records = vsRuleRecords(loaded)
    let order = 0
    const unworded = (name: string, vsDataId?: string): NamedRule => ({
      name,
      order: order++,
      ...(vsDataId ? { vsDataId } : {}),
    })
    // A keyword goes by VS Data's name for it, as `Anti-` is Anti.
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

/** Matched rules in index order, none with words of its own. */
const namedTexts = (matched: ReadonlySet<NamedRule>): NamedRuleText[] =>
  [...matched]
    .toSorted((left, right) => left.order - right.order)
    .map(({ name, vsDataId }) => ({ name, description: '', ...(vsDataId ? { vsDataId } : {}) }))
