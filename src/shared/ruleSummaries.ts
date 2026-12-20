import { ruleSummaryBlocks, type RuleSummary } from '../contracts/rules'
import { KEYWORD_RECORD_KINDS } from '../core/datasheet'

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
