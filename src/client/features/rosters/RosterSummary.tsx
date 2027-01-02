import type { ReactNode } from 'react'
import { factionColour } from '../../../core/factionColours'
import { listSizeLabel, pointsBudgetOf } from '../../../core/battleFormat'
import { isPatrolList, type OfferedPatrol } from '../../../core/combatPatrol'
import { rosterLabel } from '../../../core/rosterLabel'
import { TimeAgo } from '../../components/TimeAgo'
import { useDateFormatting } from '../../dates'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { rosterWaivers, WaiverChip } from '../../components/FormatWaivers'
import { useBattleSizes } from '../../components/battleSizes'
import { dispositionTag, OUTLINE_TAG } from '../../components/rosterSetup'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { CornerDownRight, Lock } from 'lucide-react'
import { RosterDifferenceChips, RosterDifferenceLine, type VariantSetup } from './RosterDifferences'
import type { SavedRoster } from './rosterLibrary'
import { VISIBILITY_NAME } from './visibility'
import type { CatalogueEdition } from '../../../core/catalogueEdition'
import { countLabel } from '../../text'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

type RosterCardFacts = Pick<
  SavedRoster,
  'name' | 'detachmentIds' | 'disposition' | 'limit' | 'pointsBudget' | 'unitCount' | 'updatedAt' | 'waivedRules'
> &
  Partial<Pick<SavedRoster, 'visibility' | 'locked'>>

export type RosterSummaryFaction = FactionPresentation & {
  edition?: CatalogueEdition | null
  detachments: { id: string; name: string }[]
  patrols?: readonly OfferedPatrol[]
}
export type RosterProblem = 'over-limit' | 'not-legal'

/** Someone else's rosters, listed as the library lists the player's own: one ruled stack, with a line of who made it and what to do under the summary. */
export const ROSTER_ROWS = 'card-stack'
/**
 * The fill and the rim's lift are variables, so hover and selection change them without covering the rules, and a
 * hovered card rises over its neighbour so its lifted rule shows on both edges.
 */
export const ROSTER_CARD_STILL =
  'border-y border-transparent [--card-fill:var(--color-void)] transition-[--card-fill,--rim-lift] data-selected:[--card-fill:var(--color-raised)]'
export const ROSTER_CARD = `${ROSTER_CARD_STILL} hover:z-1 hover:[--card-fill:var(--color-panel)] hover:[--rim-lift:20%]`
/**
 * The rules run from the faction's colour at the left to the plain edge, and hovering adds 20 points of it, or of the
 * hovered-border grey on a card without one.
 */
export function rosterCardStyle(faction?: { slug: string; displayName: string }) {
  const rim = faction
    ? `color-mix(in oklab, ${factionColour(faction.slug, faction.displayName)} calc(25% + var(--rim-lift)), var(--color-edge))`
    : 'color-mix(in oklab, var(--color-runner-hi) var(--rim-lift), var(--color-edge))'
  return {
    background: [
      'linear-gradient(var(--card-fill), var(--card-fill)) padding-box',
      `linear-gradient(105deg, ${rim}, var(--color-edge) 50%) border-box`,
    ].join(', '),
  }
}
/**
 * `px-1`, widened inside a `phone-bleed` by what its link's own `p-1` leaves of the gutter so the summary lines up with
 * the section's heading, and named `--card-px` for a control placed on the card.
 */
export const ROSTER_CARD_PX = 'px-(--card-px) [--card-px:max(--spacing(1),calc(var(--phone-bleed,0px)-var(--spacing)))]'
export const ROSTER_ROW = `relative overflow-hidden ${ROSTER_CARD_PX} py-1.5 ${ROSTER_CARD}`
export const ROSTER_ROW_LINK = 'flex min-w-0 p-1'
/** Starts where the summary's lines do: at the faction mark's edge on a phone, under the name beyond. */
export const ROSTER_ROW_FOOT = 'flex flex-wrap items-center gap-x-3 gap-y-1 pr-1 pb-1 pl-1 text-xs text-dim sm:pl-13'
/** The foot's buttons and counts: a line of their own on a phone; trailing the foot beyond. */
export const ROSTER_ROW_ACTIONS = 'flex w-full flex-wrap items-center justify-end gap-1 sm:ml-auto sm:w-auto'

