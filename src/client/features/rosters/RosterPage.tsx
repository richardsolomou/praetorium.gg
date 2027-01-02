import { useQuery } from '@tanstack/react-query'
import { memo, useDeferredValue } from 'react'
import { fieldedRoster, fieldingPlayer } from './fieldedRoster'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'
import { SealedRoster } from './SealedRoster'
import { ListBuilder } from './ListBuilder'
import { NO_PREP } from './rosterDraft'
import { battleQuery, sealedEventRosterQuery, rosterAccessQuery } from '../../queries'
import { FullPageState } from '../../components/PageState'
import { pageSection, SectionLink } from '../../components/pageSections'

const rosters = pageSection('/rosters')

/** Memoised: the route redraws on every address change, such as the pane history a tap on a unit pushes. */
export const RosterPage = memo(function RosterPage({
  id,
  battle,
  sealedEvent,
  event,
  print,
  editable,
  snapshot,
  sealedEventSnapshot,
  requested,
}: {
  id: string
  battle?: string
  sealedEvent?: string
  event?: string
  print?: boolean
  editable: boolean
  snapshot: boolean
  sealedEventSnapshot?: boolean
  requested?: Parameters<typeof ListBuilder>[0]['requested']
}) {
  const { data: screen } = useQuery({ ...battleQuery(battle ?? ''), enabled: snapshot && Boolean(battle) })
  const { data: sealed } = useQuery({
    ...sealedEventRosterQuery(sealedEvent ?? '', event ?? '', id),
    enabled: Boolean(sealedEventSnapshot && sealedEvent),
  })
  const { data: read } = useQuery({ ...rosterAccessQuery(id), enabled: !snapshot })
  // Each save reads the roster again, which redraws the whole builder for what it already shows, so a tap goes first.
  const settled = useDeferredValue(read)
  const access = settled?.roster?.id === read?.roster?.id ? settled : read
  const roster = access?.roster
  const view = battle && screen && screen.kind !== 'unavailable' ? screen.view : undefined
  const fielded = view ? fieldedRoster(view, id) : null
  const player = view ? fieldingPlayer(view, id) : undefined

  if (sealedEventSnapshot)
    return sealed ? (
      <SealedRoster
        roster={sealed}
        address={{ token: sealedEvent ?? '', eventToken: event ?? '', userId: id }}
        print={print}
        simulatorSource={sealedEvent && event ? { sealedEvent: { token: sealedEvent, eventToken: event, userId: id } } : undefined}
      />
    ) : null
  if (snapshot && battle && view)
    return fielded && player ? (
      <BattleRosterSnapshot roster={fielded} print={print} simulatorSource={{ battle: { token: battle, playerId: player.id } }} />
    ) : null
  if (access === null)
    return (
      <FullPageState
        title={rosters.missing}
        explanation={rosters.explanation}
        action={<SectionLink section={rosters} variant="default" />}
      />
    )
  if (!roster) return null
  return (
    <main className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden">
      <ListBuilder
        key={roster.id}
        prep={roster.prep ?? NO_PREP}
        initial={roster}
        olderCopy={access.olderCopy}
        initialFaction={access.faction}
        editable={editable && !roster.locked}
        locked={editable && roster.locked}
        print={print}
        simulatorSource={access.editable ? undefined : { id: roster.id }}
        variants={access.variants}
        differences={access.differences}
        revision={access.revision}
        lentBy={access.lentBy ?? null}
        requested={requested}
      />
    </main>
  )
})
