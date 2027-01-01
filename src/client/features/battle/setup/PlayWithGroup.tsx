import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Swords } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { BattleView } from '../../../../core/battleView'
import { chunks } from '../../../../core/collections'
import { HOME_GROUPS_SHOWN } from '../../../../core/group'
import { AvatarStack } from '../../../components/AvatarStack'
import { Problem } from '../../../components/Problem'
import { SeatRows, seatOption } from '../../../components/Seats'
import { SectionHeading } from '../../../components/SectionHeading'
import { seatGroup } from '../../../functions'
import { disambiguatedPlayerLabels } from '../../../playerLabels'
import { battleGroupsQuery, groupsQuery, homeGroupsQuery, type QueryData } from '../../../queries'
import type { Seat } from '../../../seats'
import { NewGroupButton } from '../../friends/PickFriends'

type Summary = QueryData<typeof homeGroupsQuery>[number]
type SharedGroup = { token: string; name: string; others: Summary['members'] }

/** The reader's groups that everyone already at the table is in, as the battle counts for one only then. */
function useSharedGroups(view: BattleView): SharedGroup[] {
  const { data: groups = [] } = useQuery(groupsQuery())
  const mine = groups.filter((group) => group.ownMember?.status === 'accepted')
  const summaries = useQueries({
    queries: chunks(
      mine.map((group) => group.token),
      HOME_GROUPS_SHOWN,
    ).map(homeGroupsQuery),
  })
  const membersOf = new Map(summaries.flatMap(({ data }) => data ?? []).map((summary) => [summary.token, summary.members]))
  const seated = view.players.map((player) => player.id)
  return mine
    .toSorted((one, other) => (other.lastBattleAt ?? other.createdAt) - (one.lastBattleAt ?? one.createdAt))
    .flatMap(({ token, name }) => {
      const members = membersOf.get(token)
      if (!members || seated.some((id) => !members.some((member) => member.id === id))) return []
      return [{ token, name, others: members.filter((member) => !seated.includes(member.id)) }]
    })
}

/** Lists the reader's groups above the other ways to add someone, or under them while there are none to pick, then who from the one picked takes each open place. */
export function PlayWithGroup({
  view,
  open,
  picked,
  onPick,
  onSeated,
  onFull,
  children,
}: {
  view: BattleView
  /** Open places on each side. */
  open: readonly number[]
  picked: string | null
  onPick: (token: string | null) => void
  onSeated: () => Promise<unknown>
  /** Every place is taken, which leaves nothing more to choose. */
  onFull: () => void
  /** Shown with the list, which also comes back when the group picked can no longer take the open places. */
  children?: ReactNode
}) {
  const groups = useSharedGroups(view)
  const group = groups.find((candidate) => candidate.token === picked)
  if (group)
    return (
      <GroupSeats key={group.token} view={view} open={open} group={group} onBack={() => onPick(null)} onSeated={onSeated} onFull={onFull} />
    )
  return (
    <>
      {groups.length ? null : children}
      <section>
        <SectionHeading title="Groups" action={<NewGroupButton variant="ghost" onCreated={onPick} />} />
        {groups.length ? (
          <ul className="phone-bleed divide-y divide-edge border-y border-edge">
            {groups.map((candidate) => (
              <li key={candidate.token}>
                <button
                  type="button"
                  className="flex min-h-14 w-full items-center gap-3 bleed-px-0 py-2 text-left hover:bg-raised"
                  onClick={() => onPick(candidate.token)}
                >
                  <AvatarStack people={candidate.others.length ? candidate.others : [{ id: candidate.token, name: candidate.name }]} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-bone">{candidate.name}</span>
                    <span className="block truncate text-xs text-dim">
                      {candidate.others.map((member) => member.name).join(', ') || 'Nobody else is here yet'}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-parchment" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-dim">Play with the same people often? Group them, and your battles together keep their own score.</p>
        )}
      </section>
      {groups.length ? children : null}
    </>
  )
}

const ORDINALS = ['First', 'Second', 'Third']

function openSeats(open: readonly number[], viewerSide: number): Seat[] {
  return [1 - viewerSide, viewerSide].flatMap((side) => {
    const count = open[side] ?? 0
    const name = side === viewerSide ? 'ally' : 'opponent'
    return Array.from({ length: count }, (_, at) => ({
      id: `${side}-${at}`,
      label: count > 1 ? `${ORDINALS[at]} ${name}` : side === viewerSide ? 'Ally' : 'Opponent',
      placeholder: 'Choose a player',
      side: side === viewerSide ? ('yours' as const) : ('theirs' as const),
      at,
    }))
  })
}

function GroupSeats({
  view,
  open,
  group,
  onBack,
  onSeated,
  onFull,
}: {
  view: BattleView
  open: readonly number[]
  group: SharedGroup
  onBack: () => void
  onSeated: () => Promise<unknown>
  /** Every place is taken, which leaves nothing more to choose. */
  onFull: () => void
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const queryClient = useQueryClient()
  const viewerSide = view.players.find((player) => player.isViewer)?.side ?? 0
  const seats = openSeats(open, viewerSide)
  // With one place to fill it starts on the first of them, as most groups have only a few. Places are named by where they come among
  // the open ones, so a choice can outlast its player taking a seat, and counts only while they are still to be seated.
  const seatedIn = (seat: Seat) =>
    group.others.find((member) => member.id === chosen[seat.id])?.id ?? (seats.length === 1 ? (group.others[0]?.id ?? null) : null)
  const labels = disambiguatedPlayerLabels(group.others)
  const filled = seats.flatMap((seat) => {
    const userId = seatedIn(seat)
    return userId ? [{ userId, side: (seat.side === 'yours' ? viewerSide : 1 - viewerSide) as 0 | 1 }] : []
  })
  const seat = useMutation({
    mutationFn: () => seatGroup({ data: { token: view.token, groupToken: group.token, seats: filled } }),
    // A refusal usually means the table has changed too.
    onSettled: () => Promise.all([onSeated(), queryClient.invalidateQueries({ queryKey: battleGroupsQuery(view.token).queryKey })]),
    onSuccess: () => {
      if (filled.length === seats.length) onFull()
    },
  })
  return (
    <section data-group-seats className="space-y-4">
      <div className="flex min-w-0 items-center gap-2">
        <Button size="icon-sm" variant="ghost" aria-label="Back to your friends and groups" disabled={seat.isPending} onClick={onBack}>
          <ArrowLeft />
        </Button>
        <h3 className="min-w-0 truncate text-xl">{group.name}</h3>
      </div>
      {group.others.length ? (
        <>
          <SeatRows
            idPrefix="setup-group"
            seats={seats}
            seatedIn={seatedIn}
            groupsFor={(_, taken) => [
              {
                label: group.name,
                items: group.others
                  .filter((member) => !taken.has(member.id))
                  .map((member) => seatOption({ id: member.id, name: member.name, image: member.image ?? null }, labels)),
              },
            ]}
            onPick={(place, id) => setChosen((current) => ({ ...current, [place.id]: id }))}
          />
          <Button className="h-11 w-full" disabled={seat.isPending || !filled.length} onClick={() => seat.mutate()}>
            <Swords /> {seat.isPending ? 'Adding…' : filled.length > 1 ? 'Add them' : 'Add to the battle'}
          </Button>
          <p className="text-xs text-dim">They’re in straight away and get a notification. The battle counts towards this group’s score.</p>
        </>
      ) : (
        <p className="text-sm text-dim">Nobody else from this group can join. Add people to it, or pick someone else.</p>
      )}
      {seat.error ? <Problem error={seat.error} /> : null}
    </section>
  )
}
