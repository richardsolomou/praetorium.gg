import { Link } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Copy, Download, LoaderCircle } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { version } from '../../../../package.json'
import type { Roster } from '../../../core/battle'
import type { SealedEventArmy, SealedEventEntryView } from '../../../core/sealedEvent'
import { sealedEventRosterBundle, sealedRosterText, type BundledRoster } from '../../../core/sealedEventRosterBundle'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { Problem } from '../../components/Problem'
import { safeFileName } from '../../downloadFile'
import { factionFor } from '../../factions'
import { openRevealedSealedEventRosters } from '../../functions'
import { factionIndexQuery, gameReferencesQuery } from '../../queries'
import { revealedSealedEventRostersKey } from '../../queries/queryKeys'
import { useHydrated } from '../../useClientValue'
import { CopyRefusal, useCopyText, useExportText } from '../../useCopyText'
import { dispositionIn } from '../battle/setup/chrome'
import { IconAction, SimulateButton, ViewRosterButton } from './SealedEventEntrants'
import { DropEntrant } from './SealedEventDrop'
import { UnsealRoster } from './SealedEventUnseal'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { nameColour } from '../../playerName'

/** One titled side or team of rosters, or a duel's single untitled run. */
export type ArmyGroup = { key: string; title?: string; detail?: string; squadId?: string; entries: RevealedEntry[] }

export type RevealedEntry = SealedEventEntryView & {
  army: SealedEventArmy | null
  armyFaction: FactionPresentation | null
  sealedAt: number | null
}

/**
 * Every revealed roster as a row: whose it is and what army it fields, with the full roster a tap away.
 *
 * This is what a reveal is for, so it leads the page once the rosters are out. `groups` splits the
 * rosters by 2v1 side or doubles team as the entrant list does, and one untitled group holds a duel's;
 * `onSimulate` is offered only to a reader with a sealed roster of their own to set against another.
 */
