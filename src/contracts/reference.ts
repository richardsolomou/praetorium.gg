import type { RuleSummaryCitation, RuleSummaryProvenance, RuleSummarySource } from './rules'

export const REFERENCE_KINDS = ['datasheet', 'deployment', 'detachment', 'disposition', 'mission', 'rule', 'terrain'] as const
export type ReferenceKind = (typeof REFERENCE_KINDS)[number]

/** `/api/reference/v1` and `/api/reference/v2` read the same corpus. */
export type ReferenceApiVersion = 1 | 2

/** A pack filter finds a force disposition's primary missions by this anchor prefix. */
export const DISPOSITION_PACK_SECTION = 'missions-'

/** As `ability` and `necrons.reanimation-protocols`. */
export type VsDataRecordRef = { kind: string; id: string }

/** `record` is the VS Data record it summarizes, where known. */
export type ServedRuleProvenance = RuleSummaryProvenance & { record?: VsDataRecordRef }

/**
 * VS Data's original wording of a rule, never the official text, in Markdown, with a Stratagem's
 * parts apart where its summary is written in them.
 */
export type ServedRuleSummary = {
  text: string
  when?: string
  target?: string
  effect?: string
  restrictions?: string
  source?: RuleSummarySource
  /** As the app's data build or a faction pack. */
  citations?: RuleSummaryCitation[]
  /** Written without an official source to check it against yet. */
  provisional?: true
  /** For several rules' summaries shown as one, what each was checked against, by its name. */
  grouped?: ServedRuleProvenance[]
  /** Set where it was found by its record rather than by the words a rule prints. */
  record?: VsDataRecordRef
}

export type ReferenceSection = {
  id: string
  title: string
  text: string
  url: string
  ruleSummary?: ServedRuleSummary
}

export type ReferenceDocument = {
  id: string
  kind: ReferenceKind
  title: string
  faction: string | null
  url: string
  sections: ReferenceSection[]
  revisions: Record<string, string>
  attribution: string[]
}

export type ReferenceSearchResult = {
  id: string
  kind: ReferenceKind
  title: string
  faction: string | null
  url: string
  section: Pick<ReferenceSection, 'id' | 'title' | 'url' | 'ruleSummary'>
  excerpt: string
  revisions: Record<string, string>
  attribution: string[]
}

export type ReferenceSearchResponse = {
  query: string
  results: ReferenceSearchResult[]
  revisions: Record<string, string>
  nextCursor: string | null
}
