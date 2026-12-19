import { Button } from '@/components/ui/button'
import type { BattleView } from '../../../../core/battleView'
import type { Side } from '../../../sides'
import type { SendCommand } from '../useCommand'
import type { MissionDetails } from '../MissionCards'
import type { Twist } from '../MissionTwist'
import { SetupSidePanel, useDispositionNames } from './chrome'
import { SideDispositionChoice } from './SideDispositionChoice'
import { TwistChoice } from './TwistChoice'
import type { DispositionWait } from './answers'
import type { Configure } from './sections'
import { Prep } from './Prep'

/**
 * Each side's primary for its matchup, the disposition it plays, and the pack's twist; or, on a pack that gives primaries
 * by Detachment, as Combat Patrol, the primary each side picks.
 */
export function MissionStep({
  patrol,
  sides,
  send,
  configure,
  busy,
  twists,
  twistId,
  twistPrimaryId,
  twistPrimaries,
  sharedPrimaryOwed,
  dispositionWait,
  primaryCardFor,
  onRead,
}: {
  /** Set when the battle plays a pack whose sides pick their primaries; the picker writes each side's prep. */
  patrol?: { view: BattleView; pending: boolean }
  sides: Side[]
  send: SendCommand
  configure: Configure
  busy: boolean
  twists: readonly Twist[]
  twistId: string | null
  twistPrimaryId: string | null
  twistPrimaries: boolean
  /** The twist gives both sides one primary the table has not chosen yet. */
  sharedPrimaryOwed: boolean
  /** A primary is listed against the opponent's Force Disposition, so neither side has one until both choose. */
  dispositionWait: (side: Side) => DispositionWait
  primaryCardFor: (missionId: string) => MissionDetails['card'] | undefined
  onRead: (details: MissionDetails) => void
}) {
  const nameDisposition = useDispositionNames()
  return (
    <>
      <div className="grid items-start gap-6 md:grid-cols-2">
        {sides.map((side) => {
          const card = side.mission ? primaryCardFor(side.mission.id) : undefined
          const wait = dispositionWait(side)
          if (patrol)
            return (
              <SetupSidePanel key={side.index} side={side} className="space-y-3">
                {side.mission ? (
                  <PrimaryName mission={side.mission} card={card} onRead={onRead} />
                ) : (
                  <p className="py-1 text-sm font-medium text-bone">Pick this side’s primary.</p>
                )}
                <Prep view={patrol.view} side={side} send={send} pending={patrol.pending} picking />
                {/* The primary does not hang on it, so only a list that offers two is asked, as begin-battle asks it. */}
                {side.dispositionChoices.length > 1 ? (
                  <SideDispositionChoice side={side} nameDisposition={nameDisposition} send={send} />
                ) : null}
              </SetupSidePanel>
            )
          return (
            <SetupSidePanel key={side.index} side={side} className="space-y-3">
              {wait === 'choose' ? (
                <p className="py-1 text-sm font-medium text-bone">Choose a Force Disposition to set the primary.</p>
              ) : wait === 'waiting' ? (
                <p className="py-1 text-sm text-dim">Waiting for the other side’s Force Disposition.</p>
              ) : sharedPrimaryOwed ? (
                <p className="py-2 text-sm text-dim">Primary not chosen yet.</p>
              ) : side.mission ? (
                <PrimaryName mission={side.mission} card={card} onRead={onRead} />
              ) : (
                <p className="py-2 text-sm text-dim">No mission for this matchup.</p>
              )}
              <SideDispositionChoice side={side} nameDisposition={nameDisposition} send={send} />
            </SetupSidePanel>
          )
        })}
      </div>
      {twists.length ? (
        <TwistChoice
          twists={twists}
          chosenId={twistId}
          primaryId={twistPrimaryId}
          twistPrimaries={twistPrimaries}
          disabled={busy}
          primaryName={(id) => primaryCardFor(id)?.name}
          onChoose={(chosen) => configure({ twistId: chosen, twistPrimaryId: null })}
          onChoosePrimary={(id) => configure({ twistPrimaryId: id })}
        />
      ) : null}
    </>
  )
}

function PrimaryName({
  mission,
  card,
  onRead,
}: {
  mission: { name: string }
  card: MissionDetails['card'] | undefined
  onRead: (details: MissionDetails) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="min-w-0 text-xl break-words">{mission.name}</h3>
      {card ? (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Read card for ${mission.name}`}
          onClick={() => onRead({ name: mission.name, card, type: 'Primary mission' })}
        >
          Read card
        </Button>
      ) : null}
    </div>
  )
}
