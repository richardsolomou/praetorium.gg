import { createContext, type ReactNode, useContext, useMemo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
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
 * The catalogues underline the odd word with `<ins>`, which this page would print as text, so the tag goes and its
 * words stay.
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
/** Captures how deep the bullet is indented, and the quote or bold run it opens. */
const PRINTED_BULLET = /^( *)([‘'"“]|\*\*)?[■▪•▫◦][ \t\u00a0]*(?=\S)/

/**
 * A wargear option lists its choices along one line, so each square starts its own bullet, and an unindented line after
 * one is prose rather than more of its last item.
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

/** Markdown has no table this source's rows fit. */
const TABLE = /<table>[^]*?(?:<\/table>|$)/g

type RuleSegment = { kind: 'markdown' | 'table'; text: string }

/** Tables stay whole for the `ruleMarkup` reader, and the words around them are read as Markdown. */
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

/**
 * A rule the text names by token shows its VS Data summary. `authored` opts into displaying supplied words, including
 * the simulator's display-only fallback for text already held in an older battle freeze. `vsDataId` is read before the name.
 */
export function RuleText({
  vsDataId,
  catalogueId,
  ...rule
}: RuleTextProps & {
  vsDataId?: string
  /** Else the `DatasheetUnit` owner's around it. */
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
  fallback?: ReactNode
  /** Finds the summary through the datasheet around it where the text alone does not. */
  name?: string
  /** The BSData profile id, which VS Data may alias the ability by. */
  abilityId?: string
}

function WordedRule({ text, rules = noRules, className, authored = false, name, abilityId, fallback }: RuleTextProps) {
  // A rule with no text of its own, such as a core ability a faction lists, is VS Data's rule of its name too.
  if (hasTextTokens(text) || (!text && name))
    return name ? <SummarizedRule className={className} name={name} abilityId={abilityId} fallback={fallback} /> : fallback
  return authored ? <RuleTextBody text={text} rules={rules} className={className} /> : fallback
}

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
  fallback?: ReactNode
  /**
   * Shown only when its rules version and the current one were read and publish no such record, never where the read
   * failed; `fallback` where not given.
   */
  unpublished?: ReactNode
  /** A summary shown in a tooltip does not open others. */
  abilities?: boolean
}) {
  const read = useVsDataSummaryRead(catalogueId, id)
  if (read === undefined) return <RuleSummarySkeleton className={className} />
  if (read === 'failed') return fallback
  if (read) return <RuleSummaryText summary={read} className={className} abilities={abilities} />
  return unpublished === undefined ? fallback : unpublished
}

/** Needs a `DatasheetUnit` around it. */
export function SummaryByName({ name, className, fallback = null }: { name: string; className?: string; fallback?: ReactNode }) {
  const summary = useUnitAbilitySummary(name, true)
  if (summary === undefined) return <RuleSummarySkeleton className={className} />
  return summary ? <RuleSummaryText summary={summary} className={className} /> : fallback
}

function SummarizedRule({
  className,
  name,
  abilityId,
  fallback,
}: {
  className?: string
  name: string
  abilityId?: string
  fallback: ReactNode
}) {
  const [shown] = useSourcedRuleSummaries([{ text: '', owner: useContext(DatasheetUnit), name, abilityId }])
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
          if (segment.kind === 'table') return <RuleMarkup key={key} markup={segment.text} />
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
