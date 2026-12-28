import { CopyPlus, EllipsisVertical, History, Pencil, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { ROSTER_REVISION_NAME_MAX_LENGTH } from '../../../core/rosterRevisions'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { HISTORY_NEEDS_CONNECTION } from '../../functions'
import { RosterDifferenceLine, type DifferenceSetup } from './RosterDifferences'
import { MadeFromLine, type MadeFromView } from './MadeFrom'
import type { RosterVersion, VersionCompareStatus, VersionHistory } from './useVersionHistory'

const DAY = 86_400_000
const dayName = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
const timeOf = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0)

/** Today, Yesterday, or the weekday and date: the pane opens only on the reader's device, so its own clock reads it. */
function dayOf(at: number, now = Date.now()) {
  const ago = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  return ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : dayName.format(at)
}

const span = (version: RosterVersion) => {
  const from = timeOf.format(version.startedAt)
  const to = timeOf.format(version.endedAt)
  return from === to ? from : `${from} – ${to}`
}

/** As the restore message reads it: "today at 14:32", "on Tuesday 23 December at 18:47". */
const when = (version: RosterVersion) => {
  const day = dayOf(version.endedAt)
  const at = timeOf.format(version.endedAt)
  return day === 'Today' || day === 'Yesterday' ? `${day.toLowerCase()} at ${at}` : `on ${day} at ${at}`
}

const title = (version: RosterVersion) => version.name ?? (version.current ? 'Current version' : span(version))

/** The version in a line of its own, as the strip names it. */
export const versionLabel = (version: RosterVersion) =>
  version.name ?? (version.current ? 'Current version' : `${dayOf(version.endedAt)}, ${timeOf.format(version.endedAt)}`)

function groupByDay(versions: readonly RosterVersion[]) {
  const days: { day: string; entries: RosterVersion[] }[] = []
  for (const version of versions) {
    const day = dayOf(version.endedAt)
    const last = days.at(-1)
    if (last?.day === day) last.entries.push(version)
    else days.push({ day, entries: [version] })
  }
  return days
}

/**
 * In the editor's header, where the roster's own actions sit; a phone shows only its icon. `onShow` puts away what the pane
 * shows instead, such as a unit's card, so pressing it shows the history; it closes the history only when the pane shows it.
 */
export function HistoryButton({ history, shown, onShow }: { history: VersionHistory; shown: boolean; onShow: () => void }) {
  if (!history.offered) return null
  return (
    <Button
      variant={history.open ? 'secondary' : 'ghost'}
      size="sm"
      aria-pressed={history.open}
      onClick={() => {
        if (history.open && shown) return history.toggle()
        onShow()
        if (!history.open) history.toggle()
      }}
    >
      <History aria-hidden />
      <span className="max-sm:sr-only">History</span>
    </Button>
  )
}

// Only the left bar is coloured, so the dividers stay put under the version shown.
const ENTRY = 'border-l-3 border-l-transparent hover:bg-raised aria-[current=true]:border-l-parchment aria-[current=true]:bg-raised'

export function VersionHistoryPane({
  history,
  setup,
  madeFrom = null,
}: {
  history: VersionHistory
  setup: DifferenceSetup
  /** The list this one was made from, which its first version names. */
  madeFrom?: MadeFromView | null
}) {
  const { versions, viewing } = history
  if (!history.online && !versions.length) return <p className="px-3 py-2 text-sm text-dim">{HISTORY_NEEDS_CONNECTION}</p>
  if (history.history.isError)
    return (
      <p className="flex items-center gap-2 px-3 py-2 text-sm text-dim">
        Couldn't read the list's history.
        <Button variant="link" size="xs" className="h-auto p-0" onClick={() => void history.history.refetch()}>
          Try again
        </Button>
      </p>
    )
  if (!versions.length)
    return (
      <div className="space-y-2 px-3 py-2" aria-busy>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    )
  return (
    <nav aria-label="Version history" className="divide-y divide-edge overflow-y-auto">
      {groupByDay(versions).map(({ day, entries }) => (
        <section key={day}>
          <h3 className="bg-raised/40 px-3 pt-2 pb-1 text-xs font-semibold text-dim">{day}</h3>
          <div className="divide-y divide-edge">
            {entries.map((version) => (
              <PaneEntry
                key={version.id ?? 'current'}
                version={version}
                setup={setup}
                history={history}
                madeFrom={madeFrom}
                shown={version.current ? !viewing : viewing?.id === version.id}
              />
            ))}
          </div>
        </section>
      ))}
      {history.history.hasNextPage ? (
        <div className="px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={history.history.isFetchingNextPage || !history.online}
            onClick={() => void history.history.fetchNextPage()}
          >
            Show older
          </Button>
        </div>
      ) : null}
      {history.online ? null : <p className="px-3 py-2 text-xs text-dim">{HISTORY_NEEDS_CONNECTION}</p>}
      <p className="px-3 py-2 text-xs text-faint">Only you can see this list's history.</p>
    </nav>
  )
}

