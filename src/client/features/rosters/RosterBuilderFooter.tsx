import { DisclosureChevron } from '../../components/DisclosureChevron'
import { WaiverChip } from '../../components/FormatWaivers'
import { countLabel, formatList } from '../../text'
import { groupBy } from '../../../core/collections'
import type { FormatRule } from '../../../core/battle'
import { blockingErrors } from '../../../core/rosterLegality'
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { UnavailableSelection } from '../../../core/rosterSelections'
import { requestNativeHaptic } from '../../nativeBridge'
import { advanceOnboarding } from '../onboarding/onboarding'

type RosterError = {
  entryId: string
  entryName: string
  message: string
  waivable?: true
  unavailable?: readonly UnavailableSelection[]
}

type Props = {
  loading: boolean
  over: boolean
  illegal: boolean
  points: number
  limit: number
  /** The total is an earlier price's, as the list's own price failed. */
  outOfDate: boolean
  /** The list has units and no price has answered for them. */
  unchecked: boolean
  hasUnits: boolean
  editable: boolean
  onAddUnits: () => void
  saveFailed: boolean
  saving: boolean
  onRetrySave: () => void
  /** A visitor's way to keep the list, which takes them through signing up. */
  onSave?: () => void
  errors: readonly RosterError[]
  waivedRules: readonly string[]
  /** Drops saved selections the editor cannot show, so they cannot be cleared there. */
  onResetOptions?: (unavailable: readonly UnavailableSelection[]) => void
  unhandled: readonly string[]
  frozen: boolean
  sealedEventWarning?: ReactNode
  waivers: readonly FormatRule[]
}

