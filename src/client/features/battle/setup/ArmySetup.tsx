import { ChevronRight, Crown, Link2, QrCode, Smartphone, UserRound, UserRoundPlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { isPatrolList } from '../../../../core/combatPatrol'
import { armyPointsFor, type Command, pointsBudgetOf, sharedSidePoints } from '../../../../core/battle'
import { attachedUnitList } from '../../../../core/attachedUnits'
import { rosterWaivers, WaiverNote } from '../../../components/FormatWaivers'
import { type Army, NO_UNITS, type Side, sideName, unitless } from '../../../sides'
import { countLabel } from '../../../text'
import type { BattleCombatSelection } from '../../simulator/BattleCombatDialog'
import { ArmyRoster } from '../ArmyRoster'
import { tint } from '../battleTints'
import { CHOOSABLE, CHOSEN, Ring } from './chrome'
import { useInvitable } from './OpponentStep'
import type { BattleSetup } from './useBattleSetup'

const points = (value: number) => value.toLocaleString('en')
const nextFor = (setup: BattleSetup, id: string) => setup.next?.id === id

/** One army on its side's card: the ways to bring it while it is missing, then the list and what the table sets on it. */
export function ArmySetup({ setup, side, army }: { setup: BattleSetup; side: Side; army: Army }) {
  if (!setup.settingUp && !setup.byHand) return null
  const next = nextFor(setup, `army-${army.playerId}`)
  if (!army.roster) {
    const mine = setup.mayChoose(army)
    return (
      <div
        data-army-missing={army.playerId}
        className={cn('mt-2 space-y-2.5 rounded-lg border p-3', next ? 'border-parchment/60 bg-parchment/5' : 'border-edge')}
      >
        <p className="flex items-center gap-2.5 font-display text-lg leading-tight font-semibold text-bone">
          <Ring done={false} next={next} />
          No army yet
        </p>
        {mine ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={next ? 'default' : 'outline'}
              className="h-auto min-h-11 flex-1 py-2 text-center whitespace-normal"
              aria-label={side.armies.length > 1 ? `Choose army for ${army.playerName}` : undefined}
              onClick={() => setup.chooseRoster(army.playerId)}
            >
              Choose army
            </Button>
            {setup.mayChooseFactionOnly(army) ? (
              <Button
                variant="outline"
                className="h-auto min-h-11 flex-1 py-2 text-center whitespace-normal"
                onClick={() => setup.chooseFactionOnly(army.playerId)}
              >
                Pick faction only
              </Button>
            ) : null}
          </div>
        ) : null}
        <p className="text-xs text-pretty text-dim">
          {mine
            ? setup.standing.missionPack === 'none'
              ? 'Tracks its units while you play.'
              : 'Tracks its units and Stratagems. Mission cards need both armies.'
            : setup.readOnly
              ? 'They are still choosing it.'
              : `${army.playerName} chooses it on their own device.`}
        </p>
      </div>
    )
  }
  return <ArmyLine setup={setup} side={side} army={army} />
}

/**
 * An army that is in, as one line to press: its list, what it costs, and what the table set on it. Everything that can still
 * change about it is behind that press.
 */
function ArmyLine({ setup, side, army }: { setup: BattleSetup; side: Side; army: Army }) {
  const body = (
    <>
      <Ring done />
      <span className="min-w-0 flex-1">
        <span className="block leading-tight font-semibold break-words text-bone">{army.roster!.name}</span>
        <span className="readout block text-xs text-dim">{armyCost(setup, side, army)}</span>
        <span className="block text-xs text-dim">{armySummary(setup, army)}</span>
        {army.roster!.lentBy ? <span className="block text-xs text-dim">Lent by {army.roster!.lentBy.name}</span> : null}
        <WaiverNote rules={rosterWaivers(army.roster!.built)} />
      </span>
    </>
  )
  const row = 'mt-2 flex w-full items-start gap-2 rounded-lg py-1.5 text-left'
  return setup.readOnly ? (
    <div className={row}>{body}</div>
  ) : (
    <button type="button" className={`${row} hover:bg-raised`} onClick={() => setup.openDialog(`army-${army.playerId}`)}>
      {body}
      <span className="flex shrink-0 items-center gap-1 text-sm text-info">
        Open <ChevronRight className="size-4" aria-hidden />
      </span>
    </button>
  )
}

