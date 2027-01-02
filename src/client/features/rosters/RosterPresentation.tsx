import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { LoaderCircle, ScrollText } from 'lucide-react'
import { type ChangeEventHandler, type ReactNode, useId } from 'react'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { fadeBottom, scrollFade } from '../../scrollEdges'
import { touchGuardCommitted } from '../../hydrationTouchGuard'
import { listSizeLabel, type FormatRule } from '../../../core/battleFormat'
import type { OnboardingTarget } from '../../onboardingTargets'
import { FactionLabel, type FactionPresentation } from '../../components/FactionMark'
import { HeaderArt } from '../../components/HeaderArt'
import { WaiverChip } from '../../components/FormatWaivers'
import { dispositionTag, factionDisposition } from '../../components/rosterSetup'
import type { CatalogueEdition } from '../../../core/catalogueEdition'
import { gameReferencesQuery } from '../../queries'
import { countLabel } from '../../text'
import { dispositionIn } from '../battle/setup/chrome'
import type { RosterLayout } from './rosterArrangement'

export type PresentedFaction = FactionPresentation & {
  edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'> | null
  detachments: readonly {
    id: string
    slug: string
    referenceRoute?: { catalogueId: string; slug: string } | null
    dispositions: readonly { id: string; name: string }[]
  }[]
}

type PresentedDetachment = {
  id?: string
  name: string
  points?: number | null
}

const NO_DETACHMENTS: readonly PresentedDetachment[] = []
const NO_WAIVERS: readonly FormatRule[] = []
const NO_DISPOSITIONS: readonly string[] = []

type RosterHeaderProps = {
  name: string
  nameId?: string
  onNameChange?: ChangeEventHandler<HTMLInputElement>
  maxLength?: number
  placeholder?: string
  faction?: PresentedFaction | null
  /** Whether the faction names its reference page, which a frozen army's rules version took with it when it retired. */
  factionLinked?: boolean
  edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'> | null
  factionLoading?: boolean
  points?: number | null
  limit?: number
  pointsBudget?: number | null
  unitCount?: number
  modelCount?: number
  detachments?: readonly PresentedDetachment[]
  disposition?: string | null
  dispositions?: readonly string[]
  waivers?: readonly FormatRule[]
  /** The controls that change the faction, detachments, disposition and size, in place of the facts and their links. */
  setupBar?: ReactNode
  /** Whether a phone keeps the setup bar on one line that swipes, rather than wrapping it. */
  setupSwipes?: boolean
  actions?: ReactNode
  children?: ReactNode
}

const ROSTER_MASTHEAD = 'masthead-bleed relative isolate border-b border-edge bg-masthead px-4 pt-3 pb-2.5'
const ROSTER_NAME_FACE = 'h-9 font-display font-bold tracking-heading'
const ROSTER_NAME = `${ROSTER_NAME_FACE} text-[1.4375rem] md:text-2xl`

/** A phone won't drag text inside a field until it is being edited, so there a label shows the name and swipes until it is tapped. */
function RosterName({
  id,
  value,
  onChange,
  maxLength,
  placeholder,
  unprinted,
}: {
  id?: string
  value: string
  onChange?: ChangeEventHandler<HTMLInputElement>
  maxLength?: number
  placeholder?: string
  unprinted: boolean
}) {
  const ownId = useId()
  return (
    <span className="relative flex min-w-0 flex-1 basis-0">
      <Input
        id={id ?? ownId}
        value={value}
        onChange={onChange}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label="List name"
        readOnly={!onChange}
        data-print-hide={unprinted ? '' : undefined}
        className={`${ROSTER_NAME} peer rounded-none border-0 bg-[transparent] px-0 focus-visible:border-b focus-visible:border-parchment focus-visible:ring-0 not-print:pointer-coarse:not-focus:text-transparent`}
      />
      <label
        ref={fadeLine}
        htmlFor={id ?? ownId}
        aria-hidden
        data-slot="roster-name-swipe"
        // The size `styles.css` holds every touch field at, so the name doesn't change size as it is tapped.
        className={`${ROSTER_NAME_FACE} text-[max(1rem,16px)] absolute inset-0 hidden items-center overflow-x-auto overflow-y-hidden whitespace-pre [scrollbar-width:none] not-print:pointer-coarse:not-peer-focus:flex [&::-webkit-scrollbar]:hidden`}
      >
        <span className="shrink-0">{value}</span>
      </label>
    </span>
  )
}

