import { bracketedRuleReferences, normalizeRuleReference, ruleReferenceKeys } from '../core/ruleReference'
import type { LoadedCatalogue } from './catalogueIndex'
import { withoutText } from '../core/sourceText'
import { remember } from '../core/collections'
import { keywordRecordKey } from '../core/datasheet'
import type { TextFacts } from '../core/textFacts'
import { vsDefinitionsOf } from './vsDataBuild'

type RuleSource = Pick<LoadedCatalogue, 'keywords' | 'vsRoster'>

/** `vsDataId` is set only where one record has the name. */
export type NamedRuleText = { name: string; description: string; vsDataId?: string }

/**
 * `records` are for a text whose words the caller does not hold, so its record names its rules
 * (`references`) instead.
 */
export function rulesReferencedIn(loaded: RuleSource, texts: readonly (string | null)[], records: readonly (TextFacts | undefined)[] = []) {
  return rulesNamed(loaded, [
    ...texts.flatMap((text) => (text ? referencedRuleNames(withoutText(text)) : [])),
    ...records.flatMap((facts) => facts?.references ?? []),
  ])
}

/** In bold, between carets, or in brackets. */
function referencedRuleNames(text: string): string[] {
  return [
    ...[...text.matchAll(/\*\*(.*?)\*\*|\^\^(.*?)\^\^/g)].flatMap((match) => {
      const name = (match[1] ?? match[2] ?? '').replaceAll(/\*\*|\^\^/g, '')
      return name ? [name] : []
    }),
    ...bracketedRuleReferences(text).filter((name): name is string => Boolean(name)),
  ]
}

/**
 * `order` is the order it was found in, and `vsDataId` is set only where one record has the name.
 */
type NamedRule = { name: string; order: number; vsDataId?: string }
type RuleNameIndex = {
  byName: Map<string, NamedRule[]>
  plainOf: Map<string, NamedRule[]>
  keywordFor: (name: string) => string | null
}
const ruleNameIndexCache = new WeakMap<RuleSource, RuleNameIndex>()

/**
 * `Anti-FLY 3+` is Anti, `Feel No Pain 4+*` Feel No Pain and `Conversion (Thunderkyn)` Conversion;
 * only the keywords' names reach the catalogue, so a record is known by the slug of its name.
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

/** Apostrophes are made plain, as VS Data writes `Nurgle’s Gift (Aura)`. */
const ruleKey = (name: string) => normalizeRuleReference(plainApostrophes(name))
const plainApostrophes = (name: string) => name.replaceAll(/[‘’]/g, "'")

/** A name several records hold, as two factions' rules may share one, stands for none of them. */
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
 * By name alone, with no words to carry; `plainOf` finds the rules named a keyword itself, with no
 * value.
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
    // `Anti-` is Anti.
    for (const name of loaded.keywords ?? []) {
      const plain = name.replace(/-$/, '')
      const key = ruleKey(plain)
      if (!index.has(key)) index.set(key, [unworded(plain)])
      const keyword = keywordFor(name)
      if (keyword) plainOf.set(keyword, index.get(key)!)
    }
    // A name several records hold has no words of its own to show either, so it stays out.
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
 * A name none matches falls to the plain rule of the keyword it is, as `Feel No Pain X+`, never a
 * valued one.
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
 * For ability rows with no words, whose VS Data record need not reference the keyword the row
 * itself is, as `Damaged: 1-6 Wounds Remaining`.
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

/** In index order. */
const namedTexts = (matched: ReadonlySet<NamedRule>): NamedRuleText[] =>
  [...matched]
    .toSorted((left, right) => left.order - right.order)
    .map(({ name, vsDataId }) => ({ name, description: '', ...(vsDataId ? { vsDataId } : {}) }))