export function SealedEventArmies({
  token,
  eventToken,
  event,
  groups,
  viewerId,
  revealedBy,
  label,
  canUnseal,
  dropBy,
  onSimulate,
  sample = false,
}: {
  token: string
  eventToken: string
  /** The event's name, which heads an exported file. */
  event: string
  groups: readonly ArmyGroup[]
  viewerId: string | null
  revealedBy: string | null
  label: (entry: SealedEventEntryView) => string
  /** The organizer's: sends a revealed roster back to its player to seal a replacement. */
  canUnseal: boolean
  /** In Swiss rounds, who the viewer may take out of later rounds: anyone as an organizer, or only themselves. */
  dropBy: 'organizer' | 'player' | null
  onSimulate: ((userId: string) => void) | null
  /** The sample tournament's made-up rosters, which have no player or saved roster to open. */
  sample?: boolean
}) {
  const { data: factions } = useQuery(factionIndexQuery())
  const { data: references } = useQuery(gameReferencesQuery())
  const { exportText, native, copied, problem } = useExportText()
  // Until hydrated, `native` is the server's false: a tap then would fetch the rosters before copying, which iOS refuses.
  const hydrated = useHydrated()
  const entries = groups.flatMap((group) => group.entries)
  const openRosters = () => openRevealedSealedEventRosters({ data: { token, eventToken } })
  type SealedRosters = Awaited<ReturnType<typeof openRosters>>
  // The app copies rather than downloads, and iOS refuses a clipboard write that waits on the network after the tap, so
  // it holds every revealed list ahead of the tap, read again whenever an entrant's seal changes. The web reads afresh on
  // every tap instead, so a list unsealed or sealed again elsewhere is never handed over from before the change.
  const preloaded = useQuery({
    queryKey: [
      ...revealedSealedEventRostersKey(token, eventToken),
      entries.map((entry) => `${entry.userId}:${entry.sealedAt ?? ''}`).join(','),
    ],
    queryFn: openRosters,
    staleTime: Infinity,
    enabled: native && !sample,
  })
  // In the app, a tap waits for the held lists, and for any read of a seal that changed since they were read. A failed
  // read again keeps the old lists as its data, so only a settled, current read is ever copied from.
  const held = native && preloaded.isSuccess && !preloaded.isFetching && !preloaded.isStale ? preloaded.data : undefined
  const ready = hydrated && (!native || held !== undefined)
  const dispositionName = (id: string) => dispositionIn(references, id)?.name
  const factionName = (entry: RevealedEntry, roster: Roster) => {
    const catalogueId = roster.built?.catalogueId ?? ''
    // The page's faction is the army it last read, which a list sealed again since may have changed.
    const sameFaction = entry.army?.catalogueId === catalogueId
    return (sameFaction ? entry.armyFaction?.displayName : undefined) ?? factionFor(factions, catalogueId)?.displayName ?? catalogueId
  }
  const bundle = (read: SealedRosters) => {
    const sealed = new Map(read.map((entry) => [entry.userId, entry.roster]))
    const rosters = entries.map((entry): BundledRoster => {
      const player = label(entry)
      const roster = sealed.get(entry.userId)
      if (roster === undefined) return { player, absent: 'No roster yet. The organizer unsealed it for a replacement.' }
      if (roster === null) return { player, absent: 'This roster can’t be shown.' }
      return { player, roster, faction: factionName(entry, roster) }
    })
    posthog.capture('sealed_event_rosters_exported', { rosters: sealed.size })
    return sealedEventRosterBundle({ event, capturedAt: new Date(), rosters, dispositionName, version })
  }
  // The export starts during the tap, so the app's copy keeps the tap's permission; the mutation only tracks it.
  const exported = useMutation({ mutationFn: (started: Promise<void>) => started })
  const exportRosters = () =>
    exported.mutate(
      exportText(held ? bundle(held) : openRosters().then(bundle), {
        name: `${safeFileName(event, 'event')}-rosters.txt`,
        type: 'text/plain;charset=utf-8',
        operation: 'sealed_event_rosters_export_copy',
      }),
    )
  const listCopy = useCopyText()
  const [copying, setCopying] = useState<string | null>(null)
  // Each tap's own number, so an earlier copy that settles late never clears a later tap's spinner.
  const copyAttempt = useRef(0)
  const [pendingCopy, setPendingCopy] = useState<{ userId: string; id: number } | null>(null)
  const copyList = (entry: RevealedEntry) => {
    const id = ++copyAttempt.current
    setCopying(entry.userId)
    setPendingCopy({ userId: entry.userId, id })
    const text = (rosters: SealedRosters) => {
      const roster = rosters.find((sealed) => sealed.userId === entry.userId)?.roster
      // Unsealed since this page last read the event, or not one the service can show.
      if (!roster) throw new CopyRefusal('This roster can’t be copied right now.')
      return sealedRosterText(roster, factionName(entry, roster), dispositionName, version)
    }
    const outcome = { failure: 'Copy failed. Try again.', operation: 'sealed_event_roster_copy' }
    const written = held ? listCopy.copy(() => text(held), outcome) : listCopy.copy(openRosters().then(text), outcome)
    void written.then((done) => {
      setPendingCopy((current) => (current?.id === id ? null : current))
      if (done) posthog.capture('roster_export_copied', { format: 'readable', source: 'tournament' })
    })
  }
  const copyAction = (entry: RevealedEntry) => {
    if (!entry.army || sample) return null
    const pending = pendingCopy?.userId === entry.userId
    const copiedThis = !pending && listCopy.copied && copying === entry.userId
    return (
      <IconAction
        tooltip={copiedThis ? 'Copied' : 'Copy list'}
        trigger={
          <Button
            variant="ghost"
            size="icon-sm"
            // The label names the player, which autocapture must not record.
            className="ph-no-capture text-dim hover:text-info pointer-coarse:size-11"
            aria-label={copiedThis ? `Copied ${label(entry)}’s list` : `Copy ${label(entry)}’s list`}
            disabled={!ready || pending}
            onClick={() => copyList(entry)}
          />
        }
      >
        {pending ? <LoaderCircle className="animate-spin" aria-hidden /> : copiedThis ? <Check aria-hidden /> : <Copy aria-hidden />}
      </IconAction>
    )
  }
  return (
    <section data-sealed-event-armies aria-labelledby="sealed-event-armies">
      <div className="mb-2 flex min-h-8 flex-wrap items-end justify-between gap-x-3 gap-y-1 border-b border-edge pb-2">
        <h2 id="sealed-event-armies" className="rubric shrink-0">
          The rosters
        </h2>
        <div className="ml-auto flex items-center gap-3">
          {revealedBy ? <p className="text-xs text-dim">Revealed by {revealedBy}</p> : null}
          {sample ? null : (
            <Button variant="outline" size="sm" disabled={!ready || exported.isPending} onClick={exportRosters}>
              <Download /> {native ? (copied ? 'Copied rosters' : 'Copy rosters') : 'Export rosters'}
            </Button>
          )}
        </div>
      </div>
      {exported.error ? <Problem className="mb-2" error={exported.error} /> : null}
      {problem ? <Problem className="mb-2">{problem}</Problem> : null}
      {listCopy.problem ? <Problem className="mb-2">{listCopy.problem}</Problem> : null}
      <RevealedLists
        token={token}
        eventToken={eventToken}
        groups={groups}
        viewerId={viewerId}
        label={label}
        onSimulate={onSimulate}
        canUnseal={canUnseal}
        dropBy={dropBy}
        sample={sample}
        actions={copyAction}
      />
    </section>
  )
}