export const PROBLEM_LABEL: Record<RosterProblem, string> = { 'over-limit': 'Over limit', 'not-legal': 'Not legal' }

/** The units arrive with the totals, so a row still waiting is labelled by its setup alone, through the same fold. */
export function rosterTitle(roster: RosterCardFacts, faction?: RosterSummaryFaction, label?: string) {
  if (roster.name) return roster.name
  if (label) return label
  return rosterLabel({
    factionName: faction?.displayName,
    detachmentNames: detachmentNames(roster, faction),
    limit: roster.limit,
  })
}

const detachmentNames = (roster: RosterCardFacts, faction?: RosterSummaryFaction) =>
  roster.detachmentIds
    .map((id) => [...(faction?.detachments ?? []), ...(faction?.patrols ?? [])].find((entry) => entry.id === id)?.name)
    .filter((name): name is string => Boolean(name))

/** A Combat Patrol saves no units of its own, so its faction says how many it fields. */
const patrolUnitCount = (roster: RosterCardFacts, faction?: RosterSummaryFaction) =>
  isPatrolList(roster) ? faction?.patrols?.find((patrol) => patrol.id === roster.detachmentIds[0])?.units : undefined

const variantSetup = (roster: RosterCardFacts, faction?: RosterSummaryFaction, dispositionName?: string): VariantSetup => ({
  factionName: faction?.displayName,
  detachmentName: (id) => faction?.detachments.find((entry) => entry.id === id)?.name,
  disposition: roster.disposition && dispositionName ? { id: roster.disposition, name: dispositionName } : null,
})

