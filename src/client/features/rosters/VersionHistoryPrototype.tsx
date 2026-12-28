/**
 * PROTOTYPE, never merge (richardsolomou/richardsolomou-hedge#428): three ways a list's version history could look in the
 * roster editor, switched with `?variant=A|B|C` and the floating bar. The history is fake, made up from the open list's own
 * units, and nothing it offers saves anything: Restore and Make its own roster only say what they would do.
 *
 * A  History pane   — the unit pane lists every version by day; choosing one marks its changes on the roster.
 * B  History menu   — a header menu lists the versions; choosing one opens a dialog with the list as it was.
 * C  Version strip  — the roster actions menu opens a strip with a version picker; the roster shows its changes.
 */
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  EllipsisVertical,
  History,
  Pencil,
  RotateCcw,
} from 'lucide-react'
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { UNIT_GROUPS, type UnitGroup } from '../../../core/unitGroups'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DropdownMenuItem, MenuSection } from '../../components/Menu'
import { LOADOUT_INLINE } from './builder/useRosterPanes'
import type { ChangedPart, RemovedUnitView, RosterMarks, UnitMarkView } from './variantCompare'

export type HistoryVariant = 'A' | 'B' | 'C'
const VARIANTS: readonly { key: HistoryVariant; name: string }[] = [
  { key: 'A', name: 'History pane' },
  { key: 'B', name: 'History menu and dialog' },
  { key: 'C', name: 'Version strip' },
]

// ——— The variant, kept in the address so a reload or a shared link keeps it ———

const listeners = new Set<() => void>()
const readVariant = (): HistoryVariant => {
  const value = new URLSearchParams(window.location.search).get('variant')
  return value === 'B' || value === 'C' ? value : 'A'
}
function writeVariant(next: HistoryVariant) {
  const url = new URL(window.location.href)
  url.searchParams.set('variant', next)
  window.history.replaceState(window.history.state, '', url)
  for (const listener of listeners) listener()
}
function useVariant() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    readVariant,
    () => 'A' as const,
  )
}

// ——— Fake history ———

type Card = { index: number; name: string; group: UnitGroup; models?: number; unit: { points: number } }
type Changes = { added: number[]; changed: { at: number; parts: ChangedPart[]; was: number }[]; removed: RemovedUnitView[] }
type Version = {
  id: string
  day: string
  time: string
  /** The last time in the session, for the restore message. */
  ended: string
  summary: string
  points: number
  current: boolean
  /** What every later session changed, read as the changes since this version. */
  since: Changes
}

const DAYS = ['Today', 'Today', 'Yesterday', 'Tuesday 23 December', 'Saturday 20 December']
const TIMES = [
  ['14:05', '14:32'],
  ['09:10', '09:24'],
  ['20:40', '21:15'],
  ['18:02', '18:47'],
  ['11:30', '12:05'],
]