export function RosterBuilderFooter({
  loading,
  over,
  illegal,
  points,
  limit,
  outOfDate,
  unchecked,
  hasUnits,
  editable,
  onAddUnits,
  saveFailed,
  saving,
  onRetrySave,
  onSave,
  errors,
  waivedRules,
  onResetOptions,
  unhandled,
  frozen,
  sealedEventWarning,
  waivers,
}: Props) {
  // Felt as the roster crosses the limit, not on opening one already over it.
  const wasOver = useRef<boolean | null>(null)
  useEffect(() => {
    if (loading) return
    if (over && wasOver.current === false) requestNativeHaptic('warning')
    wasOver.current = over
  }, [loading, over])
  const footer = useRef<HTMLElement>(null)
  // Its height changes with its messages and the text size, and phone toasts stand on top of it.
  useLayoutEffect(() => {
    const element = footer.current
    if (!element) return
    const root = document.documentElement.style
    const observer = new ResizeObserver(() => root.setProperty('--roster-footer-height', `${element.offsetHeight}px`))
    observer.observe(element)
    return () => {
      observer.disconnect()
      root.removeProperty('--roster-footer-height')
    }
  }, [])
  const blocking = blockingErrors(errors, waivedRules)
  const waived = groupBy(
    errors.filter((error) => !blocking.includes(error)),
    (error) => error.message,
  )
  const [showWaived, setShowWaived] = useState(false)
  const waivedId = useId()
  const waivedShown = !frozen && showWaived && waived.size > 0
  // Whether the list is legal is only known from its own price, so a total from an earlier one says only that.
  const status = unchecked
    ? { label: 'Could not check', tone: 'text-discarded' }
    : outOfDate
      ? { label: 'Out of date', tone: 'text-discarded' }
      : over
        ? { label: 'Over the limit', tone: 'text-destructive' }
        : illegal
          ? { label: 'Not legal', tone: 'text-destructive' }
          : !hasUnits
            ? { label: '', tone: 'text-dim' }
            : waived.size
              ? { label: 'Rules off', tone: 'text-dim' }
              : points > limit
                ? { label: 'Limit off', tone: 'text-dim' }
                : { label: 'Legal', tone: 'text-achieved' }
  return (
    <footer ref={footer} data-roster-footer className="@container sticky bottom-0 z-20 border-t border-edge bg-void px-4 pt-3.5 pb-2.5">
      {/* Along the top edge, over the border, so it takes no line of its own. */}
      <span className="absolute inset-x-0 -top-px block h-1.5 bg-edge" aria-hidden>
        <span
          className={`block h-full transition-[width] ${over ? 'bg-destructive' : 'bg-parchment'}`}
          style={{ width: `${limit > 0 ? Math.min(points / limit, 1) * 100 : 0}%` }}
        />
      </span>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span data-onboarding="roster-points" className="block min-w-min @max-2xl:flex-1">
          {loading ? null : (
            <span className="sr-only">
              {unchecked
                ? 'Points could not be checked'
                : outOfDate
                  ? 'Points total is out of date'
                  : over
                    ? 'Over the points limit'
                    : illegal
                      ? 'Roster is not legal'
                      : waived.size
                        ? 'Roster breaks list rules it has switched off'
                        : points > limit
                          ? 'Points limit switched off'
                          : 'Within the points limit'}
            </span>
          )}
          <span className="flex flex-wrap items-baseline gap-x-3">
            <span
              data-stat="points"
              className={`figure text-[2.125rem] leading-none whitespace-nowrap ${over ? 'text-destructive' : 'text-bone'}`}
            >
              {loading ? (
                <span aria-label="Loading roster points">…</span>
              ) : unchecked ? (
                <span aria-hidden>–</span>
              ) : (
                // Keyed on the value, so each unit added or removed answers with the total rising into place.
                <span key={points} className="inline-block animate-figure">
                  {points}
                </span>
              )}
              <span className="text-xl text-faint">/{limit}</span>
            </span>
            {/* Beside the total rather than under it, so the bar is one line shorter wherever both fit. */}
            {loading ? (
              <Skeleton className="h-4 w-32 self-center" aria-hidden />
            ) : (
              <span className={`flex items-center gap-1 text-2xs whitespace-nowrap ${status.tone}`}>
                {over || illegal || outOfDate || unchecked ? <TriangleAlert className="size-3.5" aria-hidden /> : null}
                {status.label ? (
                  <span aria-hidden>
                    {status.label}
                    {unchecked ? '' : ' · '}
                  </span>
                ) : null}
                {unchecked ? null : (
                  <span data-stat="points-left">{points > limit ? `${points - limit} over` : `${limit - points} left`}</span>
                )}
              </span>
            )}
            <WaiverChip rules={waivers} />
            {!frozen && waived.size ? (
              // The player chose to play past these, so they take no room until asked for.
              <button
                type="button"
                className="flex items-center gap-0.5 text-2xs whitespace-nowrap text-dim hover:text-bone"
                aria-expanded={showWaived}
                aria-controls={waivedShown ? waivedId : undefined}
                onClick={() => setShowWaived((shown) => !shown)}
              >
                <DisclosureChevron open={showWaived} className="size-3.5" />
                {countLabel(waived.size, 'broken rule')}
              </button>
            ) : null}
            {sealedEventWarning}
          </span>
        </span>

        {onSave && hasUnits ? (
          // Between the total and the buttons where the footer is wide enough for all three, so it stays one row; else below.
          <p className="order-last min-w-0 basis-full text-right text-2xs text-dim @2xl:order-none @2xl:flex-1 @2xl:basis-0">
            Kept on this device until you save it to an account.
          </p>
        ) : null}
        <span className="ml-auto flex items-center gap-2">
          {editable ? (
            <Button
              data-onboarding="roster-picker"
              variant={onSave ? 'outline' : 'default'}
              className="h-9 px-4.5 text-base roster-wide:hidden"
              onClick={() => {
                advanceOnboarding('roster', 'roster-picker', 'roster-search')
                onAddUnits()
              }}
            >
              Add units
            </Button>
          ) : null}
          {onSave ? (
            <Button className="h-9 px-4.5 text-base" onClick={onSave} disabled={!hasUnits} aria-label="Save roster">
              Save<span className="max-sm:hidden"> roster</span>
            </Button>
          ) : null}
        </span>
      </div>
      {editable && saveFailed ? (
        <div
          role="alert"
          className="mt-2 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive"
        >
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">Your latest changes have not been saved.</span>
          <Button variant="outline" size="xs" onClick={onRetrySave} disabled={saving}>
            Try again
          </Button>
        </div>
      ) : null}
      {!frozen && blocking.length ? (
        <ul className="mt-2 space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-xs text-destructive">
          {blocking.slice(0, 8).map((error) => (
            // Copies of one datasheet can be named apart, each a line of its own.
            <li key={`${error.entryId}-${error.entryName}-${error.message}`} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">
                {error.entryName}: {error.message}
              </span>
              {editable && onResetOptions && error.unavailable?.length ? (
                <Button variant="outline" size="xs" onClick={() => onResetOptions(error.unavailable ?? [])}>
                  Reset options
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {waivedShown ? (
        <ul id={waivedId} className="mt-2 space-y-0.5 text-xs text-dim">
          {[...waived].map(([message, broken]) => (
            <li key={message}>
              {formatList(broken.map((error) => error.entryName))}: {message}
            </li>
          ))}
        </ul>
      ) : null}
      {!frozen && unhandled.length ? (
        <div className="mt-2 rounded-lg border border-discarded/40 bg-discarded/5 p-2.5 text-xs text-discarded">
          <p className="font-semibold">Could not check every rule</p>
          <p className="mt-1">
            Check these restrictions in the source rules before playing. A points total does not confirm every choice is legal.
          </p>
          <ul className="mt-1 list-inside list-disc">
            {unhandled.slice(0, 8).map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </footer>
  )
}

/** The footer's total beside the title of the Add units pane, which covers the footer on smaller screens. */
export function PickerPoints({
  loading,
  points,
  limit,
  over,
  outOfDate,
  unchecked,
}: Pick<Props, 'loading' | 'points' | 'limit' | 'over' | 'outOfDate' | 'unchecked'>) {
  return (
    // Wraps under itself at large text rather than pushing the title out.
    <span data-picker-points className="readout flex flex-wrap items-baseline justify-end gap-x-2 whitespace-nowrap">
      <span className={`text-base font-semibold ${over ? 'text-destructive' : 'text-bone'}`}>
        {loading ? (
          <span aria-label="Loading roster points">…</span>
        ) : unchecked ? (
          '–'
        ) : (
          <span key={points} className="inline-block animate-figure">
            {points}
          </span>
        )}
        <span className="text-xs font-normal text-faint">/{limit}</span>
      </span>
      {loading ? null : (
        <span className={`text-2xs ${unchecked || outOfDate ? 'text-discarded' : over ? 'text-destructive' : 'text-dim'}`}>
          {/* A total past a limit the player switched off is no problem to fix, so it says so as the footer does. */}
          {unchecked
            ? 'Could not check'
            : outOfDate
              ? 'Out of date'
              : over
                ? `${points - limit} over`
                : points > limit
                  ? 'Limit off'
                  : `${limit - points} left`}
        </span>
      )}
    </span>
  )
}
