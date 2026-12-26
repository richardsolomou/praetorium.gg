/** As 01.02.06 beneath Units and Models. */
export type RuleClarification = { id: string; code: string | null; anchor: string; title: string }

export type RuleEntry = {
  id: string
  code: string | null
  anchor: string
  /** Older links still name the addresses the rule had before VS Data outlined the documents. */
  formerAnchors: string[]
  title: string
  clarifications: RuleClarification[]
  /** The CP of the core Stratagem the rule prints. */
  cost: number | null
}

export type RuleSection = { id: string; slug: string; title: string; entries: RuleEntry[] }
export type RuleDocument = { id: string; slug: string; title: string; sections: RuleSection[] }
type RuleEntrySummary = { anchor: string; code: string | null; title: string }
type RuleSectionSummary = { id: string; slug: string; title: string; entries: RuleEntrySummary[] }
export type RuleDocumentSummary = { id: string; slug: string; title: string; sections: RuleSectionSummary[] }
export type RuleReference = { code: string; document: string; section: string; anchor: string; title: string }
export type RuleIndex = { documents: RuleDocumentSummary[]; references: RuleReference[] }
/**
 * Part of a rules section's query key, so a section a device saved in an earlier shape is never
 * read as this one.
 */
export const RULE_OUTLINE = 'vs-data'

export type RuleSummaryLink = { document: string; section: string; anchor: string }
/** `ability` is the weapon or core ability whose summary the run's tooltip shows, as `kind:id`. */
export type RuleSummaryInline = { text: string; bold?: true; link?: RuleSummaryLink; ability?: string }
export type RuleSummaryBlock = { paragraph: RuleSummaryInline[] } | { list: 'ordered' | 'unordered'; items: RuleSummaryInline[][] }
/** In the order a card gives its parts, by the label each opens with. */
export const STRATAGEM_PARTS = { when: 'When', target: 'Target', effect: 'Effect', restrictions: 'Restrictions' } as const
export type RuleSummaryParts = {
  when: RuleSummaryBlock[]
  target: RuleSummaryBlock[]
  effect: RuleSummaryBlock[]
  restrictions?: RuleSummaryBlock[]
}
export type RuleSummary = ({ blocks: RuleSummaryBlock[]; parts?: undefined } | { parts: RuleSummaryParts; blocks?: undefined }) & {
  /** Points the official text leaves open, which the summary reads one way. */
  questions: string[]
  source?: RuleSummarySource
  citations?: RuleSummaryCitation[]
  /** Written without an official source to check it against yet. */
  provisional?: true
  /** For several rules' summaries shown as one. */
  grouped?: RuleSummaryProvenance[]
}
export type RuleSummaryProvenance = { name: string; source?: RuleSummarySource; citations?: RuleSummaryCitation[]; provisional?: true }
export type RuleSummarySource = { title: string; url?: string; page?: string }
/** The app, by its version and data build, or a publisher's document. */
export type RuleSummaryCitation = {
  type: string
  title: string
  url?: string
  page?: string
  appVersion?: string
  dataBuild?: number
  releaseDate?: string
}

/**
 * A Stratagem's are its parts, each opening with its bold label; a summary saved before parts stood
 * alone holds both.
 */
export function ruleSummaryBlocks(summary: RuleSummary): RuleSummaryBlock[] {
  const { parts } = summary
  if (!parts) return summary.blocks
  return Object.entries(STRATAGEM_PARTS).flatMap(([part, label]) => {
    const [first, ...rest] = parts[part as keyof RuleSummaryParts] ?? []
    if (!first) return []
    const labelled = [{ text: `${label}:`, bold: true as const }, { text: ' ' }]
    return 'paragraph' in first
      ? [{ paragraph: [...labelled, ...first.paragraph] }, ...rest]
      : [{ paragraph: labelled.slice(0, 1) }, first, ...rest]
  })
}
/**
 * `texts` names the records printing each string, by its hash, since several rules can share a
 * line, and `entries` the record of each rules-document entry by its id.
 */
/**
 * Asked for in place of a source file: mission data carries VS Data IDs, never tokens, so these are
 * keyed `kind:id`.
 */
export const MISSION_SUMMARIES = 'missions'
/** Asked for in place of a source file, keyed `core-rule:id`. */
export const RULE_SUMMARIES = 'rules'
export type RuleSummaries = {
  records: Record<string, RuleSummary>
  /**
   * Always empty, but builds released before November 2026 read it from every file they ask for, in
   * an open tab or an offline install, and would throw without it.
   */
  texts: Record<string, string[]>
  entries: Record<string, string>
}
