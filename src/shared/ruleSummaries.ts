import { ruleSummaryBlocks, type RuleSummaries, type RuleSummary } from '../contracts/rules'
import { KEYWORD_RECORD_KINDS } from '../core/datasheet'
import type { TextToken } from '../core/sourceText'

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
 * The keys a weapon or core ability, a core keyword such as MOBILE, or a core rule such as Benefit of Cover that an
 * ability grants, named on a datasheet may have: its name, then without the value it takes, as "Feel No Pain 5+" is the core ability Feel No Pain.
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
  return [...new Set([slug, plain, ...unqualified])].flatMap((key) => [
    ...KEYWORD_RECORD_KINDS.map((kind) => `${kind}:${key}`),
    `core-rule:${key}`,
  ])
}
