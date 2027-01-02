import { memo } from 'react'
import { EllipsisVertical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { type CpRule, cpGainTermsWords } from '../../../core/abilityCp'
import { MAX_EXEMPT_CP } from '../../../core/battle'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, MenuSection } from '../../components/Menu'
import { cn } from '@/lib/utils'
import type { SendCommand } from './useCommand'
import type { BattleView } from '../../../core/battleView'
import type { Side } from '../../sides'
import { PlayerName } from './PlayerName'
import { PlayerRatingChange } from './PlayerRatingChange'
import { ArmyIdentity } from './ArmyIdentity'
import type { BattleCombatSelection } from '../simulator/BattleCombatDialog'
import { ArmyRoster } from './ArmyRoster'
import { PrimaryMission, type ReferenceCard, SecondaryMissions, type StratagemText } from './MissionCards'
import { Stratagems } from './Stratagems'
import { tint } from './battleTints'
import { ManualScore } from './ManualScore'
import { PANEL_BAND } from './panelBand'
import { PhaseReminders } from './PhaseReminders'
import { ArmyChoiceUses } from './ArmyChoiceUses'
import { ArmySetup, OpenPlaces, SeatLine, SideFooter } from './setup/ArmySetup'
import { useSetup } from './setup/useBattleSetup'

/**
 * What a side's panel reads of the battle besides the side itself, so a command that changes none of it redraws only
 * the side it is about.
 */
export type PanelView = Pick<
  BattleView,
  'token' | 'status' | 'settings' | 'round' | 'rounds' | 'phase' | 'activePlayerId' | 'firstPlayerId' | 'resumePlayerId'
> & { players: Pick<BattleView['players'][number], 'id' | 'side'>[] }

export const panelView = ({
  token,
  status,
  settings,
  round,
  rounds,
  phase,
  activePlayerId,
  firstPlayerId,
  resumePlayerId,
  players,
}: BattleView): PanelView => ({
  token,
  status,
  settings,
  round,
  rounds,
  phase,
  activePlayerId,
  firstPlayerId,
  ...(resumePlayerId === undefined ? {} : { resumePlayerId }),
  players: players.map(({ id, side }) => ({ id, side })),
})

type Props = {
  view: PanelView
  /** The whole battle, only while one of the side's cards has a choice to make. */
  choosing?: BattleView | undefined
  side: Side
  onSimulate: (selection: BattleCombatSelection) => void
  coreKeys: ReadonlySet<string>
  pending: boolean
  /** A parked prompt, which holds controls that otherwise stay usable while a write is in flight. */
  blocked: boolean
  send: SendCommand
  referenceFor: (key: string) => ReferenceCard | undefined
  writtenFor: (side: Side, key: string) => StratagemText | undefined
  /** The ceilings this mission actually plays to, which the pack can lower. */
  guides: { primary: number; secondary: number }
  onRecordMissed?: (side: Side, stratagemKey: string) => void
  className?: string
}

/**
 * Memoized: every prop keeps its identity while the battle stands still, so a dialog opening in the centre
 * column does not redraw both armies.
 */
