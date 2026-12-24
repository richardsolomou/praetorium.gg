import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import type { BattleClock } from '../../../../core/battleClock'
import type { BattleView } from '../../../../core/battleView'
import { gameReferencesQuery, meQuery } from '../../../queries'
import { type Side, type SideMission, sides } from '../../../sides'
import { BattleCombatDialog, type BattleCombatSelection } from '../../simulator/BattleCombatDialog'
import { ArmyIdentity } from '../ArmyIdentity'
import { ArmyRoster } from '../ArmyRoster'
import { tint } from '../battleTints'
import { MapCard } from '../MapCard'
import { PrimaryMission } from '../MissionCards'
import { missionCardsByKey } from '../missionDeck'
import { PlayerName } from '../PlayerName'
import { Scoreboard } from '../Scoreboard'
import { SpectatorInvite } from '../SpectatorInvite'
import { useSpectated } from '../Spectator'
import type { SendCommand } from '../useCommand'
import { ArmySetup, EmptySide, OpenPlaces, SideFooter } from './ArmySetup'
import { SetupChecklist } from './Checklist'
import { useBattleSetup } from './useBattleSetup'

const ignoreCommand: SendCommand = () => {}

/** A battle still being set up, for a reader with no seat: the players' own page, with their answers and none of the controls. */
export function SpectatedSetup({
  view,
  clock,
  missions,
}: {
  view: BattleView
  clock: BattleClock
  missions: { side: number; mission: SideMission | null }[]
}) {
  const table = useMemo(() => sides(view, missions), [missions, view])
  const setup = useBattleSetup({ view, table })
  const { data: me } = useQuery(meQuery())
  const { data: references } = useQuery(gameReferencesQuery())
  const cardsByKey = useMemo(() => missionCardsByKey(references), [references])
  const [combatSelection, setCombatSelection] = useState<BattleCombatSelection | null>(null)
  useSpectated(view, table)
  const card = (side: Side) => (
    <section
      key={side.index}
      data-panel="player"
      data-side={side.index}
      className={cn(
        'phone-bleed min-w-0 space-y-5 border-t-2 bleed-px-0 pt-3 lg:row-start-1',
        tint(side.index).edge,
        side.index ? 'lg:col-start-3' : 'lg:col-start-1',
      )}
    >
      <div className="space-y-3">
        {side.armies.map((army) => (
          <div key={army.playerId} className="min-w-0">
            <h2 className={`flex min-w-0 items-baseline gap-2 font-display text-xl leading-tight font-bold ${tint(side.index).text}`}>
              <PlayerName army={army} />
            </h2>
            <ArmyIdentity army={army} className="mt-0.5" />
            <ArmySetup setup={setup} side={side} army={army} />
            <ArmyRoster
              token={view.token}
              battle={view}
              onSimulate={setCombatSelection}
              army={army}
              finished={false}
              side={side}
              actionable={false}
              pending={false}
              send={ignoreCommand}
            />
          </div>
        ))}
      </div>
      <OpenPlaces setup={setup} side={side.index} />
      <SideFooter setup={setup} side={side.index} />
      {view.settings.missionPackId === null ? null : (
        <PrimaryMission
          view={view}
          side={side}
          pending={false}
          send={ignoreCommand}
          referenceFor={(key) => cardsByKey.get(key)}
          guides={{ primary: side.mission?.gameCap ?? view.guides.primary, secondary: view.guides.secondary }}
          compact
        />
      )}
    </section>
  )
  return (
    // Its phone gutter is named, so the sides' rules can run out over it to the screen's edges.
    <main className="w-full space-y-3 px-3 pb-28 [--gutter:--spacing(3)]">
      {combatSelection ? <BattleCombatDialog view={view} selection={combatSelection} onClose={() => setCombatSelection(null)} /> : null}
      <Scoreboard view={view} clock={clock} sides={table} />
      <div className="mx-auto grid max-w-7xl items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,22rem)_minmax(0,1fr)]">
        {[0, 1].map((index) => {
          const side = table.find((candidate) => candidate.index === index)
          return side ? (
            card(side)
          ) : (
            <EmptySide key={index} setup={setup} side={index} className={`lg:row-start-1 ${index ? 'lg:col-start-3' : 'lg:col-start-1'}`} />
          )
        })}
        <section className="min-w-0 space-y-5 lg:col-start-2 lg:row-start-1">
          {view.sealedEventToken ? (
            <Link
              to="/tournaments/$token"
              params={{ token: view.sealedEventToken }}
              search={view.eventToken ? { event: view.eventToken } : {}}
              className="inline-flex shrink-0 items-center gap-1 text-xs text-info hover:text-bone"
            >
              <ArrowLeft className="size-3.5" /> Event
            </Link>
          ) : null}
          <p className="text-sm text-dim">
            The players are still setting up. Their choices show here, and the battle opens on this page once they start.
            {me ? null : (
              <>
                {' '}
                <Link to="/sign-in" search={{ next: `/battles/${view.token}` }} rel="nofollow" className="text-info hover:text-bone">
                  Sign in to play
                </Link>
              </>
            )}
          </p>
          {view.referee ? <p className="text-sm text-dim">Refereed by {view.referee.name}</p> : null}
          <SetupChecklist setup={setup} />
          <MapCard view={view} />
          <SpectatorInvite view={view} className="phone-bleed border-t border-edge bleed-px-0 pt-3" />
        </section>
      </div>
    </main>
  )
}