function PaneEntry({
  version,
  setup,
  history,
  shown,
  madeFrom,
}: {
  version: RosterVersion
  setup: DifferenceSetup
  history: VersionHistory
  shown: boolean
  madeFrom: MadeFromView | null
}) {
  const label = title(version)
  const named = Boolean(version.name)
  const { id } = version
  const over = version.points !== null && version.points > version.budget
  const naming = Boolean(id && history.naming === id)
  const body = (
    <>
      {id && naming ? (
        <InlineName
          value={version.name ?? ''}
          onDone={(name) => {
            history.setNaming(null)
            if (name !== null && name.trim() !== (version.name ?? '')) history.name.mutate({ id, name })
          }}
        />
      ) : (
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-sm text-bone', (named || version.current) && 'font-semibold')}>{label}</span>
          <span className="readout shrink-0 text-xs text-dim">
            {version.points === null ? (
              'points unavailable'
            ) : (
              <>
                <span className={cn('font-semibold', over ? 'text-destructive' : 'text-bone')}>{version.points}</span>/{version.budget}
              </>
            )}
          </span>
        </span>
      )}
      {named || version.current ? <span className="mt-0.5 block text-xs text-faint">{span(version)}</span> : null}
      <span className="mt-0.5 block">
        {version.differences ? (
          <RosterDifferenceLine differences={version.differences} setup={setup} />
        ) : madeFrom && version.kind !== 'baseline' ? (
          // The list as it was made, unlike a baseline: the list as it stood when versions were first kept.
          <MadeFromLine from={madeFrom} linked={false} className="text-xs text-dim" />
        ) : (
          <span className="block text-xs text-dim">The oldest version kept</span>
        )}
      </span>
    </>
  )
  return (
    <div aria-current={shown || undefined} className={cn('flex items-start gap-1 pr-1', ENTRY)}>
      {/* A field inside the entry's button would press it as a space is typed, so while naming the entry is no button. */}
      {naming ? (
        <div className="min-w-0 flex-1 px-3 py-2">{body}</div>
      ) : (
        <button type="button" className="min-w-0 flex-1 px-3 py-2 text-left" onClick={() => history.view(version)}>
          {body}
        </button>
      )}
      {id ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${label}`} className="mt-1.5" />}>
            <EllipsisVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-max">
            <DropdownMenuItem disabled={!history.online} onClick={() => history.setNaming(id)}>
              <Pencil /> {named ? 'Rename this version' : 'Name this version'}
            </DropdownMenuItem>
            {version.current ? null : (
              <>
                <DropdownMenuItem
                  opens
                  disabled={history.locked || !history.online || history.saving}
                  onClick={() => history.setRestoring(version)}
                >
                  <RotateCcw /> Restore this version
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!history.online || history.copy.isPending} onClick={() => history.copy.mutate(version)}>
                  <CopyPlus /> Make its own roster
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}

function InlineName({ value, onDone }: { value: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(value)
  return (
    <Input
      // Focused as it opens, since the player chose to name the version.
      ref={(field) => field?.focus()}
      aria-label="Version name"
      placeholder="Name this version"
      value={draft}
      maxLength={ROSTER_REVISION_NAME_MAX_LENGTH}
      className="h-7 max-w-64 text-base"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => onDone(draft)}
      onKeyDown={(event) => {
        // Escape would also close the pane around the field, whose listener is on the window.
        event.stopPropagation()
        // Enter and Escape also accept or cancel a word an input method is still composing.
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') onDone(draft)
        if (event.key === 'Escape') onDone(null)
      }}
    />
  )
}

function StatusNote({ status, onRetry }: { status: VersionCompareStatus; onRetry: () => void }) {
  if (status === 'loading') return <output className="animate-pulse text-faint">Comparing…</output>
  if (status === 'offline') return <output>{HISTORY_NEEDS_CONNECTION}</output>
  if (status === 'unavailable') return <output>comparison unavailable</output>
  if (status === 'ready') return null
  return (
    <span className="flex items-center gap-2">
      <output>{status === 'unpriced' ? "Couldn't price this list." : "Couldn't read the version."}</output>
      <Button variant="link" size="xs" className="h-auto p-0" onClick={onRetry}>
        Try again
      </Button>
    </span>
  )
}

/** Above the roster while a version is chosen, so its changes stay explained while the roster scrolls beneath. */
export function VersionStrip({
  history,
  historyShown,
  onShowHistory,
}: {
  history: VersionHistory
  /** Whether the pane shows the history now, rather than a unit chosen since or nothing, as on a phone. */
  historyShown: boolean
  onShowHistory: () => void
}) {
  const version = history.viewing
  if (!history.open || !version) return null
  return (
    <div
      data-version-strip
      data-print-hide
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-edge bg-info/10 px-3 py-1.5 text-xs text-dim"
    >
      <span className="min-w-0 truncate">
        Changes since <span className="font-semibold text-bone">{versionLabel(version)}</span>
      </span>
      <StatusNote status={history.status} onRetry={history.retry} />
      <span className="ml-auto flex items-center gap-1">
        {historyShown ? null : (
          <Button variant="ghost" size="sm" onClick={onShowHistory}>
            Show versions
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          aria-label="Make its own roster"
          disabled={!history.online || history.copy.isPending}
          onClick={() => history.copy.mutate(version)}
        >
          <CopyPlus aria-hidden /> <span className="max-sm:hidden">Make its own roster</span>
        </Button>
        {history.locked ? null : (
          <Button size="sm" disabled={!history.online || history.saving} onClick={() => history.setRestoring(version)}>
            <RotateCcw aria-hidden /> Restore<span className="max-sm:hidden"> this version</span>
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={history.close}>
          Done
        </Button>
      </span>
    </div>
  )
}

export function RestoreVersionDialog({ history }: { history: VersionHistory }) {
  const version = history.restoring
  if (!version) return null
  return (
    <ConfirmDialog
      title="Restore this version?"
      description={`The list goes back to how it was ${when(version)}. The list as it is now stays in its history, so you can come back to it.`}
      cancel="Cancel"
      confirm="Restore this version"
      pendingLabel="Restoring…"
      pending={history.restore.isPending}
      onClose={() => history.setRestoring(null)}
      onConfirm={() =>
        history.restore.mutate(version, {
          onSettled: () => history.setRestoring(null),
        })
      }
    />
  )
}