function buildVersions(cards: readonly Card[], points: number): Version[] {
  // Units picked so each session's summary reads true to the list: a multi-model unit grew, a Battleline unit was cut.
  const grown = Math.max(0, cards.findIndex((card) => (card.models ?? 1) >= 4))
  const cutAt = cards.findIndex((card, n) => n !== grown && card.group === 'battleline')
  const cut = cutAt >= 0 ? cutAt : grown === 0 ? 1 : 0
  const others = cards.map((_, n) => n).filter((n) => n !== grown && n !== cut)
  // Distinct names first, so no summary reads "Added Lokhust Destroyers and Lokhust Destroyers".
  const distinct = others.filter((n, i) => others.findIndex((m) => cards[m]!.name === cards[n]!.name) === i)
  const rest = [...others.filter((n) => !distinct.includes(n)), ...distinct]
  const added = (k: number) => rest[rest.length - 1 - k] ?? rest[0] ?? 0
  const name = (n: number) => cards[n]?.name ?? 'a unit'
  const models = (n: number) => cards[n]?.models ?? 1
  const half = (n: number) => Math.max(1, Math.floor(models(n) / 2))
  // Each session's own edits, newest first.
  const sessions: { summary: string; changes: Changes }[] = cards.length
    ? [
        {
          summary: `Added ${name(added(0))} · ${name(grown)} to ${models(grown)} models`,
          changes: {
            added: [added(0)],
            changed: [
              {
                at: grown,
                parts: [{ was: `${half(grown)} models`, now: `${models(grown)} models` }],
                was: Math.round((cards[grown]?.unit.points ?? 0) / 2),
              },
            ],
            removed: [],
          },
        },
        {
          summary: `Removed a second ${name(cut)} unit`,
          changes: {
            added: [],
            changed: [],
            removed: [
              { key: 'prototype-removed', group: cards[cut]!.group, name: name(cut), line: `${models(cut)} models`, points: cards[cut]!.unit.points },
            ],
          },
        },
        { summary: `Added ${name(added(1))}`, changes: { added: [added(1)], changed: [], removed: [] } },
        { summary: `Added ${name(added(2))} and ${name(added(3))}`, changes: { added: [added(2), added(3)], changed: [], removed: [] } },
        { summary: `Started the list with ${Math.max(1, cards.length - 4)} units`, changes: { added: [], changed: [], removed: [] } },
      ]
    : []
  let since: Changes = { added: [], changed: [], removed: [] }
  let total = points
  return sessions.map((session, index) => {
    const version: Version = {
      id: `v${index}`,
      day: DAYS[index]!,
      time: `${TIMES[index]![0]} – ${TIMES[index]![1]}`,
      ended: `${DAYS[index]!.toLowerCase().startsWith('to') ? 'today' : DAYS[index]!} at ${TIMES[index]![1]}`,
      summary: session.summary,
      points: total,
      current: index === 0,
      since,
    }
    // The next, older version is this one before this session's edits.
    since = {
      added: [...since.added, ...session.changes.added],
      changed: [...since.changed, ...session.changes.changed],
      removed: [...since.removed, ...session.changes.removed],
    }
    total =
      total -
      session.changes.added.reduce((sum, n) => sum + (cards[n]?.unit.points ?? 0), 0) +
      session.changes.removed.reduce((sum, unit) => sum + unit.points, 0) -
      session.changes.changed.reduce((sum, change) => sum + (cards[change.at]?.unit.points ?? 0) - change.was, 0)
    return version
  })
}

function marksFor(version: Version, cards: readonly Card[], keyOf: (index: number) => number): RosterMarks {
  const byKey = new Map<number, UnitMarkView>()
  for (const n of version.since.added) if (cards[n]) byKey.set(keyOf(cards[n].index), { mark: 'added' })
  for (const change of version.since.changed)
    if (cards[change.at] && !byKey.has(keyOf(cards[change.at]!.index)))
      byKey.set(keyOf(cards[change.at]!.index), { mark: 'changed', parts: change.parts })
  return { byKey, removed: version.since.removed }
}

// ——— State ———

export function useVersionHistoryPrototype() {
  const variant = useVariant()
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState(true)
  const [viewing, setViewing] = useState<string | null>(null)
  const [names, setNames] = useState<Record<string, string>>({ v2: 'Before the club tournament' })
  const [naming, setNaming] = useState<string | null>(null)
  const [restoring, setRestoring] = useState<string | null>(null)
  // Switching options starts each from closed, so one's state never shows in another.
  useEffect(() => {
    setOpen(false)
    setViewing(null)
    setNaming(null)
  }, [variant])
  return { variant, open, setOpen, panel, setPanel, viewing, setViewing, names, setNames, naming, setNaming, restoring, setRestoring }
}

type State = ReturnType<typeof useVersionHistoryPrototype>

