import { Link } from '@tanstack/react-router'
import { Check, Link2, QrCode, Trash2, UserRound, UserRoundPlus, X } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { armyPointsFor, pointsBudgetOf, sharedSidePoints, type Command } from '../../../../core/battle'
import type { BattleView } from '../../../../core/battleView'
import { type Army, NO_UNITS, type Side, unitless } from '../../../sides'
import { countLabel } from '../../../text'
import { WaiverNote, rosterWaivers } from '../../../components/FormatWaivers'
import { ArmyIdentity } from '../ArmyIdentity'
import { ArmyRoster } from '../ArmyRoster'
import { tint } from '../battleTints'
import { PlayerName } from '../PlayerName'
import type { SendCommand } from '../useCommand'
import type { BattleCombatSelection } from '../../simulator/BattleCombatDialog'
import { CHOOSABLE, CHOSEN } from './chrome'
import { OUTLINE_TAG } from '../../../components/rosterSetup'
import { canChooseFor, WarlordToggle } from './ArmiesStep'

const ignoreCommand: SendCommand = () => {}
const points = (value: number) => value.toLocaleString('en')

/**
 * Who is playing whom, facing each other across the spine every step below hangs from, with each army's list and
 * what the table sets on it. A place nobody has joined yet is an empty chair, which the link fills.
 */