/** The facts under the name, and the name itself, which a phone swipes sideways. */
const fadeLine = scrollFade('x', { fade: '1.25rem' })

export function RosterHeader({
  name,
  nameId,
  onNameChange,
  maxLength,
  placeholder,
  faction,
  factionLinked = true,
  edition = faction?.edition,
  factionLoading = false,
  points,
  limit,
  pointsBudget,
  unitCount,
  modelCount,
  detachments = NO_DETACHMENTS,
  disposition,
  dispositions = NO_DISPOSITIONS,
  waivers = NO_WAIVERS,
  setupBar,
  setupSwipes = false,
  actions,
  children,
}: RosterHeaderProps) {
  const hasPoints = points !== null && points !== undefined
  const cards = (disposition ? [disposition] : dispositions).map((id) => ({ id, offered: factionDisposition(faction, id) }))
  // A played list can hold a disposition its faction no longer offers: the pack names it, and one the pack doesn't name either is left out.
  const unoffered = Boolean(faction || !factionLoading) && cards.some(({ offered }) => !offered)
  const { data: references } = useQuery({ ...gameReferencesQuery(), enabled: unoffered })
  const shownDispositions = cards.flatMap(({ id, offered }) => {
    const named = offered ?? (unoffered ? dispositionIn(references, id) : null)
    return named ? [{ id, title: named.name, linked: Boolean(offered) }] : []
  })

  return (
    // The swiped line keeps a full tap's height, which already leaves room above and below it on a phone.
    <header className={cn(ROSTER_MASTHEAD, setupBar && setupSwipes && 'max-sm:pb-1')}>
      <HeaderArt icon={ScrollText} factions={faction ? [faction] : undefined} faint />
      {/* The actions sit beside the name at every width, and the facts take the next line. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-2">
        {/* A placeholder neither prints nor reads as a title, so only a field somebody can fill holds one. */}
        <RosterName
          id={nameId}
          value={onNameChange ? name : name || placeholder || ''}
          onChange={onNameChange}
          maxLength={maxLength}
          placeholder={placeholder}
          unprinted={Boolean(onNameChange && !name)}
        />
        {actions ? (
          <span className="flex shrink-0 items-center gap-1" data-print-hide>
            {actions}
          </span>
        ) : null}
        {onNameChange && !name && placeholder ? (
          <p className="hidden h-9 basis-full items-center font-display text-xl font-bold tracking-heading print:flex">{placeholder}</p>
        ) : null}

        {faction || factionLoading || limit !== undefined ? (
          <div className={cn('mt-1 flex min-w-0 basis-full items-center gap-2 text-xs text-dim', setupBar && setupSwipes && 'max-sm:mt-0')}>
            <span
              ref={fadeLine}
              data-slot="roster-meta"
              className={cn(
                'flex min-w-0 flex-1 items-center gap-2',
                !setupBar
                  ? 'overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                  : setupSwipes
                    ? 'max-sm:-ml-1.5 max-sm:overflow-x-auto max-sm:whitespace-nowrap max-sm:[scrollbar-width:none] sm:flex-wrap sm:gap-y-0.5 max-sm:[&::-webkit-scrollbar]:hidden'
                    : 'flex-wrap gap-y-0.5',
              )}
            >
              {setupBar}
              {/* Links first, then plain facts, so the line reads as where to look and then what it holds. */}
              {[
                setupBar ? null : faction && !factionLinked ? (
                  <span key="faction" className="flex shrink-0 items-center self-stretch">
                    <FactionLabel faction={faction} edition={edition} />
                  </span>
                ) : faction ? (
                  <FactionReferenceLink
                    key="faction"
                    to="/factions/$catalogueId"
                    params={{ catalogueId: faction.slug }}
                    className="flex shrink-0 items-center self-stretch text-info underline-offset-2 hover:underline"
                  >
                    <FactionLabel faction={faction} edition={edition} />
                  </FactionReferenceLink>
                ) : factionLoading ? (
                  <Skeleton key="faction" className="h-5 w-28 shrink-0" aria-label="Loading faction" />
                ) : null,
                ...(setupBar ? NO_DETACHMENTS : detachments).map((detachment) => {
                  const reference = faction?.detachments.find((candidate) => candidate.id === detachment.id)
                  const label = `${detachment.name}${detachment.points === null || detachment.points === undefined ? '' : ` · ${detachment.points} DP`}`
                  const key = `detachment-${detachment.id ?? detachment.name}`
                  return faction && reference && reference.referenceRoute !== null ? (
                    <FactionReferenceLink
                      key={key}
                      to="/factions/$catalogueId/detachments/$detachmentId"
                      params={{
                        catalogueId: reference.referenceRoute?.catalogueId ?? faction.slug,
                        detachmentId: reference.referenceRoute?.slug ?? reference.slug,
                      }}
                      className="shrink-0 text-info underline-offset-2 hover:underline"
                    >
                      {label}
                    </FactionReferenceLink>
                  ) : (
                    <span key={key} className="shrink-0">
                      {label}
                    </span>
                  )
                }),
                shownDispositions.length && !setupBar ? (
                  <span key="dispositions" className="contents">
                    {shownDispositions.map(({ id, title, linked }) =>
                      linked ? (
                        <Link
                          key={id}
                          to="/force-dispositions/$dispositionId"
                          params={{ dispositionId: id }}
                          className={`${dispositionTag(id)} hover:text-bone`}
                        >
                          {title}
                        </Link>
                      ) : (
                        <span key={id} className={dispositionTag(id)}>
                          {title}
                        </span>
                      ),
                    )}
                  </span>
                ) : null,
                hasPoints ? (
                  <span key="points" className="shrink-0">
                    {points} pts
                  </span>
                ) : null,
                limit === undefined || setupBar ? null : (
                  <span key="size" className="shrink-0">
                    {listSizeLabel({ limit, pointsBudget, detachmentIds: detachments.flatMap(({ id }) => id ?? []) })}
                  </span>
                ),
                unitCount === undefined ? null : (
                  <span key="units" className="shrink-0">
                    {countLabel(unitCount, 'unit')}
                  </span>
                ),
                modelCount === undefined ? null : (
                  <span key="models" className="shrink-0">
                    {countLabel(modelCount, 'model')}
                  </span>
                ),
              ]
                .filter((part) => part !== null)
                .map((part, index) => (
                  <span key={part.key} className="contents">
                    {index ? <span aria-hidden>·</span> : null}
                    {part}
                  </span>
                ))}
              <WaiverChip rules={waivers} />
            </span>
          </div>
        ) : null}
      </div>

      {children}
    </header>
  )
}