/** What an army costs against its own limit, and how many units it fields. */
function armyCost({ view }: BattleSetup, side: Side, army: Army) {
  const built = army.roster!.built
  if (!built) return 'Imported army'
  if (unitless(army)) return NO_UNITS
  // A Combat Patrol has no points to set against a limit, and its Enhancement belongs to no one unit's card.
  if (isPatrolList(built)) return [countLabel(army.unitCount, 'unit'), built.patrolEnhancement].filter(Boolean).join(' · ')
  const limit =
    sharedSidePoints(view, side.index) !== null ? null : view.settings.teamBattle ? armyPointsFor(view, side.index) : pointsBudgetOf(built)
  return `${points(army.points ?? 0)}${limit === null ? '' : ` of ${points(limit)}`} pts · ${countLabel(army.unitCount, 'unit')}${view.sealedEventToken ? ' · sealed' : ''}`
}

/** What the table set on an army, in one line. */
export function armySummary({ settingUp }: BattleSetup, army: Army) {
  const units = attachedUnitList(army.units)
  const held = units.filter((unit) => unit.host.formation !== 'battlefield').length
  return [
    army.painted ? 'Battle ready' : 'Not battle ready',
    settingUp && units.length ? (held ? `${held} held back` : 'all deploy') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Whose Warlord leads a side whose allies brought one each. */
export function WarlordToggle({
  side,
  army,
  busy,
  send,
}: {
  side: Side
  army: Army
  /** While another press is worked out, when one more would be ignored. */
  busy: boolean
  send: (command: Command) => void
}) {
  const unit = army.units.find((candidate) => candidate.warlord)?.name ?? 'Warlord'
  const leads = side.warlord === army.playerId
  return (
    <Button
      variant="outline"
      size="xs"
      aria-pressed={leads}
      disabled={busy}
      aria-label={`Make ${army.playerName}’s ${unit} the Warlord for ${sideName(side)}`}
      title={leads ? 'This Warlord leads the side' : 'Lead the side with this Warlord'}
      className={`gap-1 ${leads ? CHOSEN : CHOOSABLE}`}
      onClick={() => send({ kind: 'set-side-warlord', side: side.index, playerId: army.playerId })}
    >
      <Crown className={`size-3 ${leads ? 'fill-current' : ''}`} aria-hidden />
      {unit}
    </Button>
  )
}

/** Everything about an army that is in: its list, what the table sets on it, and the ways to replace it or take it away. */
export function ArmyDetails({
  setup,
  side,
  army,
  onSimulate,
}: {
  setup: BattleSetup
  side: Side
  army: Army
  onSimulate: (selection: BattleCombatSelection) => void
}) {
  const { view, standing, send } = setup
  const seat = standing.seats.find((candidate) => candidate.playerId === army.playerId)
  const leads = side.warlordChoices.length > 1 && side.warlordChoices.includes(army.playerId)
  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <ArmyRoster
          token={view.token}
          battle={view}
          onSimulate={onSimulate}
          army={army}
          finished={false}
          side={side}
          actionable={!setup.settingUp}
          pending={setup.pending}
          send={setup.send!}
        />
        <label
          htmlFor={`battle-ready-${army.playerId}`}
          className="flex min-h-11 items-center justify-between gap-3 border-y border-edge py-2"
        >
          <span>
            <span className="block text-sm font-medium text-bone">Battle ready</span>
            <span className="block text-xs text-dim">
              {side.armies.length > 1 ? '10 VP once every army on the side is painted' : '10 VP for a painted army'}
            </span>
          </span>
          <Switch
            id={`battle-ready-${army.playerId}`}
            aria-label={`Battle ready for ${army.playerName}`}
            checked={army.painted}
            disabled={setup.busy || !seat?.maySetPainted}
            onCheckedChange={(painted) => send?.({ kind: 'set-painted', painted, playerId: army.playerId })}
          />
        </label>
        {leads && standing.sides[side.index]?.maySetWarlord ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-bone">Warlord for the side</span>
            <WarlordToggle side={side} army={army} busy={setup.busy} send={(command) => send?.(command)} />
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** What a side's armies spend together, and what stops them. */
export function SideFooter({ setup, side }: { setup: BattleSetup; side: number }) {
  const { view, table } = setup
  if (!setup.settingUp && !setup.byHand) return null
  const armies = table.find((candidate) => candidate.index === side)?.armies ?? []
  const shared = sharedSidePoints(view, side)
  const spent = armies.reduce((total, army) => total + (army.roster?.built ? (army.points ?? 0) : 0), 0)
  const problem = setup.sideProblem(side)
  return (
    <div className="space-y-2 empty:hidden">
      {shared !== null && setup.settingUp ? (
        <p className={cn('readout border-t border-edge pt-2 text-xs', spent > shared ? 'text-discarded' : 'text-dim')}>
          {points(spent)} of {points(shared)} pts shared{spent > shared ? ` · ${points(spent - shared)} over` : ''}
        </p>
      ) : null}
      {problem ? <p className="text-xs text-discarded">{problem}</p> : null}
    </div>
  )
}

/** Who sits across the table and how they joined, with the way to change it for whoever opened the battle. */
export function SeatLine({ setup, side, army }: { setup: BattleSetup; side: Side; army: Army }) {
  if (army.isViewer || setup.readOnly) return null
  const changes = setup.settingUp && !side.isViewer && Boolean(setup.inviteInstead(side.index) || setup.mayRemovePlayer(army.playerId))
  if (!army.automated && !changes) return null
  return (
    <p className="flex items-center gap-2 text-xs text-dim">
      {army.automated ? 'Tracked on this device' : 'Joined'}
      {changes ? (
        <button
          type="button"
          className="min-h-6 px-1 text-info hover:text-bone"
          aria-label={`Change ${army.playerName}’s place`}
          onClick={() => setup.openDialog('opponent')}
        >
          Change
        </button>
      ) : null}
    </p>
  )
}

/** How a side's places change, in the Format dialog alone: an ally's place, and the places the viewer plays given back. */
export function SidePlaces({ setup, side }: { setup: BattleSetup; side: number }) {
  const addAlly = setup.addAlly(side)
  const inviteInstead = setup.inviteInstead(side)
  return addAlly || inviteInstead ? (
    <div className="flex flex-wrap items-center gap-2">
      {addAlly ? (
        <Button variant="outline" size="sm" disabled={setup.busy} onClick={addAlly}>
          <UserRoundPlus /> Add ally
        </Button>
      ) : null}
      {inviteInstead ? (
        <Button variant="outline" size="sm" disabled={setup.busy} onClick={inviteInstead.run}>
          <Link2 /> {inviteInstead.label}
        </Button>
      ) : null}
    </div>
  ) : null
}

/** The way a player leaves the table, or a place closes, beside the name it takes away. */
export function LeaveSeat({ setup, side, army, last }: { setup: BattleSetup; side: Side; army: Army; last: boolean }) {
  const removePlace = last && !setup.open[side.index] ? setup.removePlace(side.index) : undefined
  if (removePlace) return <RemovePlace label={`Remove ${army.playerName}’s place`} onClick={removePlace} busy={setup.busy} />
  if (!setup.mayRemovePlayer(army.playerId)) return null
  return (
    <Button variant="ghost" size="xs" className="ml-auto shrink-0 text-dim" onClick={() => setup.openDialog(`remove-${army.playerId}`)}>
      Remove
    </Button>
  )
}

function RemovePlace({ label, onClick, busy }: { label: string; onClick: () => void; busy?: boolean }) {
  return (
    <Button variant="ghost" size="icon-xs" aria-label={label} className="ml-auto shrink-0 text-dim" disabled={busy} onClick={onClick}>
      <X />
    </Button>
  )
}

/** A place nobody has joined, on its side's card, with every way to fill it. */
export function OpenPlaces({
  setup,
  side,
  managed = false,
}: {
  setup: BattleSetup
  side: number
  /** In the Format dialog, which closes places. */ managed?: boolean
}) {
  const { view, table, draft } = setup
  const people = useInvitable(view, !setup.readOnly)
  const count = setup.settingUp ? setup.open[side]! : 0
  if (!count) return null
  const viewerSide = table.find((candidate) => candidate.isViewer)?.index ?? 0
  const ally = side === viewerSide && !view.refereeing
  const name = ally ? 'Ally' : 'Opponent'
  const next = nextFor(setup, `place-${side}`)
  const alone = view.players.length === 1
  const removePlace = managed ? setup.removePlace(side) : undefined
  // One card at a time carries every way in; in a team battle the rest open them, so four places don't shout at once.
  const full = next || !view.settings.teamBattle
  return (
    <div className="space-y-2">
      <h2 data-open-place className="flex items-center gap-2 font-display text-xl leading-tight font-bold text-dim">
        <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-runner-hi">
          <UserRound className="size-3.5" />
        </span>
        {count > 1 ? `${count} ${name.toLowerCase()}s` : name}
        {removePlace ? <RemovePlace label={`Remove the ${name.toLowerCase()} place`} onClick={removePlace} busy={setup.busy} /> : null}
      </h2>
      <div className={cn('space-y-2.5 rounded-lg border p-3', next ? 'border-parchment/60 bg-parchment/5' : 'border-edge')}>
        <p className="flex items-center gap-2.5 font-display text-lg leading-tight font-semibold text-bone">
          <Ring done={false} next={next} />
          {draft?.invite ? 'Waiting for them to join' : 'Nobody here yet'}
        </p>
        {setup.readOnly ? null : !full ? (
          <Button variant="outline" className="h-11 w-full" onClick={() => setup.openDialog('opponent')}>
            <UserRoundPlus /> Add {count > 1 ? 'them' : `your ${name.toLowerCase()}`}
          </Button>
        ) : (
          <>
            <Button
              variant={next && !draft?.invite ? 'default' : 'outline'}
              className="h-11 w-full"
              disabled={setup.busy}
              onClick={setup.shareNow}
            >
              <QrCode /> {draft?.invite ? 'Show the link' : 'Share a link'}
            </Button>
            <div className="flex flex-wrap gap-2 empty:hidden">
              {people.length ? (
                <Button variant="outline" className="h-11 flex-1" onClick={() => setup.openDialog('opponent-friend')}>
                  <UserRoundPlus /> Invite a friend
                </Button>
              ) : null}
              {alone ? (
                <Button variant="outline" className="h-11 flex-1" disabled={setup.busy} onClick={setup.trackHere}>
                  <Smartphone /> Track here
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-pretty text-dim">
              {alone
                ? `They join on their own phone, or you track ${view.settings.teamBattle ? 'every side' : 'both sides'} on this one, which stays off the leaderboard.`
                : 'They join on their own phone.'}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

/** The side nobody sits on yet, as a card of its own beside the battle. */
export function EmptySide({ setup, side, className }: { setup: BattleSetup; side: number; className?: string }) {
  return (
    <section
      data-panel="open-side"
      data-side={side}
      className={cn('phone-bleed min-w-0 space-y-4 border-t-2 bleed-px-0 pt-3', tint(side).edge, className)}
    >
      <OpenPlaces setup={setup} side={side} />
      <SideFooter setup={setup} side={side} />
    </section>
  )
}
