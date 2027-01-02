import { SectionHeading } from '../../components/SectionHeading'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { ChevronRight, X } from 'lucide-react'
import { posthog } from 'posthog-js'
import { decodeSimulatorState, type SimulatorState } from '../../../contracts/simulatorState'
import { FactionMark } from '../../components/FactionMark'
import { factionIndexQuery } from '../../queries'
import { useMatchupHistory } from './matchupHistory'
import { OwnerAvatars, type RosterOwner, useRosterOwners } from './rosterOwners'

/** Matchups to open instead of choosing units: the player's recent ones and the example. */
export function StartingMatchups({
  example,
  loading,
  onOpen,
  onExample,
}: {
  example: SimulatorState | null
  loading: boolean
  onOpen: (shared: string) => void
  onExample: () => void
}) {
  const { recent, forget } = useMatchupHistory()
  const ownerOf = useRosterOwners()
  const { data: index } = useQuery({ ...factionIndexQuery(), enabled: recent.length > 0 || Boolean(example) })
  const mark = (catalogueId: string | undefined) => {
    if (!catalogueId) return null
    const faction = index?.factions.find((candidate) => candidate.id === catalogueId)
    return (
      <FactionMark
        faction={{ slug: faction?.slug ?? catalogueId, displayName: faction?.displayName ?? '', icon: faction?.icon ?? null }}
        size="sm"
      />
    )
  }
  return (
    <div className="grid gap-x-6 gap-y-6 @2xl/simulator:grid-cols-2">
      {recent.length ? (
        <section aria-label="Recent simulations" className="min-w-0">
          <SectionHeading title="Recent simulations" count={recent.length} className="mb-1" />
          <ul className="phone-bleed border-b border-edge">
            {recent.map((entry) => {
              const [attacker, defender] = decodeSimulatorState(entry.shared)?.sides ?? []
              return (
                <li key={entry.shared} className="flex items-center border-t border-edge transition-colors hover:bg-raised">
                  <Link
                    to="/simulator"
                    search={{ s: entry.shared }}
                    aria-label={`${entry.attacker} vs ${entry.defender}`}
                    className="min-w-0 flex-1 bleed-px-1 py-2.5"
                    onClick={(event) => {
                      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                      // `surface` stays on the event so earlier insights that split by it still read.
                      posthog.capture('combat_simulator_recent_opened', { surface: 'simulator' })
                      event.preventDefault()
                      onOpen(entry.shared)
                    }}
                  >
                    <Pairing
                      attacker={{ name: entry.attacker, mark: mark(attacker?.catalogueId), owner: ownerOf(attacker?.roster) }}
                      defender={{ name: entry.defender, mark: mark(defender?.catalogueId), owner: ownerOf(defender?.roster) }}
                    />
                  </Link>
                  <button
                    type="button"
                    className="grid size-11 shrink-0 place-items-center text-faint outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={`Remove ${entry.attacker} vs ${entry.defender}`}
                    onClick={() => forget(entry.shared)}
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      <section aria-label="Example" className="min-w-0">
        <SectionHeading title="Example" className="mb-1" />
        {example || loading ? (
          <div className="phone-bleed border-y border-edge">
            <button
              type="button"
              disabled={!example}
              onClick={onExample}
              className="flex w-full items-center gap-2 bleed-px-1 py-2.5 text-left outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-bone">Try an example</span>
                <span aria-hidden className="mt-1 block">
                  <Pairing
                    attacker={{ name: 'Intercessor Squad, Captain, Lieutenant', mark: mark(example?.sides[0]?.catalogueId) }}
                    defender={{ name: 'Lychguard, Overlord', mark: mark(example?.sides[1]?.catalogueId) }}
                  />
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-dim" aria-hidden />
            </button>
          </div>
        ) : (
          <p className="text-sm text-dim">Example unavailable. Choose your own units.</p>
        )}
      </section>
    </div>
  )
}

type Side = { name: string; mark: ReactNode; owner?: RosterOwner }

function Pairing({ attacker, defender }: { attacker: Side; defender: Side }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <PairingSide {...attacker} className="text-bone" />
      <span className="text-faint">vs</span>
      <PairingSide {...defender} className="text-dim" />
    </span>
  )
}

function PairingSide({ name, mark, owner, className }: Side & { className: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`} title={name}>
      {mark}
      <span className="truncate">{name}</span>
      {owner ? (
        <span title={owner.name}>
          <OwnerAvatars owners={[owner]} />
        </span>
      ) : null}
    </span>
  )
}