/**
 * Revealed lists as compact rows, split into side-by-side columns by 2v1 side or doubles team. A titled side is simulated
 * as a whole from its heading; a duel's untitled run leaves simulating to each row. `bare` drops the outer frame for a
 * list that sits inside a card, and `actions` adds anything a row offers first, such as playing that opponent.
 */
/** What a revealed entry plays: its faction's mark, the list and its points, or why there is none to show. */
export function SealedListLine({
  entry,
  faction,
  className,
  view,
}: {
  entry: RevealedEntry
  faction: FactionPresentation | undefined
  className?: string
  /** Makes the list's name the way into the roster, where a row has no room for a separate button. */
  view?: { token: string; eventToken: string; label: string }
}) {
  const army = entry.army
  return (
    <span className={`flex min-w-0 items-center gap-1.5 text-dim ${className ?? ''}`}>
      {army ? (
        <>
          {/* The mark stands in for the faction's name, so the line keeps room for the list and its points. */}
          {faction ? (
            <span title={faction.displayName} className="inline-flex shrink-0">
              <FactionMark faction={faction} size="sm" />
              <span className="sr-only">{faction.displayName}</span>
            </span>
          ) : null}
          <span className="min-w-0 break-words">
            {view ? (
              <Link
                to="/rosters/$id"
                params={{ id: entry.userId }}
                search={{ sealedEvent: view.token, event: view.eventToken }}
                aria-label={`View ${view.label}’s roster, ${army.name}`}
                className="text-info underline underline-offset-2 hover:text-bone"
              >
                {army.name}
              </Link>
            ) : (
              <span className="text-bone/85">{army.name}</span>
            )}
            {army.limit == null ? null : ` · ${army.points}/${army.limit}`}
          </span>
        </>
      ) : entry.submitted ? (
        'This roster can’t be shown.'
      ) : (
        'No roster yet. The organizer unsealed it for a replacement.'
      )}
    </span>
  )
}

/** The faction a revealed entry plays; the server names a sealed army even when today's catalogue index no longer lists its catalogue. */
export function useRevealedFaction() {
  const { data: factions } = useQuery(factionIndexQuery())
  return (entry: RevealedEntry) => entry.armyFaction ?? (entry.army?.catalogueId ? factionFor(factions, entry.army.catalogueId) : undefined)
}

