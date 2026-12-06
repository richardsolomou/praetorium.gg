import { ruleSummaryBlocks, type RuleSummaries, type RuleSummary } from '../contracts/rules'
import { hasTextTokens, type TextToken, textToken, textTokensIn } from '../core/sourceText'

/** A summary describes a whole rule, so it stands in only for tokens showing whole strings, not one bullet of a list. */
const WHOLE_STRING = new Set(['prose', 'plain', 'trim'])

/** The tokens of a text a summary can stand in for: none unless every one shows a whole string. */
export function wholeRuleTokens(text: string) {
  const tokens = hasTextTokens(text) ? textTokensIn(text) : []
  return tokens.every((token) => WHOLE_STRING.has(token.transform)) ? tokens : []
}

/** The whole rule a clause of it is cut from, as a card's When Drawn condition is from its When Drawn rule. */
export const wholeRuleOf = (clause: string) =>
  textTokensIn(clause)
    .map((token) => textToken({ ...token, transform: 'plain' }))
    .join('')

/**
 * The records of the rules printing every token's string, by `kind:id`, with their summaries. A line several rules share,
 * such as a stratagem's timing, narrows the rule down only together with the others; rules left alike print the same
 * words, as one stratagem several detachments offer or a Storm Shield's words that are also a Relic Shield's, so the
 * first one's summary describes them all wherever no owner picks one.
 */
export function recordsPrinting(
  tokens: readonly TextToken[],
  ofFile: ReadonlyMap<string, RuleSummaries | undefined>,
): { id: string; summary: RuleSummary }[] {
  const [first = [], ...rest] = tokens.map((token) => ofFile.get(token.file)?.texts[token.hash] ?? [])
  return rest
    .reduce((shared, holders) => shared.filter((id) => holders.includes(id)), first)
    .flatMap((id) => {
      const summary = tokens.map((token) => ofFile.get(token.file)?.records[id]).find(Boolean)
      return summary ? [{ id, summary }] : []
    })
}

/**
 * The tokens with each naming a file a data update replaced moved to the file its string lives in now, where `homes`
 * names one by its hash: an older battle or saved reminder keeps the tokens it began with.
 */
export const tokensAtHome = (
  tokens: readonly TextToken[],
  ofFile: ReadonlyMap<string, RuleSummaries | undefined>,
  homes: Readonly<Record<string, string | null>> | undefined,
): TextToken[] =>
  tokens.map((token) => {
    const home = ofFile.get(token.file)?.replaced && homes?.[token.hash]
    return home ? { ...token, file: home } : token
  })

/** A summary as plain text, for a screen that draws no markup: paragraphs apart, list items on lines of their own. */
export const summaryPlainText = (summary: RuleSummary) =>
  ruleSummaryBlocks(summary)
    .map((block) =>
      'paragraph' in block
        ? block.paragraph.map((run) => run.text).join('')
        : block.items
            .map((item, at) => `${block.list === 'ordered' ? `${at + 1}.` : '•'} ${item.map((run) => run.text).join('')}`)
            .join('\n'),
    )
    .join('\n\n')

/**
 * The keys a weapon or core ability, or a core rule such as Benefit of Cover that an ability grants, named on a
 * datasheet may have: its name, then without the value it takes, as "Feel No Pain 5+" is the core ability Feel No Pain.
 */
export function abilityKeysNamed(name: string): string[] {
  const slug = name
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '')
  // A value it takes, as "Deadly Demise D6+2" or "Feel No Pain 5+", and a qualifier, as "Devastating Wounds: Monster/Vehicle".
  const plain = slug.replace(/(?:-(?:\d*d\d+|\d+))+$/, '')
  const unqualified: string[] = name.includes(':')
    ? abilityKeysNamed(name.slice(0, name.indexOf(':'))).map((key) => key.slice(key.indexOf(':') + 1))
    : []
  return [...new Set([slug, plain, ...unqualified])].flatMap((key) => [`weapon-ability:${key}`, `core-ability:${key}`, `core-rule:${key}`])
}

/**
 * A rule's summary as both an alert's dialog and the watch read one. A rule keyed by its VS Data id reads that record's
 * summary, else the same record among those its words print, never another rule of its name. One with no key reads as
 * its words, owner and name find it, as a frozen alert with no words does. Undefined while asked for, null where none.
 */
export const idFirstSummary = (
  rule: { text: string; vsDataId?: string },
  byId: (id: string) => RuleSummary | null | undefined,
  owned: () => RuleSummary | null | undefined,
  sameRecord: (key: string) => RuleSummary | null | undefined = () => null,
): RuleSummary | null | undefined => {
  if (!rule.vsDataId) return owned()
  const found = byId(rule.vsDataId)
  return found === null ? sameRecord(`ability:${rule.vsDataId}`) : found
}
