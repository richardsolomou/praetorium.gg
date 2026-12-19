import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import {
  type RuleSummary,
  type RuleSummaryBlock,
  type RuleSummaryInline,
  type RuleSummaryParts,
  STRATAGEM_PARTS,
} from '../../contracts/rules'
import { titleCaseAbility } from '../../shared/catalogueAbilityGrants'
import { useAbilitySummary } from '../ruleSummaries'
import { HoverTooltip } from './HoverTooltip'

/**
 * A VS Data summary, which everyone can read: original wording that says where the official text leaves a point open.
 * Its paragraphs, lists and runs are drawn from the blocks the server read, so the summary cannot mark itself up further.
 */
export function RuleSummaryText({
  summary,
  className,
  abilities = true,
  links = true,
}: {
  summary: RuleSummary
  className?: string
  /** Whether the abilities it names open their own summaries, which one shown in a tooltip does not. */
  abilities?: boolean
  links?: boolean
}) {
  return (
    <div data-rule-summary className={cn('mt-2 space-y-1.5 font-rules text-sm text-dim', className)}>
      {summary.parts ? (
        <Parts parts={summary.parts} abilities={abilities} links={links} />
      ) : (
        <Blocks blocks={summary.blocks} abilities={abilities} links={links} />
      )}
      {summary.questions.map((question) => (
        <p key={question} className="font-sans text-xs text-faint italic">
          The official text leaves this open: {question}
        </p>
      ))}
    </div>
  )
}

/**
 * A Stratagem's parts, each beside its label, as its card lays them out. From where Stratagems stand side by side, the
 * label column keeps the widest label's width, so their parts line up whether or not each has Restrictions.
 */
function Parts({ parts, abilities, links }: { parts: RuleSummaryParts; abilities: boolean; links: boolean }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[0.75em] gap-y-[0.4em]">
      {Object.entries(STRATAGEM_PARTS).map(([part, label]) => {
        const blocks = parts[part as keyof RuleSummaryParts]
        return blocks ? (
          <div key={part} className="col-span-2 grid grid-cols-subgrid items-baseline">
            <dt className="font-sans text-xs text-dim md:min-w-[5.75em]">{label}</dt>
            <dd className="space-y-1.5">
              <Blocks blocks={blocks} abilities={abilities} links={links} />
            </dd>
          </div>
        ) : null
      })}
    </dl>
  )
}

/** A summary's paragraphs and lists, or wording Praetorium writes in the same shape, each block keyed by its text. */
export function Blocks({
  blocks,
  abilities = true,
  links = true,
}: {
  blocks: readonly RuleSummaryBlock[]
  abilities?: boolean
  links?: boolean
}) {
  return blocks.map((block) =>
    'paragraph' in block ? (
      <p key={textOf(block.paragraph)}>
        <Runs runs={block.paragraph} abilities={abilities} links={links} />
      </p>
    ) : (
      <List key={block.items.map(textOf).join('\n')} ordered={block.list === 'ordered'}>
        {block.items.map((item) => (
          <li key={textOf(item)}>
            <Runs runs={item} abilities={abilities} links={links} />
          </li>
        ))}
      </List>
    ),
  )
}

/** The text of blocks, which tells one apart from another. */
export const blocksText = (blocks: readonly RuleSummaryBlock[]) =>
  blocks.map((block) => ('paragraph' in block ? textOf(block.paragraph) : block.items.map(textOf).join('\n'))).join('\n\n')

/** What stands in a summary's place while it is asked for, in the size of a short one. */
export function RuleSummarySkeleton({ className }: { className?: string }) {
  return (
    <div data-rule-summary-loading aria-hidden className={cn('mt-2 space-y-1.5', className)}>
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-2/3" />
    </div>
  )
}

function List({ ordered, children }: { ordered: boolean; children: ReactNode }) {
  const className = cn('space-y-0.5 pl-4', ordered ? 'list-decimal' : 'list-disc')
  return ordered ? <ol className={className}>{children}</ol> : <ul className={className}>{children}</ul>
}

export const textOf = (runs: readonly RuleSummaryInline[]) => runs.map((run) => run.text).join('')

/** A line's runs, each keyed by where it starts in the line. */
export function Runs({
  runs,
  abilities = true,
  links = true,
}: {
  runs: readonly RuleSummaryInline[]
  abilities?: boolean
  links?: boolean
}) {
  let start = 0
  return runs.map((run) => {
    const key = start
    start += run.text.length
    return <Run key={key} run={{ ...run, ability: abilities ? run.ability : undefined, link: links ? run.link : undefined }} />
  })
}

function Run({ run }: { run: RuleSummaryInline }) {
  // A bold link keeps the link's colour, so it still reads as one.
  const shown = run.bold ? <strong className={cn('font-semibold', !run.link && 'text-bone')}>{run.text}</strong> : run.text
  if (run.ability) return <AbilityRun text={run.text} ability={run.ability} shown={<Run run={{ ...run, ability: undefined }} />} />
  if (!run.link) return shown
  return (
    <Link
      to="/rules/$documentId/$sectionId"
      params={{ documentId: run.link.document, sectionId: run.link.section }}
      hash={run.link.anchor}
      // Underlined, as DESIGN.md has every link, so it reads as one inside a paragraph without its colour.
      className="text-info underline hover:text-parchment"
    >
      {shown}
    </Link>
  )
}

/** An ability the summary names, such as `[RAPID FIRE 1]`, printed as it stands and opening that ability's summary. */
function AbilityRun({ text, ability, shown }: { text: string; ability: string; shown: ReactNode }) {
  const summary = useAbilitySummary({ key: ability })
  if (!summary) return shown
  return (
    <HoverTooltip
      title={titleCaseAbility(text.replaceAll(/^\[|\]$/g, ''))}
      body={<RuleSummaryText summary={summary} className="mt-0 text-xs" abilities={false} />}
      className="font-semibold text-parchment hover:text-bone"
    >
      {text}
    </HoverTooltip>
  )
}