export function RevealedLists({
  token,
  eventToken,
  groups,
  viewerId,
  label,
  onSimulate,
  canUnseal = false,
  dropBy = null,
  sample = false,
  bare = false,
  actions,
}: {
  token: string
  eventToken: string
  groups: readonly ArmyGroup[]
  viewerId: string | null
  label: (entry: SealedEventEntryView) => string
  onSimulate: ((userId: string) => void) | null
  /** The organizer's: sends a revealed roster back to its player to seal a replacement. */
  canUnseal?: boolean
  /** In Swiss rounds, who the viewer may take out of later rounds: anyone as an organizer, or only themselves. */
  dropBy?: 'organizer' | 'player' | null
  sample?: boolean
  bare?: boolean
  actions?: (entry: RevealedEntry) => ReactNode
}) {
  const factionOf = useRevealedFaction()
  const row = (entry: RevealedEntry, alone: boolean) => {
    const army = entry.army
    const named = label(entry)
    const faction = factionOf(entry)
    const droppable = !sample && !entry.dropped && (dropBy === 'organizer' || (dropBy === 'player' && entry.userId === viewerId))
    return (
      <li key={entry.userId} data-army={entry.name} className="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
        <PlayerAvatar name={entry.name} image={entry.image} className="size-8 text-2xs" />
        <span className="min-w-0 flex-1 basis-24">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span
              className="truncate text-[0.9375rem] leading-tight font-bold"
              style={nameColour({ id: entry.userId, colour: entry.colour })}
            >
              {named}
            </span>
            {entry.userId === viewerId ? <span className="eyebrow shrink-0 text-parchment">You</span> : null}
            {entry.dropped ? <span className={`${OUTLINE_TAG} border-edge text-dim`}>Dropped</span> : null}
          </span>
          <SealedListLine entry={entry} faction={faction} className="mt-0.5 text-2xs" />
        </span>
        <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">
          {actions?.(entry)}
          {droppable ? (
            <DropEntrant token={token} eventToken={eventToken} userId={entry.userId} label={named} self={entry.userId === viewerId} />
          ) : null}
          {army && canUnseal ? <UnsealRoster token={token} eventToken={eventToken} userId={entry.userId} label={named} /> : null}
          {army && onSimulate && alone && entry.userId !== viewerId ? (
            <SimulateButton label={named} onClick={() => onSimulate(entry.userId)} />
          ) : null}
          {army && !sample ? <ViewRosterButton token={token} eventToken={eventToken} userId={entry.userId} label={named} /> : null}
        </span>
      </li>
    )
  }
  return (
    <div
      className={`grid grid-cols-1 gap-px bg-edge ${groups.length > 1 ? 'sm:grid-cols-2' : ''} ${bare ? 'border-t border-edge' : 'border-y border-edge'}`}
    >
      {groups.map((group) => {
        const opponent = group.entries.find((entry) => entry.army)
        return (
          <section key={group.key} data-group={group.key} aria-label={group.title} className={`min-w-0 ${bare ? 'bg-panel' : 'bg-void'}`}>
            {group.title ? (
              <div className="flex min-h-8 items-center gap-2 pt-2 pr-2 pl-3">
                <div className="min-w-0 flex-1">
                  <h3 className="eyebrow text-dim">{group.title}</h3>
                  {group.detail ? <p className="text-xs text-faint">{group.detail}</p> : null}
                </div>
                {/* A team tournament's team is several armies that never fight as one, so only each army can be simulated. */}
                {onSimulate && opponent && !group.squadId && !group.entries.some((entry) => entry.userId === viewerId) ? (
                  <SimulateButton label={group.title} onClick={() => onSimulate(opponent.userId)} />
                ) : null}
              </div>
            ) : null}
            <ul className="divide-y divide-edge">{group.entries.map((entry) => row(entry, !group.title))}</ul>
          </section>
        )
      })}
    </div>
  )
}
