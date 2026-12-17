import { normalizeRuleReference, ruleReferenceKeys } from '../core/ruleReference'
import type { LoadedCatalogue } from './catalogueIndex'
import { referencesIn } from './textFacts'
import { remember } from '../core/collections'
import { comparableText } from '../core/sourceText'
import { vsDefinitionsOf } from './vsDataBuild'

type RuleSource = Pick<LoadedCatalogue, 'keywords' | 'vsRoster'> & { index: Pick<LoadedCatalogue['index'], 'rules' | 'textFacts'> }

/** A rule the glossary names, and the VS Data army or Detachment rule record it is where only one has its name. */
export type NamedRuleText = { name: string; description: string; vsDataId?: string }

export function rulesReferencedIn(loaded: RuleSource, texts: readonly (string | null)[]) {
  return rulesNamed(loaded, referencesIn(texts, loaded.index.textFacts))
}

/** A rule's wordings by what they say, so one rule copied into several files is one wording. */
type NamedRule = { name: string; descriptions: Map<string, string>; order: number; vsDataId?: string }
const wording = (description: string) => [comparableText(description), description] as const
const ruleNameIndexCache = new WeakMap<RuleSource, Map<string, NamedRule[]>>()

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
 * the VS Data record of that name where there is one; a name only VS Data holds has no words to carry.
 */
function ruleNameIndex(loaded: RuleSource) {
  return remember(ruleNameIndexCache, loaded, () => {
    const index = new Map<string, NamedRule[]>()
    let order = 0
    for (const rule of loaded.index.rules.values()) {
      if (!rule.name || !rule.description) continue
      const key = normalizeRuleReference(rule.name)
      const bucket = index.get(key) ?? []
      if (!index.has(key)) index.set(key, bucket)
      const existing = bucket.find((candidate) => candidate.name === rule.name)
      if (existing && !existing.descriptions.has(comparableText(rule.description))) existing.descriptions.set(...wording(rule.description))
      else if (!existing) bucket.push({ name: rule.name, descriptions: new Map([wording(rule.description)]), order: order++ })
    }
    const unworded = (name: string, vsDataId?: string): NamedRule => ({
      name,
      descriptions: new Map([['', '']]),
      order: order++,
      ...(vsDataId ? { vsDataId } : {}),
    })
    for (const name of loaded.keywords ?? []) {
      const key = normalizeRuleReference(name)
      if (!index.has(key)) index.set(key, [unworded(name)])
    }
    // A name several records hold names none: with no words of its own either, it has nothing to show, so it stays out.
    for (const [key, { name, ids }] of vsRuleRecords(loaded)) {
      if (ids.size !== 1) continue
      const vsDataId = [...ids][0]!
      const bucket = index.get(key)
      if (!bucket) index.set(key, [unworded(name, vsDataId)])
      else for (const rule of bucket) rule.vsDataId ??= vsDataId
    }
    return index
  })
}

export function rulesNamed(loaded: RuleSource, names: readonly string[]): NamedRuleText[] {
  const index = ruleNameIndex(loaded)
  const matched = new Set<NamedRule>()
  for (const reference of names) {
    for (const key of ruleReferenceKeys(reference)) {
      for (const candidate of index.get(key) ?? []) matched.add(candidate)
    }
  }
  return [...matched]
    .toSorted((left, right) => left.order - right.order)
    .flatMap(({ name, descriptions, vsDataId }) =>
      descriptions.size === 1 ? [{ name, description: descriptions.values().next().value!, ...(vsDataId ? { vsDataId } : {}) }] : [],
    )
}