export function RosterSummary({
  roster,
  faction,
  points,
  label,
  dispositionName,
  factionLoading = false,
  pointsLoading = false,
  problem = null,
  differences = null,
  showLock = true,
  showLegality = false,
  updates,
  dateLabel = 'updated',
  exactDate = false,
  tags,
}: {
  roster: RosterCardFacts
  faction?: RosterSummaryFaction
  points?: number | null
  /** The lock is the owner's; a reader of their profile is not told about it. */
  showLock?: boolean
  /** Somebody deciding whether to copy a list is told whether it can be fielded, not who can read it. */
  showLegality?: boolean
  label?: string
  /** A variant drawn without its base above it, such as when a filter leaves the base out, says what it varies. */
  differences?: NamedRosterDifferences | null
  dispositionName?: string
  factionLoading?: boolean
  pointsLoading?: boolean
  problem?: RosterProblem | null
  updates?: RosterUpdates
  /** What the moment in the details line marks. */
  dateLabel?: string
  /** Says the day itself, as for a tournament, rather than how long ago it was. */
  exactDate?: boolean
  tags?: readonly string[]
}) {
  const { date } = useDateFormatting()
  const detachments = detachmentNames(roster, faction)
  const waivers = rosterWaivers(roster, useBattleSizes(null, faction?.edition?.id))

  return (
    // A phone moves legality and visibility to the details line so the lines below use the card's whole width; a wider
    // screen keeps the mark and the total in columns.
    <span className={SUMMARY_GRID}>
      {/* The faction's emblem, faint behind the total; the card it sits on is positioned and clips it. */}
      {faction ? (
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-24 -translate-y-1/2 opacity-[0.05]">
          <FactionMark faction={faction} edition={null} className="size-24" />
        </span>
      ) : null}
      <span className={cn(SUMMARY_MARK, 'hidden sm:flex', differences ? 'sm:row-span-4' : 'sm:row-span-3')}>
        {faction ? <FactionMark faction={faction} className="size-9" /> : factionLoading ? <Skeleton className="size-8" /> : null}
      </span>
      {/*
       * On a phone the name flows around the total and the mark, while a wider screen dissolves this box so each takes
       * its grid column.
       */}
      <span className={SUMMARY_HEAD}>
        {/*
         * The name comes first, as a reader of the row hears it, so it wraps around an empty float as wide as a phone's
         * total, which the total then covers.
         */}
        <span aria-hidden className="float-right ml-2 h-6 w-24 sm:hidden" />
        {faction ? (
          <FactionMark faction={faction} className="mr-2 inline-block size-6 align-[-0.3rem] sm:hidden" />
        ) : factionLoading ? (
          <Skeleton className="mr-2 inline-block size-6 align-middle sm:hidden" />
        ) : null}
        <span className={SUMMARY_TITLE}>{rosterTitle(roster, faction, label)}</span>
        <RosterStanding
          roster={roster}
          points={points}
          pointsLoading={pointsLoading}
          problem={problem}
          visibilityInDetails
          showVisibility={!showLegality}
          legal={showLegality && points != null && !problem}
          className={`absolute top-0 right-0 font-normal sm:static sm:col-start-3 sm:row-start-1 sm:self-center ${differences ? 'sm:row-span-4' : 'sm:row-span-3'}`}
        />
      </span>
      <span data-slot="roster-chips" className={SUMMARY_CHIPS}>
        {faction || detachments.length ? (
          <span className="min-w-0">{[faction?.displayName, ...detachments].filter(Boolean).join(' · ')}</span>
        ) : null}
        {roster.disposition ? (
          // Its name can arrive after the row, so the tag holds its place until then.
          <span className={cn(dispositionTag(roster.disposition), !dispositionName && 'invisible')}>
            {dispositionName ?? roster.disposition.replaceAll('-', ' ')}
          </span>
        ) : null}
        <WaiverChip rules={waivers} />
        {showLock && roster.locked ? <LockedChip /> : null}
        <RosterUpdateChips updates={updates} />
      </span>
      <span data-slot="roster-details" className={SUMMARY_DETAILS}>
        {listSizeLabel(roster)} · {countLabel(patrolUnitCount(roster, faction) ?? roster.unitCount, 'unit')} ·{' '}
        {problem ? (
          <span className="font-semibold text-destructive sm:hidden">{PROBLEM_LABEL[problem]} · </span>
        ) : showLegality && points != null ? (
          <span className="sm:hidden">Legal · </span>
        ) : null}
        {showLegality || !roster.visibility ? null : <span className="sm:hidden">{VISIBILITY_NAME[roster.visibility]} · </span>}
        {dateLabel} {exactDate ? date(roster.updatedAt) : <TimeAgo at={roster.updatedAt} />}
        <TagNames names={tags ?? []} />
      </span>
      {differences ? (
        <span className={SUMMARY_CHIPS}>
          <span className="flex min-w-0 items-center gap-1">
            <CornerDownRight className="size-3.5 shrink-0 text-faint" aria-hidden />
            <span className="truncate">Variant of {differences.baseName}</span>
          </span>
          <RosterDifferenceChips differences={differences} setup={variantSetup(roster, faction, dispositionName)} />
        </span>
      ) : null}
    </span>
  )
}

const SUMMARY_GRID = 'grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-left'
const SUMMARY_MARK = 'flex size-7 items-center justify-center sm:size-9 sm:self-center'
const SUMMARY_HEAD =
  'relative col-span-3 col-start-1 row-start-1 block min-w-0 text-base leading-tight font-bold break-words text-bone sm:contents'
const SUMMARY_TITLE = 'sm:col-start-2 sm:row-start-1 sm:min-w-0 sm:self-center sm:truncate'
const SUMMARY_CHIPS =
  'col-span-3 col-start-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dim sm:col-span-1 sm:col-start-2'
const SUMMARY_DETAILS = 'col-span-3 col-start-1 block text-2xs text-faint sm:col-span-1 sm:col-start-2'

export function SkeletonText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('relative inline-flex max-w-full', className)}>
      <span className="invisible">{children}</span>
      <Skeleton className="absolute inset-0" />
    </span>
  )
}