export const SidePanel = memo(function SidePanel({
  view,
  choosing,
  side,
  onSimulate,
  coreKeys,
  pending,
  blocked,
  send,
  referenceFor,
  writtenFor,
  guides,
  onRecordMissed,
  className = '',
}: Props) {
  const held = pending || blocked
  const colours = tint(side.index)
  // What the units show of their side, apart from the scores and points that most commands change.
  const seat = { index: side.index, isViewer: side.isViewer, warlord: side.warlord }
  const setup = useSetup()
  const settingUp = view.status === 'setup'
  // A part shows once the battle knows it, so an army still to come leaves no empty cards behind it.
  const missionsKnown = !settingUp || (Boolean(side.primaryCard) && view.settings.missionPackId !== null)
  const cards = {
    view,
    choosing,
    side,
    pending: held,
    send,
    referenceFor,
    guides,
    compact: !side.played || settingUp,
  }
  const commandPoints = (
    <div className={PANEL_BAND}>
      <h3>{side.stratagems.length ? 'Stratagems' : 'Command points'}</h3>
      <p className="mr-auto flex items-baseline gap-1 text-dim">
        <span key={side.cp} data-stat="cp" className={`figure animate-figure text-xl leading-none ${colours.score}`}>
          {side.cp}
        </span>
        <span className="text-xs">CP</span>
      </p>
      {side.played && !settingUp ? (
        <GainCp
          side={side}
          pending={held}
          send={send}
          className="h-8 border-parchment/40 px-2.5 text-xs text-parchment hover:bg-parchment/10"
        />
      ) : null}
    </div>
  )
  const stratagems = side.stratagems.length ? (
    <div data-stratagems className="min-w-0 space-y-2">
      {commandPoints}
      {/* None can be used before the first turn, so setup shows only where they will be. */}
      {settingUp ? null : (
        <Stratagems
          side={side}
          phase={view.phase}
          coreKeys={coreKeys}
          pending={held}
          send={send}
          showUnplayable={side.played}
          writtenFor={(key) => writtenFor(side, key)}
          onRecordMissed={onRecordMissed && ((key) => onRecordMissed(side, key))}
        />
      )}
    </div>
  ) : null
  const choiceUses =
    view.status === 'setup'
      ? null
      : side.armies.map((army) => (
          <ArmyChoiceUses
            key={army.playerId}
            army={army}
            token={view.token}
            battle={view}
            actionable={army.played && view.status === 'playing'}
            pending={held}
            send={send}
            named={side.armies.length > 1}
          />
        ))
  const reminders = <PhaseReminders view={view} side={side} />
  return (
    <section
      data-onboarding={side.isViewer ? 'battle-live-side' : undefined}
      data-panel="player"
      data-side={side.index}
      className={cn('phone-bleed min-w-0 space-y-5 border-t-2 bleed-px-0 pt-3', colours.edge, className)}
    >
      <div className="space-y-2">
        {side.armies.map((army) => (
          <div key={army.playerId} className="min-w-0">
            <h2 className={`flex min-w-0 items-baseline gap-2 font-display text-xl leading-tight font-bold ${colours.text}`}>
              <PlayerName army={army} />
              <PlayerRatingChange view={view} playerId={army.playerId} />
            </h2>
            {setup?.settingUp ? <SeatLine setup={setup} side={side} army={army} /> : null}
            <ArmyIdentity army={army} className="mt-0.5" />
            {settingUp && setup ? null : (
              <ArmyRoster
                token={view.token}
                battle={view}
                onSimulate={onSimulate}
                army={army}
                finished={view.status === 'finished'}
                side={seat}
                actionable
                pending={pending}
                blocked={blocked}
                send={send}
                choiceRound={view.status === 'playing' ? view.round : 0}
              />
            )}
            {setup ? <ArmySetup setup={setup} side={side} army={army} /> : null}
          </div>
        ))}
      </div>
      {setup ? (
        <>
          <OpenPlaces setup={setup} side={side.index} />
          <SideFooter setup={setup} side={side.index} />
        </>
      ) : null}

      {!missionsKnown ? null : view.settings.manual ? (
        <>
          <ManualScore side={side} actionable pending={held} send={send} />
          {reminders}
          {choiceUses}
        </>
      ) : (
        <>
          {stratagems ? null : commandPoints}
          {/* Across the whole panel, or its five round columns get squeezed into half of it. */}
          <PrimaryMission {...cards} />
          {/* Split by the panel's own width: beside two other columns a wide window still leaves it too narrow for two. */}
          <div className="@container">
            <div className={cn('grid gap-x-6 gap-y-5', stratagems && '@xl:grid-cols-2 @xl:items-start')}>
              <div data-missions className="min-w-0 space-y-3">
                <SecondaryMissions {...cards} />
              </div>
              <div className="min-w-0 space-y-5">
                {stratagems}
                {reminders}
                {choiceUses}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  )
})

/**
 * The gains a rule exempts from the one-a-round limit stay open once the round's CP is gained; one the
 * battle can't track, or that a roll or choice decides, is claimed so the report credits it.
 */
export function GainCp({ side, pending, send, className }: Pick<Props, 'side' | 'pending' | 'send'> & { className?: string }) {
  const exempt = EXEMPT_CP_STEPS.map((delta) => (
    <DropdownMenuItem
      key={delta}
      disabled={pending}
      onClick={() => send({ kind: 'adjust-cp', delta, exempt: true, playerId: side.captain.id })}
    >
      Gain {delta} CP
    </DropdownMenuItem>
  ))
  const events = side.eventCpGains
  const claims = side.claimCpGains
  const exemptClaims = side.exemptCpGains
  const named = events.length > 0 || claims.length > 0 || exemptClaims.length > 0
  // Two rules can share a name (`mergedClaims`), so a row is its record's, else its name's, as a list frozen before records.
  const claim = ({ ability: name, rule }: CpRule, field: 'ability' | 'claim', hint?: string, terms?: string) => (
    <DropdownMenuItem
      key={rule ?? name}
      disabled={pending || !side.canGainCp}
      title={!side.canGainCp ? 'This side already gained its additional CP this round' : hint}
      onClick={() =>
        send({
          kind: 'adjust-cp',
          delta: 1,
          playerId: side.captain.id,
          ...(field === 'claim' ? { claim: name } : { ability: name }),
          ...(rule ? { rule } : {}),
        })
      }
    >
      <span className="min-w-0">
        Gain 1 CP from {name}
        {terms ? <span className="block text-xs text-dim">{terms}</span> : null}
      </span>
    </DropdownMenuItem>
  )
  return (
    <div className="flex shrink-0 items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-dim pointer-coarse:size-11"
              disabled={pending}
              aria-label={named ? 'Command point options' : 'Exempt command point options'}
            />
          }
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className={named ? 'w-60' : 'w-40'}>
          {named ? (
            <>
              {events.length ? (
                <MenuSection label="Detachment rules">
                  {events.map((gain) =>
                    claim(gain, 'ability', gain.conditional ? 'Only some of these events gain the CP: check the rule' : undefined),
                  )}
                </MenuSection>
              ) : null}
              {claims.length ? (
                <MenuSection label="Roll, event or choice">
                  {claims.map((gain) =>
                    claim(
                      gain,
                      'claim',
                      'Check the rule: a roll, an event or a choice decides this CP',
                      gain.terms && cpGainTermsWords(gain.terms),
                    ),
                  )}
                </MenuSection>
              ) : null}
              <MenuSection label="Exempt from the limit">
                {exemptClaims.flatMap(({ ability, rule, amounts }) =>
                  amounts.map((delta) => (
                    <DropdownMenuItem
                      key={JSON.stringify([rule, ability, delta])}
                      disabled={pending}
                      onClick={() =>
                        send({ kind: 'adjust-cp', delta, exempt: true, exemptClaim: { ability, rule }, playerId: side.captain.id })
                      }
                    >
                      <span className="min-w-0">
                        Gain {delta} CP from {ability}
                        {delta > 1 ? <span className="block text-xs text-dim">Check the rule’s condition</span> : null}
                      </span>
                    </DropdownMenuItem>
                  )),
                )}
                {exempt}
              </MenuSection>
            </>
          ) : (
            exempt
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="outline"
        size="xs"
        className={className}
        disabled={pending || !side.canGainCp}
        title={side.canGainCp ? 'Gain one additional command point' : 'This side already gained its additional CP this round'}
        aria-label={side.canGainCp ? '+1 CP' : 'Additional CP already gained this round'}
        onClick={() => send({ kind: 'adjust-cp', delta: 1, playerId: side.captain.id })}
      >
        {side.canGainCp ? '+1 CP' : 'CP gain used'}
      </Button>
    </div>
  )
}

const EXEMPT_CP_STEPS = Array.from({ length: MAX_EXEMPT_CP }, (_, index) => index + 1)
