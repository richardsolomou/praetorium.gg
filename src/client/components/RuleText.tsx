import { createContext, type ReactNode, useContext, useMemo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import type { RuleLinks } from '../ruleLinks'
import { Keyword, type KeywordRule } from './Keyword'
import { RuleMarkup } from './RuleMarkup'
import { RuleSummarySkeleton, RuleSummaryText } from './RuleSummaryText'
import { DatasheetUnit, ownerCatalogueId, useSourcedRuleSummaries, useUnitAbilitySummary, useVsDataSummaryRead } from './UnitFromVsData'
import { hasTextTokens } from '../../core/sourceText'

const noRules: KeywordRule[] = []
const Rules = createContext<KeywordRule[]>(noRules)
const components: Components = {
  p: ({ children }) => <p>{children}</p>,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
  hr: () => <Separator className="bg-edge" />,
  strong: RuleReference,
}

/**
 * Source prose as the Markdown the page draws.
 *
 * The catalogues underline the odd word with `<ins>`, which says nothing this page
 * renders, so the words inside it stay and the tag goes — unread, it would print
 * itself in the middle of a sentence.
 */
export function ruleMarkdown(text: string) {
  return printedBullets(
    text
      .replaceAll('^^', '')
      .replaceAll(/<\/?ins>/g, '')
      .replaceAll(/^[ \t\u00a0]+/gm, (indent) => indent.replaceAll('\u00a0', ' ')),
  ).replaceAll(/(?<!\*)\[([\p{L}\p{N} +'"’:/\p{Pd}]+)\](?!\*)/gu, '**[$1]**')
}

/** A square the catalogues print after other words on a line, where a quote or bold run opening the line does not count. */
const RUN_IN_BULLET = /(?<=\S)(?<!^[^\S\n]*(?:[‘'"“]|\*\*))[^\S\n]*([■▪•▫◦])(?=[^\S\n])/gm
/** A line the catalogues open with a printed square, their bullet: how deep it is indented, and the quote or bold run it opens. */
const PRINTED_BULLET = /^( *)([‘'"“]|\*\*)?[■▪•▫◦][ \t\u00a0]*(?=\S)/

/**
 * The catalogues' printed bullets as Markdown's. A wargear option lists its choices along
 * one line, so each square there starts a bullet of its own. A bullet never continues onto
 * an unindented line, so such a line is the prose after the list rather than more of its last item.
 */
function printedBullets(text: string) {
  const lines = text.replaceAll(RUN_IN_BULLET, '\n$1').split('\n')
  return lines
    .map((line, at) => {
      const bullet = PRINTED_BULLET.exec(line)
      if (!bullet) return line
      const item = `${bullet[1]}- ${bullet[2] ?? ''}${line.slice(bullet[0].length)}`
      const next = lines[at + 1] ?? ''
      return /^[^\s-]/.test(next) && !PRINTED_BULLET.test(next) ? `${item}\n` : item
    })
    .join('\n')
}

/** A table, and the prose either side of it. Markdown has no table this source's rows fit. */
const TABLE = /<table>[^]*?(?:<\/table>|$)/g

type RuleSegment = { kind: 'markdown' | 'table'; text: string }

/**
 * The prose a page draws as Markdown, and the tables it cannot.
 *
 * A card that rolls on a table writes it as the source's own rows, which the reader
 * in `ruleMarkup` already knows how to draw. Those rows stay whole here and the
 * words around them are read as Markdown, so neither reading has to answer for the
 * other.
 */
export function ruleSegments(text: string): RuleSegment[] {
  const segments: RuleSegment[] = []
  let read = 0
  const prose = (upTo: number) => {
    const markdown = ruleMarkdown(text.slice(read, upTo))
    if (markdown.trim()) segments.push({ kind: 'markdown', text: markdown })
  }
  for (const match of text.matchAll(TABLE)) {
    prose(match.index)
    segments.push({ kind: 'table', text: match[0] })
    read = match.index + match[0].length
  }
  prose(text.length)
  return segments
}

const noLinks: RuleLinks = new Map()

/**
 * A rule as a reader sees it. Praetorium never shows a source's own wording: a rule the source prints, which
 * the text names by token, shows its VS Data summary or nothing at all. `authored` marks words the app writes itself.
 * A rule that names its VS Data record (`vsDataId`) shows that record's summary first, and its words only where the rules
 * version has none, as an older saved answer's record may not be published.
 */
export function RuleText({
  vsDataId,
  catalogueId,
  ...rule
}: RuleTextProps & {
  /** The VS Data record the rule is, read before its words or its name. */
  vsDataId?: string
  /** The catalogue whose rules version `vsDataId` is read in; else the `DatasheetUnit` owner's around it. */
  catalogueId?: string
}) {
  const owner = useContext(DatasheetUnit)
  const recordCatalogue = catalogueId ?? (owner ? ownerCatalogueId(owner) : undefined)
  if (vsDataId && recordCatalogue)
    return (
      <SummaryById
        catalogueId={recordCatalogue}
        id={vsDataId}
        className={rule.className}
        fallback={rule.fallback ?? null}
        unpublished={<WordedRule {...rule} fallback={rule.fallback ?? null} />}
      />
    )
  return <WordedRule {...rule} fallback={rule.fallback ?? null} />
}

type RuleTextProps = {
  text: string
  rules?: KeywordRule[]
  className?: string
  authored?: boolean
  /** Whether its words may name a record the owner around it does not reach, as a Detachment rule's alert does. */
  anyOwner?: boolean
  /** What shows where the rule has no summary and no words of the app's own. */
  fallback?: ReactNode
  /** The ability's name, which finds its summary through the datasheet around it where its text alone does not. */
  name?: string
  /** The ability's BSData profile id, which VS Data may alias it by. */
  abilityId?: string
}

/** A rule by its words: the record its tokens print, its owner's of its name, or the app's own Markdown. */
function WordedRule({ text, rules = noRules, className, authored = false, name, abilityId, anyOwner, fallback }: RuleTextProps) {
  // A rule with no text of its own, such as a core ability a faction lists, is VS Data's rule of its name.
  if (hasTextTokens(text) || (!text && name))
    return <SummarizedRule text={text} className={className} name={name} abilityId={abilityId} anyOwner={anyOwner} fallback={fallback} />
  return authored ? <RuleTextBody text={text} rules={rules} className={className} /> : fallback
}

/** A rule VS Data publishes, by its VS Data id in the rules version `catalogueId` is of. */
export function SummaryById({
  catalogueId,
  id,
  className,
  fallback = null,
  unpublished,
  abilities,
}: {
  catalogueId: string
  id: string
  className?: string
  /** What shows where it has no summary, as where its rules version could not be read. */
  fallback?: ReactNode
  /**
   * What shows where its rules version, and the current one, were read and publish no such record, as the words an older
   * answer names it by: never where the read failed, as the record may be there. `fallback` where not given.
   */
  unpublished?: ReactNode
  /** Whether the abilities it names open their own summaries, which one shown in a tooltip does not. */
  abilities?: boolean
}) {
  const read = useVsDataSummaryRead(catalogueId, id)
  if (read === undefined) return <RuleSummarySkeleton className={className} />
  if (read === 'failed') return fallback
  if (read) return <RuleSummaryText summary={read} className={className} abilities={abilities} />
  return unpublished === undefined ? fallback : unpublished
}

/** A rule the catalogue prints no text for, by its owner's VS Data record of its exact name inside `DatasheetUnit`. */
export function SummaryByName({ name, className, fallback = null }: { name: string; className?: string; fallback?: ReactNode }) {
  const summary = useUnitAbilitySummary(name, true)
  if (summary === undefined) return <RuleSummarySkeleton className={className} />
  return summary ? <RuleSummaryText summary={summary} className={className} /> : fallback
}

function SummarizedRule({
  text,
  className,
  name,
  abilityId,
  anyOwner,
  fallback,
}: {
  text: string
  className?: string
  name?: string
  abilityId?: string
  anyOwner?: boolean
  fallback: ReactNode
}) {
  const [shown] = useSourcedRuleSummaries([{ text, owner: useContext(DatasheetUnit), name, abilityId, anyOwner }])
  if (shown === undefined) return <RuleSummarySkeleton className={className} />
  return shown ? <RuleSummaryText summary={shown} className={className} /> : fallback
}

function RuleTextBody({ text, rules, className }: { text: string; rules: KeywordRule[]; className?: string }) {
  const segments = useMemo(() => ruleSegments(text), [text])
  return (
    <Rules value={rules}>
      <div className={cn('mt-2 space-y-2 font-rules text-sm text-dim', className)}>
        {segments.map((segment, at) => {
          const key = `${segment.kind}-${at}`
          if (segment.kind === 'table') return <RuleMarkup key={key} markup={segment.text} links={noLinks} />
          return (
            <Markdown key={key} components={components}>
              {segment.text}
            </Markdown>
          )
        })}
      </div>
    </Rules>
  )
}

function RuleReference({ children }: { children?: ReactNode }) {
  const rules = useContext(Rules)
  const name = typeof children === 'string' ? children : null
  return <strong className="font-semibold text-bone">{name ? <Keyword name={name} rules={rules} /> : children}</strong>
}