type RosterShellProps = {
  children: ReactNode
  saving?: boolean
  saveError?: boolean
  busy?: boolean
}

export function RosterShell({ children, saving, saveError, busy }: RosterShellProps) {
  return (
    <div
      aria-busy={busy}
      data-roster-builder
      data-saving={saving}
      data-save-error={saveError}
      className="flex w-full min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-y-clip bg-void"
    >
      {children}
    </div>
  )
}

function TextPlaceholder({ className }: { className: string }) {
  return (
    <div className={`grid h-[1lh] items-center ${className}`}>
      <Skeleton className="h-[0.7em] w-full rounded-sm" />
    </div>
  )
}

function ShelfPlaceholder({ roster = false }: { roster?: boolean }) {
  return (
    <div className="flex items-center gap-2 border-b border-parchment/30 pt-3 pb-1.5">
      <Skeleton className="size-2.5 shrink-0" />
      <TextPlaceholder className="ml-1.5 w-24 text-xl leading-tight" />
      <TextPlaceholder className={`self-end text-xs ${roster ? 'w-10' : 'w-2'}`} />
      {roster ? <TextPlaceholder className="ml-auto w-7 text-lg leading-none" /> : null}
    </div>
  )
}

export function PickerSkeleton() {
  return (
    <div aria-hidden>
      <ShelfPlaceholder />
      <div className="pt-2">
        {[52, 66, 57, 43, 62, 54].map((width) => (
          <div key={width} className="phone-bleed flex min-h-[3.1rem] items-center gap-1.5 border-b border-edge bleed-px-2.5 py-1.5">
            <div className="min-w-12 flex-1" style={{ maxWidth: `${width}%` }}>
              <TextPlaceholder className="w-full text-sm leading-tight" />
            </div>
            <TextPlaceholder className="ml-auto w-6 shrink-0 text-xl leading-none" />
            <Skeleton className="size-7 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function RosterUnitSkeleton({ rows, layout }: { rows: readonly number[]; layout: RosterLayout }) {
  if (layout === 'list') {
    return (
      <div aria-hidden>
        <div className="flex items-center gap-2 py-0.5">
          <Skeleton className="size-2.5 shrink-0" />
          <TextPlaceholder className="ml-1.5 w-24 text-xs" />
          <TextPlaceholder className="w-10 text-xs" />
          <TextPlaceholder className="ml-auto w-7 text-lg leading-none" />
        </div>
        <div className="mb-3 divide-y divide-edge border-y border-edge">
          {rows.map((row) => (
            <div key={row} className="flex items-center justify-between gap-3 px-2.5 py-1.5">
              <TextPlaceholder className="w-2/5 text-sm" />
              <TextPlaceholder className="w-6 text-xs" />
            </div>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div aria-hidden>
      <ShelfPlaceholder roster />
      <div className="pt-2">
        {rows.map((row) => (
          <div key={row} className="flex items-start gap-2.5 border-b border-edge px-2 py-2.5">
            <div className="min-w-0 flex-1">
              <TextPlaceholder className="w-2/5 text-[1.0625rem] leading-snug" />
              <TextPlaceholder className="mt-0.5 w-4/5 text-xs" />
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <TextPlaceholder className="w-7 text-xl leading-none" />
              <div className="-my-1 grid size-7 place-items-center">
                <Skeleton className="h-3 w-1 rounded-sm" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function RosterOutline({
  editable = true,
  guest = false,
  layout = 'cards',
}: {
  editable?: boolean
  guest?: boolean
  layout?: RosterLayout
}) {
  return (
    <RosterShell busy>
      <header className={cn(ROSTER_MASTHEAD, editable && 'max-sm:pb-1')}>
        <div className="flex items-center justify-between gap-2">
          <output className={`${ROSTER_NAME} flex min-w-0 items-center gap-2 text-dim max-[360px]:text-lg`}>
            <LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden />
            <span className="truncate">Loading roster…</span>
          </output>
          {editable ? (
            <div aria-hidden className="flex shrink-0 items-center gap-1">
              <Skeleton className="h-7 w-20" />
              <Skeleton className="size-7" />
            </div>
          ) : null}
        </div>
        <div
          aria-hidden
          className={cn('mt-1 flex min-w-0 items-center gap-2 overflow-hidden', editable ? 'min-h-9 max-sm:mt-0 sm:min-h-7' : 'min-h-5')}
        >
          <Skeleton className="size-5 shrink-0" />
          <TextPlaceholder className="w-12 shrink-0 text-xs" />
          <TextPlaceholder className="w-20 shrink-0 text-xs" />
          <TextPlaceholder className="w-24 shrink-0 text-xs" />
          <TextPlaceholder className="w-12 shrink-0 text-xs" />
        </div>
      </header>
      <RosterBody threeColumn={editable}>
        {editable ? (
          <div aria-hidden className="hidden min-w-0 border-r border-edge roster-wide:block">
            <div className="space-y-2 border-b border-edge p-2.5">
              <div className="flex items-center gap-1.5">
                <div className="flex h-9 min-w-0 flex-1 items-center rounded-lg border border-input px-2.5 dark:bg-input/30">
                  <TextPlaceholder className="w-4/5 text-base md:text-sm [&_[data-slot=skeleton]]:bg-edge" />
                </div>
                <div className="grid size-7 shrink-0 place-items-center">
                  <Skeleton className="h-3 w-1" />
                </div>
              </div>
              <div className="flex gap-1 overflow-hidden">
                <Skeleton className="h-6 w-14 shrink-0" />
                <Skeleton className="h-6 w-14 shrink-0" />
                <Skeleton className="size-6 shrink-0" />
                <Skeleton className="h-6 w-13 shrink-0" />
                <Skeleton className="h-6 w-13 shrink-0" />
              </div>
            </div>
            <div className="px-2.5">
              <PickerSkeleton />
            </div>
          </div>
        ) : null}
        <RosterUnits>
          <div aria-hidden className={cn('flex h-9 items-center', layout === 'cards' && '-mb-2')}>
            <TextPlaceholder className="w-28 text-xs" />
          </div>
          <RosterUnitSkeleton rows={[0, 1, 2, 3]} layout={layout} />
        </RosterUnits>
        <div
          aria-hidden
          className={`hidden min-w-0 flex-col border-l border-edge roster-split:flex roster-split:w-1/2 roster-split:shrink-0 ${editable ? 'roster-wide:w-full' : ''}`}
        >
          <div className="border-b border-edge px-3 pt-2 pb-4.5">
            <TextPlaceholder className="w-8 text-base" />
          </div>
          <div className="flex flex-1 items-center justify-center p-6">
            <div className="grid w-full max-w-52 justify-items-center">
              <TextPlaceholder className="w-full text-xs" />
              <TextPlaceholder className="w-11 text-xs" />
            </div>
          </div>
        </div>
      </RosterBody>
      <footer aria-hidden className="border-t border-edge bg-void px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="min-w-0 max-w-sm flex-1">
            <div className="flex flex-wrap items-baseline gap-x-1">
              <TextPlaceholder className="figure w-[4ch] max-w-full text-[2.125rem] leading-none" />
              <div className="flex h-[2.125rem] max-w-full items-end pb-0.5">
                <TextPlaceholder className="figure w-[5ch] text-xl leading-none" />
              </div>
            </div>
            <TextPlaceholder className="mt-0.5 w-20 text-2xs" />
            <div className="mt-1 h-1.5 bg-edge" />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {editable ? <Skeleton className="h-11 w-25 roster-wide:hidden" /> : null}
            {guest ? <Skeleton className="h-11 w-17 sm:w-28" /> : null}
          </div>
        </div>
        {guest ? (
          <div className="mt-1">
            <TextPlaceholder className="ml-auto w-full max-w-lg text-2xs" />
            <TextPlaceholder className="ml-auto w-2/3 text-2xs sm:hidden" />
          </div>
        ) : null}
      </footer>
    </RosterShell>
  )
}

export function RosterBody({ children, threeColumn = false }: { children: ReactNode; threeColumn?: boolean }) {
  return (
    <div
      className={`flex min-h-0 min-w-0 max-w-full flex-1 overflow-hidden ${
        threeColumn ? 'roster-wide:grid roster-wide:grid-cols-[minmax(0,1.1fr)_minmax(0,1.45fr)_minmax(0,1.45fr)]' : ''
      }`}
    >
      {children}
    </div>
  )
}

const fadeGuardedUnits = (element: HTMLElement | null) => {
  touchGuardCommitted(element)
  return fadeBottom(element)
}

export function RosterUnits({
  children,
  onboarding,
  touchGuard = false,
}: {
  children: ReactNode
  onboarding?: OnboardingTarget
  /** Lets the browser scroll a server-rendered list before React has hydrated it (`hydrationTouchGuard`). */
  touchGuard?: boolean
}) {
  return (
    <div
      // The list's bar sticks to the top.
      ref={touchGuard ? fadeGuardedUnits : fadeBottom}
      data-slot="roster-units"
      data-onboarding={onboarding}
      data-touch-guard={touchGuard || undefined}
      // The shelves' rules run out over this gutter to a phone's edges, so it is named for them.
      className="min-h-0 w-full min-w-0 max-w-full flex-1 touch-pan-y touch-pinch-zoom overflow-x-hidden overflow-y-auto overscroll-x-none px-3 [--gutter:--spacing(3)]"
    >
      {children}
    </div>
  )
}
