import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { SealedEventArmy, SealedEventEntryView } from '../../../core/sealedEvent'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { factionFor } from '../../factions'
import { factionIndexQuery } from '../../queries'
import { SimulateButton, ViewRosterButton } from './SealedEventEntrants'
import { nameColour } from '../../playerName'

/** A duel's one group is untitled. */
export type ArmyGroup = { key: string; title?: string; detail?: string; entries: RevealedEntry[] }

export type RevealedEntry = SealedEventEntryView & {
  army: SealedEventArmy | null
  armyFaction: FactionPresentation | null
  sealedAt: number | null
}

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
        'No roster yet. Someone in the group unsealed it for a replacement.'
      )}
    </span>
  )
}

/** The server names a sealed army even when today's catalogue index no longer lists its catalogue. */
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
  actions,
}: {
  token: string
  eventToken: string
  groups: readonly ArmyGroup[]
  viewerId: string | null
  label: (entry: SealedEventEntryView) => string
  /** Offered only to a reader with a sealed roster of their own to set against another. */
  onSimulate: ((userId: string) => void) | null
  actions: (entry: RevealedEntry) => ReactNode
}) {
  const factionOf = useRevealedFaction()
  const row = (entry: RevealedEntry, alone: boolean) => {
    const army = entry.army
    const named = label(entry)
    const faction = factionOf(entry)
    return (
      <li
        key={entry.userId}
        data-army={entry.name}
        className="flex min-h-14 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 bleed-px-3 py-2"
      >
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
          </span>
          <SealedListLine entry={entry} faction={faction} className="mt-0.5 text-2xs" />
        </span>
        <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">
          {actions(entry)}
          {army && onSimulate && alone && entry.userId !== viewerId ? (
            <SimulateButton label={named} onClick={() => onSimulate(entry.userId)} />
          ) : null}
          {army ? <ViewRosterButton token={token} eventToken={eventToken} userId={entry.userId} label={named} /> : null}
        </span>
      </li>
    )
  }
  return (
    <div className={`grid grid-cols-1 gap-px border-t border-edge bg-edge ${groups.length > 1 ? 'sm:grid-cols-2' : ''}`}>
      {groups.map((group) => {
        const opponent = group.entries.find((entry) => entry.army)
        return (
          <section key={group.key} data-group={group.key} aria-label={group.title} className="min-w-0 bg-void">
            {group.title ? (
              <div className="flex min-h-8 items-center gap-2 pt-2 pr-[max(--spacing(2),var(--phone-bleed,0px))] pl-[max(--spacing(3),var(--phone-bleed,0px))]">
                <div className="min-w-0 flex-1">
                  <h3 className="eyebrow text-dim">{group.title}</h3>
                  {group.detail ? <p className="text-xs text-faint">{group.detail}</p> : null}
                </div>
                {onSimulate && opponent && !group.entries.some((entry) => entry.userId === viewerId) ? (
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
