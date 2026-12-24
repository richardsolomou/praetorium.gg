import { Check, Crown, Link2, QrCode, Scroll, Smartphone, Trash2, UserRound, UserRoundPlus, X } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { storedBattleToken } from '../../../../contracts/battles'
import { armyPointsFor, type Command, pointsBudgetOf, sharedSidePoints } from '../../../../core/battle'
import { attachedUnitList } from '../../../../core/attachedUnits'
import { buttonClass } from '../../../components/buttonClass'
import { rosterWaivers, WaiverNote } from '../../../components/FormatWaivers'
import { OUTLINE_TAG } from '../../../components/rosterSetup'
import { type Army, NO_UNITS, type Side, sideName, unitless } from '../../../sides'
import { countLabel } from '../../../text'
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
            ? 'Tracks its units and Stratagems. Mission cards need both armies.'
            : setup.readOnly
              ? 'They are still choosing it.'
              : `${army.playerName} chooses it on their own device.`}
        </p>
      </div>
    )
  }
  const mine = setup.mayChoose(army)
  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-start gap-2.5">
        <Ring done />
        <div className="min-w-0 flex-1">
          <span className="block leading-tight font-semibold break-words">{army.roster.name}</span>
          <ArmyCost setup={setup} side={side} army={army} />
        </div>
        {mine ? (
          <Button
            variant="outline"
            size="xs"
            aria-label={`Change roster for ${army.playerName}`}
            onClick={() => setup.chooseRoster(army.playerId)}
          >
            Change
          </Button>
        ) : null}
      </div>
      <ArmySettings setup={setup} side={side} army={army} />
    </div>
  )
}

function ArmyCost({ setup, side, army }: { setup: BattleSetup; side: Side; army: Army }) {
  const { view } = setup
  const built = army.roster!.built
  const shared = sharedSidePoints(view, side.index)
  const limit = shared !== null ? null : view.settings.teamBattle ? armyPointsFor(view, side.index) : built ? pointsBudgetOf(built) : null
  return (
    <>
      <span className="readout block text-xs text-dim">
        {!built
          ? 'Imported army'
          : unitless(army)
            ? NO_UNITS
            : `${points(army.points ?? 0)}${limit === null ? '' : ` of ${points(limit)}`} pts · ${countLabel(army.unitCount, 'unit')}`}
      </span>
      {army.roster!.lentBy ? <span className="block text-xs text-dim">Lent by {army.roster!.lentBy.name}</span> : null}
      <WaiverNote rules={rosterWaivers(built)} />
    </>
  )
}