/** Uses the same grid and type as `RosterSummary`, with sample text as long as a typical list's, so the real one lands in place. */
export function RosterSummarySkeleton() {
  return (
    <span className={SUMMARY_GRID} aria-hidden>
      <span className={`${SUMMARY_MARK} sm:row-span-3`}>
        <Skeleton className="size-7 sm:size-9" />
      </span>
      <span className="min-w-0 self-center text-base leading-tight font-bold">
        <SkeletonText>A list name</SkeletonText>
      </span>
      <span className="col-start-3 row-start-1 ml-auto shrink-0 text-right sm:row-span-3 sm:min-w-28 sm:self-center">
        <SkeletonText className="figure ml-auto flex w-fit text-xl leading-none sm:text-2xl">
          2000<span className="text-base">/2000</span>
        </SkeletonText>
        <SkeletonText className="mt-1 ml-auto flex w-fit text-2xs max-sm:hidden">Legal</SkeletonText>
      </span>
      <span className={SUMMARY_CHIPS}>
        <SkeletonText>Faction · Detachment</SkeletonText>
        <SkeletonText className={cn(OUTLINE_TAG, 'max-sm:hidden')}>Take and Hold</SkeletonText>
      </span>
      <span className={SUMMARY_DETAILS}>
        <SkeletonText>Strike Force · 12 units · updated 3 weeks ago</SkeletonText>
      </span>
    </span>
  )
}

/** A data update's changes are said once for every list, at the top of the library and Home, not on each list. */
export type RosterUpdates = { olderRules: boolean }

function RosterUpdateChips({ updates }: { updates?: RosterUpdates }) {
  return <>{updates?.olderRules ? <span className={`${OUTLINE_TAG} border-discarded/70 text-discarded`}>Older rules</span> : null}</>
}

// A long name wraps within its row rather than pushing past a phone's edge.
export const TAG_CHIP = cn(
  OUTLINE_TAG,
  'inline-flex max-w-full items-center gap-1 border-runner-hi text-bone whitespace-normal [overflow-wrap:anywhere]',
)

/** How many of a list's tags its row names before the rest wait behind a count. */
const TAGS_SHOWN = 2

