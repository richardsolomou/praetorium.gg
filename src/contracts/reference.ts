import type { TextPointer } from '../core/sourceText'
import type { RuleSummaryCitation, RuleSummaryProvenance, RuleSummarySource } from './rules'

export const REFERENCE_KINDS = ['datasheet', 'deployment', 'detachment', 'disposition', 'mission', 'rule', 'terrain'] as const
export type ReferenceKind = (typeof REFERENCE_KINDS)[number]

/** The anchor prefix of a force disposition's primary missions in one pack, which a pack filter finds it by. */
export const DISPOSITION_PACK_SECTION = 'missions-'

/** A VS Data record by its kind and id, as `ability` and `necrons.reanimation-protocols`. */
export type VsDataRecordRef = { kind: string; id: string }

/** What one rule's summary was checked against, by the rule's name, and the VS Data record it summarizes where known. */
export type ServedRuleProvenance = RuleSummaryProvenance & { record?: VsDataRecordRef }

/**
 * A VS Data summary as agents read it: Praetorium's own wording of a rule, never the official text, in Markdown, with a
 * Stratagem's parts apart where its summary is written in them.
 */
export type ServedRuleSummary = {
  text: string
  when?: string
  target?: string
  effect?: string
  restrictions?: string
  /** The official source the summary was checked against, where it names one. */
  source?: RuleSummarySource
  /** The official publications the summary cites, as the app's data build or a faction pack. */
  citations?: RuleSummaryCitation[]
  /** A summary VS Data has written without an official source to check it against yet. */
  provisional?: true
  /** For several rules' summaries shown as one, what each was checked against, by its name. */
  grouped?: ServedRuleProvenance[]
  /** The VS Data record the summary is, where it was found by its record rather than by the words a rule prints. */
  record?: VsDataRecordRef
}

export type ReferenceSection = {
  id: string
  title: string
  text: string
  url: string
  /** Praetorium's own wording of the rule this section names, where VS Data summarizes it. */
  ruleSummary?: ServedRuleSummary
  /** Where the rules text this section withholds lives upstream, where no summary stands in for it. */
  textSources?: TextPointer[]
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
  section: Pick<ReferenceSection, 'id' | 'title' | 'url' | 'ruleSummary' | 'textSources'>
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