export function FaceOff({
  view,
  sides,
  open,
  controls,
  onSimulate,
}: {
  view: BattleView
  sides: Side[]
  /** The places on each side nobody has joined yet. */
  open: [number, number]
  /** Absent for a reader with no seat, who sees the armies without changing them. */
  controls?: {
    shared: boolean
    /** The viewer holds every place, so an open one is about to be theirs rather than someone else's to join. */
    playingAll: boolean
    busy: boolean
    send: (command: Command) => void
    onShare: () => void
    onChoose: (army: Army) => void
    /**
     * Present where a place the viewer plays may field an army from its faction and Detachments alone; `ready` once the
     * battle has a size for it, which a battle sized by its lists takes from the viewer's own.
     */
    factionOnly?: { ready: boolean; open: (army: Army) => void }
    /** Present for a side that can take another player. */
    onAddAlly: (side: number) => (() => void) | undefined
    /** Present for a side whose second place can go: an empty one, or one the viewer plays themselves. */
    onRemovePlace: (side: number) => (() => void) | undefined
    /** Present for a side whose places the viewer plays and can give back to the link before the battle starts. */
    inviteInstead: (side: number) => { label: string; run: () => void } | undefined
    /** Present for a joined player the viewer can take out before the battle starts. */
    onRemovePlayer: (playerId: string) => (() => void) | undefined
    problems: (side: number) => string | undefined
  }
  /** Lets a reader with no seat open a list in place, as they would once the battle runs. */
  onSimulate?: (selection: BattleCombatSelection) => void
}) {
  const viewerSide = sides.find((side) => side.isViewer)?.index ?? 0
  return (
    <div className="relative grid grid-cols-1 items-stretch gap-y-2 md:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1fr)]">
      {[0, 1].map((index) => {
        const side = sides.find((candidate) => candidate.index === index)
        const armies = side?.armies ?? []
        const chosen = armies.filter((army) => army.roster)
        const empty = open[index]!
        // An empty side is the opponent's until someone joins it; any other empty place is an ally's.
        const emptyName = (at: number) => (index !== viewerSide && !armies.length && at === 0 ? 'Opponent' : 'Ally')
        const shared = sharedSidePoints(view, index)
        const spent = chosen.reduce((total, army) => total + (army.roster?.built ? (army.points ?? 0) : 0), 0)
        const problem = controls?.problems(index)
        const addAlly = controls?.onAddAlly(index)
        const removePlace = controls?.onRemovePlace(index)
        const inviteInstead = controls?.inviteInstead(index)
        const factionOnly = controls?.factionOnly
        const sideNames = [...armies.map((army) => army.playerName), ...Array.from({ length: empty }, (_, at) => emptyName(at))]
        const sideLabel = sideNames.length ? `Side ${index + 1}: ${sideNames.join(' and ')}` : `Side ${index + 1}`
        return (
          <Fragment key={index}>
            {index ? (
              <span aria-hidden className="grid place-items-center py-0.5 text-sm text-faint">
                vs
              </span>
            ) : null}
            {/* A fieldset so a screen reader announces where each side starts, which matters most in 2v1 and 2v2. */}
            <fieldset
              data-face-off-side={index}
              aria-label={sideLabel}
              className={cn('flex min-w-0 flex-col gap-1.5 border-t-2 pt-3', tint(index).edge)}
            >
              {/* Each place is its own row, so a player's name sits over their own list rather than everyone's. */}
              <div className="flex flex-col divide-y divide-edge">
                {armies.map((army, at) => {
                  const removePlayer = controls?.onRemovePlayer(army.playerId)
                  const mine = controls && canChooseFor(view, army) ? controls : undefined
                  return (
                    <div key={army.playerId} className="flex min-w-0 flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
                      <p className={cn('flex items-center gap-2 text-sm font-semibold', tint(index).text)}>
                        <PlayerName
                          army={army}
                          badge={
                            army.automated && controls ? (
                              <span className={`${OUTLINE_TAG} ml-1.5 align-middle border-edge font-normal text-dim`}>Played by you</span>
                            ) : null
                          }
                        />
                        {removePlace && !empty && at === armies.length - 1 ? (
                          <RemovePlace label={`Remove ${army.playerName}’s place`} onClick={removePlace} busy={controls?.busy} />
                        ) : null}
                      </p>
                      {army.roster ? (
                        <>
                          {/* The army's own actions sit beside its name, clear of what the table sets on it. */}
                          <div className="flex items-start justify-between gap-2">
                            <span className="min-w-0 font-display text-lg leading-tight font-semibold break-words sm:text-xl">
                              {onSimulate ? (
                                army.roster.name
                              ) : (
                                /* The list as fielded, which the battle lets either side read even where the saved roster is private. */
                                <Link
                                  to="/rosters/$id"
                                  params={{ id: army.playerId }}
                                  search={{ battle: view.token }}
                                  className="underline decoration-faint decoration-2 underline-offset-4 hover:decoration-current"
                                >
                                  {army.roster.name}
                                </Link>
                              )}
                            </span>
                            {mine ? (
                              <span className="inline-flex shrink-0 items-center gap-1">
                                <Button
                                  variant="outline"
                                  size="xs"
                                  aria-label={`Change roster for ${army.playerName}`}
                                  onClick={() => mine.onChoose(army)}
                                >
                                  Change
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  disabled={mine.busy}
                                  aria-label={`Take away the roster for ${army.playerName}`}
                                  title="Take this army off the table"
                                  onClick={() => mine.send({ kind: 'detach-roster', playerId: army.playerId })}
                                >
                                  <Trash2 />
                                </Button>
                              </span>
                            ) : null}
                          </div>
                          <ArmyLine
                            view={view}
                            side={side!}
                            army={army}
                            limit={
                              shared !== null
                                ? null
                                : view.settings.teamBattle
                                  ? armyPointsFor(view, index)
                                  : army.roster.built
                                    ? pointsBudgetOf(army.roster.built)
                                    : null
                            }
                            controls={controls}
                          >
                            {onSimulate ? (
                              <ArmyRoster
                                token={view.token}
                                army={army}
                                side={side!}
                                finished={false}
                                actionable={false}
                                pending={false}
                                send={ignoreCommand}
                                onSimulate={onSimulate}
                              />
                            ) : null}
                          </ArmyLine>
                        </>
                      ) : (
                        <>
                          <span className="max-w-full font-display text-lg leading-tight font-semibold text-dim sm:text-xl">
                            No army yet
                          </span>
                          {controls && canChooseFor(view, army) ? (
                            army.automated && factionOnly ? (
                              <>
                                {/* The two ways to field this army sit side by side, wrapping on a narrow screen. */}
                                <div className="mt-1 flex flex-wrap gap-2">
                                  <Button
                                    variant="outline"
                                    className="h-auto min-h-11 flex-1 py-2 text-center whitespace-normal"
                                    aria-label={armies.length > 1 ? `Choose army for ${army.playerName}` : undefined}
                                    onClick={() => controls.onChoose(army)}
                                  >
                                    Choose army
                                  </Button>
                                  <Button
                                    variant="outline"
                                    className="h-auto min-h-11 flex-1 py-2 text-center whitespace-normal"
                                    disabled={!factionOnly.ready}
                                    onClick={() => factionOnly.open(army)}
                                  >
                                    Pick faction only
                                  </Button>
                                </div>
                                {factionOnly.ready ? null : (
                                  <span className="text-xs text-dim">Choose your army first: it sets the battle size.</span>
                                )}
                              </>
                            ) : (
                              <Button
                                variant="outline"
                                className="mt-1 h-11 self-stretch"
                                aria-label={armies.length > 1 ? `Choose army for ${army.playerName}` : undefined}
                                onClick={() => controls.onChoose(army)}
                              >
                                Choose army
                              </Button>
                            )
                          ) : null}
                        </>
                      )}
                      {removePlayer ? (
                        <Button variant="outline" size="sm" className="self-start" disabled={controls?.busy} onClick={removePlayer}>
                          Remove {army.playerName}
                        </Button>
                      ) : null}
                    </div>
                  )
                })}
                {Array.from({ length: empty }, (_, at) => (
                  <div key={`open-${at}`} className="flex min-w-0 flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      <span data-open-place className="inline-flex min-w-0 items-center gap-1.5 text-dim">
                        <span
                          aria-hidden
                          className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-runner-hi"
                        >
                          <UserRound className="size-3.5" />
                        </span>
                        {emptyName(at)}
                      </span>
                      {removePlace && at === empty - 1 ? (
                        <RemovePlace
                          label={`Remove the ${emptyName(at).toLowerCase()} place`}
                          onClick={removePlace}
                          busy={controls?.busy}
                        />
                      ) : null}
                    </p>
                    <span className="max-w-full font-display text-lg leading-tight font-semibold text-dim sm:text-xl">No army yet</span>
                    {controls && !controls.playingAll && at === 0 ? (
                      controls.shared ? (
                        <span className="text-xs text-dim">Link shared · waiting for them to join</span>
                      ) : (
                        <Button variant="outline" className="mt-1 h-11 self-stretch" disabled={controls.busy} onClick={controls.onShare}>
                          <QrCode /> Share a link
                        </Button>
                      )
                    ) : null}
                  </div>
                ))}
              </div>
              {shared !== null ? (
                <span className={cn('readout mt-3 border-t border-edge pt-2 text-xs', spent > shared ? 'text-discarded' : 'text-dim')}>
                  {points(spent)} of {points(shared)} pts shared{spent > shared ? ` · ${points(spent - shared)} over` : ''}
                </span>
              ) : null}
              {problem ? <p className="text-xs text-discarded">{problem}</p> : null}
              {/* What the side's places can still change, in one bar at the foot of the side. */}
              {addAlly || inviteInstead ? (
                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-edge/60 pt-2.5">
                  {addAlly ? (
                    <Button variant="outline" size="sm" disabled={controls?.busy} onClick={addAlly}>
                      <UserRoundPlus /> Add ally
                    </Button>
                  ) : null}
                  {inviteInstead ? (
                    <Button variant="outline" size="sm" disabled={controls?.busy} onClick={inviteInstead.run}>
                      <Link2 /> {inviteInstead.label}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          </Fragment>
        )
      })}
    </div>
  )
}

function RemovePlace({ label, onClick, busy }: { label: string; onClick: () => void; busy?: boolean }) {
  return (
    <Button variant="ghost" size="icon-xs" aria-label={label} className="ml-auto shrink-0 text-dim" disabled={busy} onClick={onClick}>
      <X />
    </Button>
  )
}

/** One chosen army: what it is, what it costs, and what the table sets on it. */
function ArmyLine({
  view,
  side,
  army,
  limit,
  controls,
  children,
}: {
  view: BattleView
  side: Side
  army: Army
  /** Its own points limit, or null where allies share their side's. */
  limit: number | null
  controls: Parameters<typeof FaceOff>[0]['controls']
  children: ReactNode
}) {
  const roster = army.roster!
  const manual = view.settings.manual === true
  const sealed = Boolean(view.sealedEventToken)
  const warlord = Boolean(controls && side.warlordChoices.length > 1 && side.warlordChoices.includes(army.playerId))
  const battleReady = !manual && (Boolean(controls) || army.painted)
  return (
    <div className="flex flex-col gap-1.5">
      {roster.built ? <ArmyIdentity army={army} className="text-xs" /> : null}
      {roster.lentBy ? <span className="text-xs text-dim">Lent by {roster.lentBy.name}</span> : null}
      <span className="readout text-xs text-dim">
        {!roster.built
          ? 'Imported army'
          : unitless(army)
            ? NO_UNITS
            : `${points(army.points ?? 0)}${limit === null ? '' : ` of ${points(limit)}`} pts · ${countLabel(army.unitCount, 'unit')}`}
      </span>
      <WaiverNote rules={rosterWaivers(roster.built)} />
      {/* Anyone at the table may set these, because one device often stands in for all of them. */}
      {sealed || warlord || battleReady ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {sealed ? <span className={`${OUTLINE_TAG} border-achieved/60 text-achieved`}>Sealed roster</span> : null}
          {warlord && controls ? <WarlordToggle side={side} army={army} send={controls.send} /> : null}
          {manual ? null : controls ? (
            <Button
              variant="outline"
              size="xs"
              disabled={controls.busy}
              aria-pressed={army.painted}
              className={cn('gap-1', army.painted ? CHOSEN : CHOOSABLE)}
              aria-label={`${army.painted ? 'Remove' : 'Add'} the battle ready bonus for ${army.playerName}`}
              onClick={() => controls.send({ kind: 'set-painted', painted: !army.painted, playerId: army.playerId })}
            >
              {army.painted ? <Check className="size-3" aria-hidden /> : null}
              Battle ready
            </Button>
          ) : army.painted ? (
            <span className={`${OUTLINE_TAG} border-achieved/60 text-achieved`}>Battle ready</span>
          ) : null}
        </div>
      ) : null}
      {children}
    </div>
  )
}
