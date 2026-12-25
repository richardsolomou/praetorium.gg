import type { RuleDocument, RuleEntry, RuleIndex, RuleReference } from '../contracts/rules'
import { remember } from '../core/collections'

/**
 * Small enough to load with any rules page, so a rule that quotes `(10.05)` can link to it; numbers are collected per
 * document because each has its own, such as Combat Patrol's `01.03`.
 */
export const ruleIndexOf = (documents: readonly RuleDocument[]): RuleIndex => remember(indexes, documents, () => buildRuleIndex(documents))

const indexes = new WeakMap<readonly RuleDocument[], RuleIndex>()

function buildRuleIndex(documents: readonly RuleDocument[]): RuleIndex {
  const references: RuleReference[] = []
  const summaries = documents.map((document) => {
    const claimed = new Set<string>()
    return {
      id: document.id,
      slug: document.slug,
      title: document.title,
      sections: document.sections.map((section) => ({
        id: section.id,
        slug: section.slug,
        title: section.title,
        entries: section.entries.map((entry) => {
          for (const { code, anchor, title } of numbersIn(entry)) {
            if (claimed.has(code)) continue
            claimed.add(code)
            references.push({ code, title, anchor, document: document.slug, section: section.slug })
          }
          return { anchor: entry.anchor, code: entry.code, title: entry.title }
        }),
      })),
    }
  })
  return { documents: summaries, references }
}

/** The entry's own number, then each clarification numbered beneath it. */
const numbersIn = (entry: RuleEntry) =>
  [entry, ...entry.clarifications].flatMap(({ code, anchor, title }) => (code ? [{ code, anchor, title }] : []))

export function ruleSectionOf(documents: readonly RuleDocument[], documentSlug: string, sectionSlug: string) {
  const document = documents.find((candidate) => candidate.slug === documentSlug)
  const section = document?.sections.find((candidate) => candidate.slug === sectionSlug)
  return document && section ? { document: { slug: document.slug, title: document.title }, section } : null
}