export function versionHistoryUi(
  state: State,
  { cards, keyOf, points, listName }: { cards: readonly Card[]; keyOf: (index: number) => number; points: number; listName: string },
) {
  const versions = buildVersions(cards, points)
  const viewed = versions.find((version) => version.id === state.viewing && !version.current) ?? null
  const title = (version: Version) => state.names[version.id] ?? (version.current ? 'Current version' : version.time)
  const label = (version: Version) => state.names[version.id] ?? (version.current ? 'Current version' : `${version.day}, ${version.time.split(' – ')[1]}`)
  const rename = (id: string, name: string) =>
    state.setNames((names) => {
      const next = { ...names }
      if (name.trim()) next[id] = name.trim()
      else delete next[id]
      return next
    })
  const copy = (version: Version) =>
    toast.success(`Made ${state.names[version.id] ?? `${listName} (${version.day.toLowerCase().startsWith('to') ? 'earlier today' : version.day})`} its own roster`, {
      description: 'Prototype: nothing was saved.',
    })
  const close = () => {
    state.setOpen(false)
    state.setViewing(null)
    state.setNaming(null)
  }
  const restoreDialog = (() => {
    const version = versions.find((candidate) => candidate.id === state.restoring)
    return version ? (
      <ConfirmDialog
        title="Restore this version?"
        description={`The list goes back to how it was ${version.ended}. The list as it is now stays in its history, so you can come back to it.`}
        cancel="Cancel"
        confirm="Restore this version"
        onClose={() => state.setRestoring(null)}
        onConfirm={() => {
          state.setRestoring(null)
          close()
          toast.success(`Restored the version from ${version.ended}`, { description: 'Prototype: nothing was saved.' })
        }}
      />
    ) : null
  })()
  const switcher = <PrototypeSwitcher current={state.variant} />
  const overlay = (dialog: ReactNode = null) => (
    <>
      {dialog}
      {restoreDialog}
      {switcher}
    </>
  )
  const marks = viewed ? marksFor(viewed, cards, keyOf) : null

  if (state.variant === 'A') {
    const paneShown = state.open && state.panel
    return {
      marks,
      paneShown,
      closePane: () => (viewed ? state.setPanel(false) : close()),
      headerControl: (
        <Button
          variant={state.open ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => (state.open ? close() : (state.setOpen(true), state.setPanel(true)))}
        >
          <History aria-hidden />
          <span className="max-sm:sr-only">History</span>
        </Button>
      ),
      menuItem: null,
      strip:
        state.open && viewed ? (
          <ViewingStrip
            text={
              <>
                Changes since <span className="font-semibold text-bone">{label(viewed)}</span>
              </>
            }
            onRestore={() => state.setRestoring(viewed.id)}
            onCopy={() => copy(viewed)}
            extra={
              state.panel ? null : (
                <Button variant="ghost" size="sm" onClick={() => state.setPanel(true)}>
                  Show versions
                </Button>
              )
            }
            onDone={close}
          />
        ) : null,
      pane: (
        <nav aria-label="Version history" className="divide-y divide-edge overflow-y-auto">
          {groupByDay(versions).map(({ day, entries }) => (
            <section key={day}>
              <h3 className="bg-raised/40 px-3 pt-2 pb-1 text-xs font-semibold text-dim">{day}</h3>
              <div className="divide-y divide-edge">
                {entries.map((version) => (
                  <PaneEntry
                    key={version.id}
                    version={version}
                    label={title(version)}
                    named={Boolean(state.names[version.id])}
                    shown={version.current ? !viewed : viewed?.id === version.id}
                    naming={state.naming === version.id}
                    onChoose={() => {
                      state.setViewing(version.current ? null : version.id)
                      // A phone puts the pane away to show the roster with the version's changes.
                      if (!window.matchMedia(LOADOUT_INLINE).matches && !version.current) state.setPanel(false)
                    }}
                    onName={() => state.setNaming(version.id)}
                    onNamed={(name) => {
                      if (name !== null) rename(version.id, name)
                      state.setNaming(null)
                    }}
                    onRestore={() => state.setRestoring(version.id)}
                    onCopy={() => copy(version)}
                  />
                ))}
              </div>
            </section>
          ))}
          <p className="px-3 py-2 text-xs text-faint">Only you can see this list's history.</p>
        </nav>
      ),
      overlay: overlay(),
    }
  }

  if (state.variant === 'B') {
    const index = viewed ? versions.indexOf(viewed) : -1
    return {
      marks: null,
      paneShown: false,
      closePane: close,
      headerControl: (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
            <History aria-hidden />
            <span className="max-sm:sr-only">History</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1rem))]">
            {groupByDay(versions).map(({ day, entries }) => (
              <MenuSection key={day} label={day}>
                {entries.map((version) => (
                  <DropdownMenuItem
                    key={version.id}
                    className="items-start"
                    onClick={() => {
                      if (version.current) return
                      state.setViewing(version.id)
                      state.setOpen(true)
                    }}
                  >
                    <Check aria-hidden className={cn('mt-0.5', version.current ? '' : 'invisible')} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={cn('min-w-0 flex-1 truncate', state.names[version.id] && 'font-semibold text-bone')}>
                          {title(version)}
                        </span>
                        <span className="readout shrink-0 text-xs text-dim">{version.points}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-faint">
                        {state.names[version.id] || version.current ? `${version.time} · ` : null}
                        {version.summary}
                      </span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </MenuSection>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => state.setNaming('v0')}
            >
              <Pencil aria-hidden /> Name the current version
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
      menuItem: null,
      strip: null,
      pane: null,
      overlay: overlay(
        <>
          <Dialog open={Boolean(state.open && viewed)} onOpenChange={(next) => (next ? null : close())}>
            {viewed ? (
              <DialogContent size="md">
                <DialogHeader>
                  <DialogTitle>{label(viewed)}</DialogTitle>
                  <DialogDescription>
                    {viewed.day}, {viewed.time} · <span className="readout">{viewed.points}</span> pts
                  </DialogDescription>
                </DialogHeader>
                <DialogBody>
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={index >= versions.length - 1}
                      onClick={() => state.setViewing(versions[index + 1]!.id)}
                    >
                      <ChevronLeft aria-hidden /> Older
                    </Button>
                    <Button variant="outline" size="sm" disabled={index <= 1} onClick={() => state.setViewing(versions[index - 1]!.id)}>
                      Newer <ChevronRight aria-hidden />
                    </Button>
                    <span className="ml-auto">
                      {state.naming === viewed.id ? (
                        <InlineName
                          value={state.names[viewed.id] ?? ''}
                          onDone={(name) => {
                            if (name !== null) rename(viewed.id, name)
                            state.setNaming(null)
                          }}
                        />
                      ) : (
                        <Button variant="ghost" size="sm" onClick={() => state.setNaming(viewed.id)}>
                          <Pencil aria-hidden /> {state.names[viewed.id] ? 'Rename' : 'Name this version'}
                        </Button>
                      )}
                    </span>
                  </div>
                  <p className="text-sm text-dim">
                    <span className="text-faint">In this session: </span>
                    {viewed.summary}
                  </p>
                  <OldList version={viewed} cards={cards} />
                </DialogBody>
                <DialogFooter>
                  <Button variant="outline" onClick={() => copy(viewed)}>
                    <CopyPlus aria-hidden /> Make its own roster
                  </Button>
                  <Button onClick={() => state.setRestoring(viewed.id)}>
                    <RotateCcw aria-hidden /> Restore this version
                  </Button>
                </DialogFooter>
              </DialogContent>
            ) : null}
          </Dialog>
          <Dialog open={state.naming === 'v0'} onOpenChange={(next) => (next ? null : state.setNaming(null))}>
            <DialogContent size="sm">
              <DialogHeader>
                <DialogTitle>Name the current version</DialogTitle>
                <DialogDescription>A named version is easy to find in the list's history.</DialogDescription>
              </DialogHeader>
              <DialogBody>
                <NameRow
                  value={state.names.v0 ?? ''}
                  onSave={(name) => {
                    rename('v0', name)
                    state.setNaming(null)
                  }}
                />
              </DialogBody>
            </DialogContent>
          </Dialog>
        </>,
      ),
    }
  }

  // C: a strip with a picker, opened from the roster's actions menu.
  const older = versions.filter((version) => !version.current)
  const shown = viewed ?? older[0] ?? null
  const at = shown ? versions.indexOf(shown) : -1
  return {
    marks: state.open && shown ? marksFor(shown, cards, keyOf) : null,
    paneShown: false,
    closePane: close,
    headerControl: null,
    menuItem: (
      <DropdownMenuItem
        onClick={() => {
          state.setOpen(true)
          state.setViewing(older[0]?.id ?? null)
        }}
      >
        <History /> Version history
      </DropdownMenuItem>
    ),
    strip:
      state.open && shown ? (
        <div
          data-print-hide
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-edge bg-info/10 px-3 py-1.5 text-xs text-dim"
        >
          <span className="flex min-w-0 items-center gap-1">
            <span className="mr-1 shrink-0">Changes since</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Older version"
              disabled={at >= versions.length - 1}
              onClick={() => state.setViewing(versions[at + 1]!.id)}
            >
              <ChevronLeft />
            </Button>
            <Select
              items={older.map((version) => ({ value: version.id, label: label(version) }))}
              value={shown.id}
              onValueChange={(value) => value && state.setViewing(value)}
            >
              <SelectTrigger size="sm" aria-label="Changes since" className="max-w-56 min-w-0">
                <SelectValue className="min-w-0">{() => <span className="min-w-0 truncate">{label(shown)}</span>}</SelectValue>
              </SelectTrigger>
              <SelectContent className="w-[min(22rem,calc(100vw-1rem))]">
                {groupByDay(older).map(({ day, entries }) => (
                  <SelectGroup key={day}>
                    <SelectLabel>{day}</SelectLabel>
                    {entries.map((version) => (
                      <SelectItem key={version.id} value={version.id}>
                        <span className="min-w-0">
                          <span className={cn('block', state.names[version.id] && 'font-semibold text-bone')}>{title(version)}</span>
                          {state.names[version.id] ? <span className="block text-xs text-faint">{version.time}</span> : null}
                          <span className="block text-xs text-faint">{version.summary}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Newer version"
              disabled={at <= 1}
              onClick={() => state.setViewing(versions[at - 1]!.id)}
            >
              <ChevronRight />
            </Button>
            {state.naming === shown.id ? null : (
              <Button variant="ghost" size="icon-sm" aria-label="Name this version" onClick={() => state.setNaming(shown.id)}>
                <Pencil />
              </Button>
            )}
          </span>
          {state.naming === shown.id ? (
            <InlineName
              value={state.names[shown.id] ?? ''}
              onDone={(name) => {
                if (name !== null) rename(shown.id, name)
                state.setNaming(null)
              }}
            />
          ) : (
            <span className="min-w-0 basis-full truncate sm:basis-auto">
              {shown.day}, {shown.time} · <span className="readout">{shown.points}</span> pts · {shown.summary}
            </span>
          )}
          <span className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => copy(shown)}>
              <CopyPlus aria-hidden /> <span className="max-sm:sr-only">Make its own roster</span>
            </Button>
            <Button size="sm" onClick={() => state.setRestoring(shown.id)}>
              <RotateCcw aria-hidden /> Restore this version
            </Button>
            <Button variant="secondary" size="sm" onClick={close}>
              Done
            </Button>
          </span>
        </div>
      ) : null,
    pane: null,
    overlay: overlay(),
  }
}

function groupByDay(versions: readonly Version[]) {
  const days: { day: string; entries: Version[] }[] = []
  for (const version of versions) {
    const last = days.at(-1)
    if (last?.day === version.day) last.entries.push(version)
    else days.push({ day: version.day, entries: [version] })
  }
  return days
}

// ——— Pieces ———

// The same entry the Variants panel draws: only the left bar is coloured, so the dividers stay put under the one shown.
const ENTRY = 'border-l-3 border-l-transparent hover:bg-raised aria-[current=true]:border-l-parchment aria-[current=true]:bg-raised'

function PaneEntry({
  version,
  label,
  named,
  shown,
  naming,
  onChoose,
  onName,
  onNamed,
  onRestore,
  onCopy,
}: {
  version: Version
  label: string
  named: boolean
  shown: boolean
  naming: boolean
  onChoose: () => void
  onName: () => void
  onNamed: (name: string | null) => void
  onRestore: () => void
  onCopy: () => void
}) {
  return (
    <div aria-current={shown || undefined} className={cn('flex items-start gap-1 pr-1', ENTRY)}>
      <button type="button" className="min-w-0 flex-1 px-3 py-2 text-left" onClick={onChoose}>
        {naming ? (
          <InlineName value={named ? label : ''} onDone={onNamed} />
        ) : (
          <span className="flex min-w-0 items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', named || version.current ? 'font-semibold text-bone' : 'text-bone')}>
              {label}
            </span>
            <span className="readout shrink-0 text-xs text-dim">{version.points}</span>
          </span>
        )}
        {named || version.current ? <span className="mt-0.5 block text-xs text-faint">{version.time}</span> : null}
        <span className="mt-0.5 block truncate text-xs text-dim">{version.summary}</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${label}`} className="mt-1.5" />}>
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max">
          <DropdownMenuItem onClick={onName}>
            <Pencil /> {named ? 'Rename this version' : 'Name this version'}
          </DropdownMenuItem>
          {version.current ? null : (
            <>
              <DropdownMenuItem onClick={onRestore}>
                <RotateCcw /> Restore this version
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onCopy}>
                <CopyPlus /> Make its own roster
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function InlineName({ value, onDone }: { value: string; onDone: (name: string | null) => void }) {
  const [draft, setDraft] = useState(value)
  return (
    <Input
      autoFocus
      aria-label="Version name"
      placeholder="Name this version"
      value={draft}
      maxLength={60}
      className="h-7 max-w-64 text-base"
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => onDone(draft)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onDone(draft)
        if (event.key === 'Escape') onDone(null)
      }}
    />
  )
}

function NameRow({ value, onSave }: { value: string; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState(value)
  return (
    <label className="grid gap-1">
      <span className="text-xs text-dim">Version name</span>
      <span className="flex gap-2">
        <Input
          value={draft}
          maxLength={60}
          placeholder="Not named"
          className="text-base"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && onSave(draft)}
        />
        <Button variant="outline" disabled={draft === value} onClick={() => onSave(draft)}>
          Save name
        </Button>
      </span>
    </label>
  )
}

/** The list as the version had it: today's units without the ones added since, and the ones taken out since. */
function OldList({ version, cards }: { version: Version; cards: readonly Card[] }) {
  const added = new Set(version.since.added)
  const changed = new Map(version.since.changed.map((change) => [change.at, change]))
  const rows = [
    ...cards.flatMap((card, n) => {
      if (added.has(n)) return []
      const change = changed.get(n)
      return [
        {
          key: String(card.index),
          name: card.name,
          group: card.group,
          line: change ? change.parts.map((part) => part.was).join(' · ') : (card.models ?? 1) > 1 ? `${card.models} models` : '',
          points: change ? change.was : card.unit.points,
          note: change ? `Now ${change.parts.map((part) => part.now).join(' · ')}` : null,
        },
      ]
    }),
    ...version.since.removed.map((unit) => ({
      key: unit.key,
      group: unit.group,
      name: unit.name,
      line: unit.line,
      points: unit.points,
      note: 'Not in the list now',
    })),
  ].sort((a, b) => UNIT_GROUPS.indexOf(a.group) - UNIT_GROUPS.indexOf(b.group))
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-bone">
        Units <span className="font-normal text-faint">{rows.length}</span>
      </h3>
      <ul className="divide-y divide-edge border-y border-edge">
        {rows.map((row) => (
          <li key={row.key} className="flex justify-between gap-3 py-2">
            <span className="min-w-0">
              <span className="block font-semibold text-bone">{row.name}</span>
              <span className="block text-xs text-dim">
                {row.line}
                {row.note ? <span className="text-info">{row.line ? ' · ' : ''}{row.note}</span> : null}
              </span>
            </span>
            <span className="readout shrink-0 text-bone">{row.points}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-faint">
        Units added since this version are left out. Restoring brings the list back to exactly this.
      </p>
    </div>
  )
}

function ViewingStrip({
  text,
  onRestore,
  onCopy,
  extra,
  onDone,
}: {
  text: ReactNode
  onRestore: () => void
  onCopy: () => void
  extra: ReactNode
  onDone: () => void
}) {
  return (
    <div
      data-print-hide
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-edge bg-info/10 px-3 py-1.5 text-xs text-dim"
    >
      <span className="min-w-0 truncate">{text}</span>
      <span className="ml-auto flex items-center gap-1">
        {extra}
        <Button variant="ghost" size="sm" onClick={onCopy}>
          <CopyPlus aria-hidden /> <span className="max-sm:sr-only">Make its own roster</span>
        </Button>
        <Button size="sm" onClick={onRestore}>
          <RotateCcw aria-hidden /> Restore this version
        </Button>
        <Button variant="secondary" size="sm" onClick={onDone}>
          Done
        </Button>
      </span>
    </div>
  )
}

/** Prototype only: cycles the options. Hidden from production builds. */
function PrototypeSwitcher({ current }: { current: HistoryVariant }) {
  const index = VARIANTS.findIndex((variant) => variant.key === current)
  const step = (by: number) => writeVariant(VARIANTS[(index + by + VARIANTS.length) % VARIANTS.length]!.key)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable], [role="listbox"], [role="menu"]')) return
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (import.meta.env.PROD) return null
  return (
    <div
      data-prototype-switcher
      data-inert-exempt
      className="fixed bottom-24 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-1 rounded-full bg-bone px-1 py-1 text-sm font-semibold text-void shadow-2xl min-[860px]:bottom-3"
    >
      <button type="button" aria-label="Previous option" className="rounded-full p-1.5 hover:bg-void/10" onClick={() => step(-1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-2 whitespace-nowrap">
        {current} · {VARIANTS[index]!.name}
      </span>
      <button type="button" aria-label="Next option" className="rounded-full p-1.5 hover:bg-void/10" onClick={() => step(1)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}