function TagNames({ names }: { names: readonly string[] }) {
  if (!names.length) return null
  const rest = names.slice(TAGS_SHOWN)
  return (
    <span data-slot="roster-tags" className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
      <span className="sr-only">Tags: </span>
      {names.slice(0, TAGS_SHOWN).map((name) => (
        <span key={name} className={TAG_CHIP}>
          {name}
        </span>
      ))}
      {rest.length ? (
        <Tooltip>
          <TooltipTrigger render={<span className={TAG_CHIP} />}>
            +{rest.length}
            {/* The tooltip is not read aloud, so the names travel with the count. */}
            <span className="sr-only">: {rest.join(', ')}</span>
          </TooltipTrigger>
          <TooltipContent className="max-w-72">{rest.join(', ')}</TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  )
}

function LockedChip() {
  return (
    <span className={`${OUTLINE_TAG} inline-flex items-center gap-1 border-runner-hi text-dim`}>
      <Lock className="size-3" aria-hidden />
      Locked
    </span>
  )
}

function RosterStanding({
  roster,
  points,
  pointsLoading,
  problem,
  compact = false,
  showVisibility = true,
  visibilityInDetails = false,
  legal = false,
  detail = true,
  className = '',
}: {
  roster: RosterCardFacts
  points?: number | null
  pointsLoading: boolean
  problem: RosterProblem | null
  compact?: boolean
  showVisibility?: boolean
  legal?: boolean
  /** A phone reads the legality and visibility in the details line instead, so the points take one line. */
  visibilityInDetails?: boolean
  /** Whether the line under the points says why the list can't be fielded and who can read it; without it the points alone go red. */
  detail?: boolean
  className?: string
}) {
  const wideOnly = visibilityInDetails ? 'hidden sm:inline' : ''
  const visibility = showVisibility && detail ? roster.visibility : undefined
  return (
    // Wide enough for a warning beside the visibility, so one arriving late moves nothing; a phone's row cannot spare it.
    <span className={cn('ml-auto shrink-0 text-right sm:min-w-28', className)}>
      {pointsLoading ? (
        <Skeleton className={`ml-auto w-20 ${compact ? 'h-4' : 'h-6'}`} />
      ) : isPatrolList(roster) ? null : (
        <span
          className={`figure block leading-none ${compact ? 'text-lg' : 'text-xl sm:text-2xl'} ${problem === 'over-limit' ? 'text-destructive' : 'text-bone'}`}
        >
          {points ?? '—'}
          <span className={`font-bold text-faint ${compact ? 'text-xs' : 'text-base'}`}>/{pointsBudgetOf(roster)}</span>
          {/* Without its line, the problem is still read out, beside the points rather than in a line cut short. */}
          {problem && !detail ? <span className="sr-only">, {PROBLEM_LABEL[problem]}</span> : null}
        </span>
      )}
      {legal ? (
        <span className={`mt-1 text-2xs whitespace-nowrap text-faint ${visibilityInDetails ? 'hidden sm:block' : 'block'}`}>Legal</span>
      ) : null}
      {(problem && detail) || visibility ? (
        <span className={`mt-1 text-2xs whitespace-nowrap text-faint ${visibilityInDetails ? 'hidden sm:block' : 'block'}`}>
          {problem ? <span className="font-semibold text-destructive">{PROBLEM_LABEL[problem]}</span> : null}
          {problem && visibility ? <span className={wideOnly}> · </span> : null}
          {visibility ? <span className={wideOnly}>{VISIBILITY_NAME[visibility]}</span> : null}
        </span>
      ) : null}
    </span>
  )
}

/** The faction, detachments and size are left out, since the base above already prints them. */
export function RosterVariantSummary({
  roster,
  faction,
  points,
  label,
  dispositionName,
  pointsLoading = false,
  problem = null,
  differences,
  showVisibility,
  updates,
  heading,
}: {
  roster: RosterCardFacts
  faction?: RosterSummaryFaction
  points?: number | null
  label?: string
  dispositionName?: string
  pointsLoading?: boolean
  problem?: RosterProblem | null
  differences?: NamedRosterDifferences | null
  /** Only when it differs from the base's, which the card already shows. */
  showVisibility: boolean
  updates?: RosterUpdates
  /**
   * In the library, the variant's place in its group as the Variants panel names it, or its own name; its changes then
   * read as one line rather than chips.
   */
  heading?: string
}) {
  const title = rosterTitle(roster, faction, label)
  return (
    // A phone gives the chips their own line, while in the library the base's line leads to the variant, its tick level
    // with the name as a nested unit's is in the editor.
    <span
      className={cn(
        'grid min-w-0 flex-1 gap-x-2 gap-y-1.5 text-left',
        heading
          ? 'grid-cols-[minmax(0,1fr)_auto] items-start sm:grid-cols-[auto_minmax(0,1fr)_auto]'
          : 'grid-cols-[auto_minmax(0,1fr)_auto] items-center sm:grid-cols-[auto_auto_minmax(0,1fr)_auto]',
      )}
    >
      {heading ? null : <CornerDownRight className="size-4 text-faint" aria-hidden />}
      <span
        className={cn(
          'min-w-0 text-[0.9375rem] font-bold text-bone',
          heading ? 'mt-0.75 wrap-anywhere sm:max-w-64 lg:max-w-96' : 'truncate sm:max-w-64',
        )}
      >
        <span data-slot="variant-heading">{heading ?? title}</span>
        {heading && heading !== title ? <span className="sr-only">, {title}</span> : null}
      </span>
      <span
        className={cn(
          'flex min-h-[1.125rem] min-w-0 items-center gap-1.5 sm:col-span-1 sm:row-start-1',
          heading ? 'col-span-2 col-start-1 row-start-2 sm:col-start-2 sm:mt-1.25' : 'col-span-2 col-start-2 row-start-2 sm:col-start-3',
        )}
      >
        {roster.locked ? <LockedChip /> : null}
        <RosterUpdateChips updates={updates} />
        {differences ? (
          heading ? (
            <RosterDifferenceLine differences={differences} setup={variantSetup(roster, faction, dispositionName)} />
          ) : (
            <RosterDifferenceChips differences={differences} setup={variantSetup(roster, faction, dispositionName)} />
          )
        ) : pointsLoading ? (
          <Skeleton className="h-4 w-40" aria-label="Loading changes from base" />
        ) : null}
      </span>
      <RosterStanding
        roster={roster}
        points={points}
        pointsLoading={pointsLoading}
        problem={problem}
        compact
        showVisibility={showVisibility}
        // A library variant row keeps to one line, so only its points' colour says it is over the limit.
        detail={!heading}
        className={heading ? 'col-start-2 row-start-1 sm:col-start-3' : 'col-start-3 row-start-1 sm:col-start-4'}
      />
    </span>
  )
}