/** Whose Warlord leads a side whose allies brought one each. */
export function WarlordToggle({ side, army, send }: { side: Side; army: Army; send: (command: Command) => void }) {
  const unit = army.units.find((candidate) => candidate.warlord)?.name ?? 'Warlord'
  const leads = side.warlord === army.playerId
  return (
    <Button
      variant="outline"
      size="xs"
      aria-pressed={leads}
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

/** What the table sets on an army: battle ready, whose Warlord leads, and where its units start. */
export function ArmySettings({
  setup,
  side,
  army,
  listed = false,
}: {
  setup: BattleSetup
  side: Side
  army: Army
  /** In a phone's checklist, where no card beside it opens the roster. */
  listed?: boolean
}) {
  const { view, standing, send } = setup
  if (!army.roster) return null
  const seat = standing.seats.find((candidate) => candidate.playerId === army.playerId)
  const units = attachedUnitList(army.units)
  const held = units.filter((unit) => unit.host.formation !== 'battlefield').length
  const leads = side.warlordChoices.length > 1 && side.warlordChoices.includes(army.playerId)
  const settable = send && seat?.maySetPainted
  const stored = storedBattleToken(view.token)
  return (
    // Anyone at the table may set these, because one device often stands in for all of them.
    <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
      {view.sealedEventToken ? <span className={`${OUTLINE_TAG} border-achieved/60 text-achieved`}>Sealed roster</span> : null}
      {settable ? (
        <Button
          variant="outline"
          size="xs"
          disabled={setup.busy}
          aria-pressed={army.painted}
          className={cn('gap-1 max-lg:h-9', army.painted ? CHOSEN : CHOOSABLE)}
          aria-label={`${army.painted ? 'Remove' : 'Add'} the battle ready bonus for ${army.playerName}`}
          onClick={() => send({ kind: 'set-painted', painted: !army.painted, playerId: army.playerId })}
        >
          {army.painted ? <Check className="size-3" aria-hidden /> : null}
          Battle ready
        </Button>
      ) : army.painted ? (
        <span className={`${OUTLINE_TAG} border-achieved/60 text-achieved`}>Battle ready</span>
      ) : null}
      {leads && send && standing.sides[side.index]?.maySetWarlord ? (
        <WarlordToggle side={side} army={army} send={(command) => send(command)} />
      ) : null}
      {setup.settingUp && units.length ? (
        send ? (
          <Button
            variant="outline"
            size="xs"
            className="max-lg:h-9"
            aria-label={`Reserves and deployment for ${army.playerName}`}
            onClick={() => setup.openDialog(`reserves-${side.index}`)}
          >
            Reserves{held ? ` · ${held} held back` : ''}
          </Button>
        ) : (
          <span className={`${OUTLINE_TAG} border-edge text-dim`}>{held ? `${held} held back` : 'All units deploy'}</span>
        )
      ) : null}
      {listed && stored ? (
        <Link
          to="/rosters/$id"
          params={{ id: army.playerId }}
          search={{ battle: stored }}
          className={buttonClass({ variant: 'outline', size: 'xs', className: 'h-9' })}
        >
          <Scroll aria-hidden /> Roster
        </Link>
      ) : null}
      {setup.settingUp && setup.mayChoose(army) ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="max-lg:size-9"
          disabled={setup.busy}
          aria-label={`Take away the roster for ${army.playerName}`}
          title="Take this army off the table"
          onClick={() => send?.({ kind: 'detach-roster', playerId: army.playerId })}
        >
          <Trash2 />
        </Button>
      ) : null}
    </div>
  )
}

/** What a side's places can still change, and what its armies spend together. */
export function SideFooter({ setup, side }: { setup: BattleSetup; side: number }) {
  const { view, table } = setup
  if (!setup.settingUp && !setup.byHand) return null
  const armies = table.find((candidate) => candidate.index === side)?.armies ?? []
  const shared = sharedSidePoints(view, side)
  const spent = armies.reduce((total, army) => total + (army.roster?.built ? (army.points ?? 0) : 0), 0)
  const problem = setup.sideProblem(side)
  const addAlly = setup.addAlly(side)
  const inviteInstead = setup.inviteInstead(side)
  return (
    <div className="space-y-2 empty:hidden">
      {shared !== null && setup.settingUp ? (
        <p className={cn('readout border-t border-edge pt-2 text-xs', spent > shared ? 'text-discarded' : 'text-dim')}>
          {points(spent)} of {points(shared)} pts shared{spent > shared ? ` · ${points(spent - shared)} over` : ''}
        </p>
      ) : null}
      {problem ? <p className="text-xs text-discarded">{problem}</p> : null}
      {addAlly || inviteInstead ? (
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
      ) : null}
    </div>
  )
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
export function OpenPlaces({ setup, side }: { setup: BattleSetup; side: number }) {
  const { view, table, draft } = setup
  const people = useInvitable(view, !setup.readOnly)
  const count = setup.settingUp ? setup.open[side]! : 0
  if (!count) return null
  const viewerSide = table.find((candidate) => candidate.isViewer)?.index ?? 0
  const ally = side === viewerSide && !view.refereeing
  const name = ally ? 'Ally' : 'Opponent'
  const next = nextFor(setup, `place-${side}`)
  const alone = view.players.length === 1
  const removePlace = setup.removePlace(side)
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
        {setup.readOnly ? null : (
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
