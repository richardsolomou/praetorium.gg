import { ChevronDown } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnits, joinedWith } from '../../../../core/attachedUnits'
import { uniqueBy } from '../../../../core/collections'
import { type Command, grantPickRefusal } from '../../../../core/battle'
import {
  canTransport,
  isFirstHalf,
  plannedPlacements,
  strategicReservePoints,
  strategicReserveSideTotals,
  transportAboard,
  attachedUnitLabels,
  transportLabel,
  UNIT_FORMATIONS,
  unitFormationRefusal,
} from '../../../../core/battleUnits'
import type { BattleView } from '../../../../core/battleView'
import { RuleText, SummaryById, SummaryByName } from '../../../components/RuleText'
import { DatasheetUnit, datasheetUnit } from '../../../components/UnitFromVsData'
import { type Army, NO_UNITS, type Side, unitless } from '../../../sides'
import { cn } from '@/lib/utils'
import { ArmyName, formationLabel, offPhone, SetupNote, SetupProgress, SetupSidePanel } from './chrome'
import { type ReserveEntry, reserveGroups, type ReserveUnit, reserveUnitLabel, reserveUnits, unitPoints } from './reservesModel'
import { SideLabel } from './SideSwitch'
import { halfModels, type SplitCommand, splitsOpen, SplitUnitPanel, transportsSplitting } from './SplitUnit'
import { useMovedRow } from './useMovedRow'
import { asSentence, countLabel } from '../../../text'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../../components/Menu'
import { Problem } from '../../../components/Problem'
import { PointsChip } from '../../rosters/builder/PointsChip'
import { LoadLine, StartHeading } from '../../rosters/builder/StartParts'
import type { EmbarkChoice } from '../../rosters/builder/startModel'
import { BoardAction, CarryAction, ModelCount } from '../../rosters/builder/UnitCard'

const NOBODY: readonly ReserveUnit[] = []

type FormationCommand = Extract<Command, { kind: 'set-unit-formation' }>
type PickCommand = Extract<Command, { kind: 'pick-unit-grant' }>
type PlanCommand = Extract<Command, { kind: 'use-starting-plan' }>
type Props = {
  view: BattleView
  sides: Side[]
  send: (command: Command) => void
  /** The latest refusal, which belongs to `sentFrom` when that row sent the refused move. */
  problem: string | null
  /** The unit row that sent the latest move, owned by the page so a move elsewhere clears it. */
  sentFrom: string | null
  onSent: (row: string) => void
  shown?: number
  busy: boolean
}
type Moves = {
  view: BattleView
  busy: boolean
  /** Sends a move, remembering which unit row it came from. */
  move: (row: string, command: FormationCommand | PickCommand | PlanCommand | SplitCommand) => void
  refusalFor: (row: string) => string | null
}

export function ReservesStep({ view, sides, send, problem, sentFrom, onSent, shown, busy }: Props) {
  const { list, follow } = useMovedRow(view, busy)
  const moves: Moves = {
    view,
    busy,
    move: (row, command) => {
      onSent(row)
      follow(row, command.kind === 'split-unit' ? '[data-reserve-split]' : 'button:not(:disabled)')
      send(command)
    },
    refusalFor: (row) => (row === sentFrom ? problem : null),
  }
  const redeploy = view.firstPlayerId !== null
  return (
    <div className="space-y-4">
      {redeploy ? (
        <SetupNote>
          You have rolled for the first turn, so holding back a unit that was on the table counts as a redeploy. That needs an army rule,
          and its points stay out of the limit.
        </SetupNote>
      ) : null}
      <div ref={list} className={`grid items-start gap-6 ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {sides.map((side) => (
          <ReserveSide key={side.index} side={side} sides={sides} moves={moves} className={offPhone(side, shown)} />
        ))}
      </div>
    </div>
  )
}

function ReserveSide({ side, sides, moves, className }: { side: Side; sides: Side[]; moves: Moves; className: string }) {
  const totals = side.armies.length > 1 ? strategicReserveSideTotals(side.armies) : null
  return (
    <SetupSidePanel
      side={side}
      label={sides.length > 1 ? <SideLabel side={side} sides={sides} /> : undefined}
      className={cn('space-y-3', className)}
    >
      {totals ? <ReservePoints points={totals.points} limit={totals.limit} shared /> : null}
      {side.armies.map((army) => (
        <ArmySetup key={army.playerId} army={army} multiple={side.armies.length > 1} moves={moves} />
      ))}
    </SetupSidePanel>
  )
}

function ArmySetup({ army, multiple, moves }: { army: Army; multiple: boolean; moves: Moves }) {
  const groups = reserveGroups(army.units)
  const units = reserveUnits(army.units)
  const limit = army.roster?.built?.strategicReserveLimit

  return (
    <article className="space-y-2">
      <ArmyName army={army} multiple={multiple} />
      {multiple || limit === undefined || unitless(army) ? null : (
        <ReservePoints points={strategicReservePoints(army.units)} limit={limit} />
      )}
      {unitless(army) ? <p className="text-sm text-dim">{NO_UNITS}</p> : null}
      <DroppedEmbarks army={army} units={units} />
      <StartingPlan army={army} units={units} moves={moves} />
      <PlannedRedeploys army={army} units={units} moves={moves} />
      {groups.map(({ entries, ...heading }) => (
        <section key={heading.formation} aria-label={heading.label}>
          <StartHeading {...heading} />
          <ul className="phone-bleed divide-y divide-edge border-b border-edge">
            {entries.map((entry) => (
              <UnitFormationRow key={entry.unit.host.key} army={army} {...entry} units={units} moves={moves} />
            ))}
          </ul>
        </section>
      ))}
      <RedeployMenu army={army} units={units} moves={moves} />
    </article>
  )
}

function ReservePoints({ points, limit, shared = false }: { points: number; limit: number; shared?: boolean }) {
  const over = points > limit
  return (
    <SetupProgress value={points} of={limit} over={over} left={over ? `${points - limit} over the limit` : `${limit - points} left`}>
      {points}/{limit} reserve points{shared ? ' shared' : ''}
    </SetupProgress>
  )
}

/**
 * Only whoever brought the army's roster is sent its plan (`planReader`), so nobody else learns there is one. It is used whole before the first-turn roll; what it
 * can't place stays on the battlefield, with why, for as long as that holds.
 */
function StartingPlan({ army, units, moves }: { army: Army; units: readonly ReserveUnit[]; moves: Moves }) {
  const { view, busy } = moves
  const player = view.players.find((candidate) => candidate.id === army.playerId)
  if (!player || view.status !== 'setup' || view.firstPlayerId !== null) return null
  const used = player.planPlaced
  const { placements, refused } = plannedPlacements(view, player)
  const row = `${army.playerId}:starting-plan`
  const problem = moves.refusalFor(row)
  // One moved since the plan was used is where its player wants it. One nothing could place never waits for the button.
  const unplaced = used || !placements.length ? refused.filter(({ unitKey }) => !used?.includes(unitKey) && standsIn(units, unitKey)) : []
  return (
    <>
      {!used && placements.length ? (
        <SetupNote>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1 basis-44">Your roster has a starting plan. Only you can see it.</span>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                moves.move(row, { kind: 'use-starting-plan', placements, ...(army.isViewer ? {} : { playerId: army.playerId }) })
              }
            >
              Use starting plan
            </Button>
          </span>
        </SetupNote>
      ) : null}
      {problem ? <Problem className="text-xs">{problem}</Problem> : null}
      {unplaced.map(({ unitKey, start, refusal }) => {
        const unit = units.find((candidate) => candidate.host.key === unitKey)!
        const place =
          start.formation === 'embarked'
            ? (transportLabel(army.units, start.transportKey) ?? 'a transport')
            : formationLabel(start.formation).toLocaleLowerCase()
        return (
          <SetupNote key={unitKey} className="ph-no-capture">
            {reserveUnitLabel(army.units, unit)} starts on the battlefield: your plan puts it in {place}, but {refusal.message}.
          </SetupNote>
        )
      })}
    </>
  )
}

const redeployOf = (army: Army, { host }: ReserveUnit): FormationCommand => ({
  kind: 'set-unit-formation',
  unitKey: host.key,
  formation: 'strategic-reserves',
  redeploys: true,
  playerId: army.playerId,
})

/** As private as the plan it comes from, and a part of it that waits: a redeploy comes once both armies are down. */
function PlannedRedeploys({ army, units, moves }: { army: Army; units: readonly ReserveUnit[]; moves: Moves }) {
  const { view, busy } = moves
  const waiting = units.filter(
    ({ host }) =>
      host.plannedStart?.redeploys &&
      host.formation === 'battlefield' &&
      // One off the table at the roll was never deployed, so a rule has nothing to redeploy.
      (view.firstPlayerId === null || host.deployedAtRollOff),
  )
  if (view.status !== 'setup' || !waiting.length) return null
  return (
    <SetupNote className="ph-no-capture">
      <span className="block">Your plan redeploys these units once both armies are deployed. Only you can see it.</span>
      {waiting.map((unit) => {
        const name = reserveUnitLabel(army.units, unit)
        return (
          <span key={unit.host.key} className="mt-1 flex items-center justify-between gap-2">
            <span className="min-w-0 flex-1 text-sm text-bone wrap-anywhere">{name}</span>
            <Button
              variant="outline"
              size="sm"
              className="text-bone"
              disabled={busy}
              aria-label={`Redeploy ${name}`}
              onClick={() => moves.move(`${army.playerId}:${unit.host.key}`, redeployOf(army, unit))}
            >
              Redeploy
            </Button>
          </span>
        )
      })}
    </SetupNote>
  )
}

/** Before the first-turn roll; after it, holding back a unit that was on the table is its redeploy. */
function RedeployMenu({ army, units, moves }: { army: Army; units: readonly ReserveUnit[]; moves: Moves }) {
  const { view, busy } = moves
  const noteId = useId()
  if (view.status !== 'setup' || view.firstPlayerId !== null) return null
  const deployed = units.filter((unit) => unit.host.formation === 'battlefield' && !formationRefusal(view, redeployOf(army, unit)))
  if (!deployed.length) return null
  return (
    <div className="space-y-1 pt-1">
      <DropdownMenu>
        <DropdownMenuTrigger disabled={busy} render={<Button variant="outline" size="sm" aria-describedby={noteId} />}>
          Redeploy a unit
          <ChevronDown data-icon="inline-end" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-72">
          {deployed.map((unit) => (
            <DropdownMenuItem
              key={unit.host.key}
              disabled={busy}
              onClick={() => moves.move(`${army.playerId}:${unit.host.key}`, redeployOf(army, unit))}
            >
              <span className="min-w-0 flex-1 wrap-anywhere">{reserveUnitLabel(army.units, unit)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <p id={noteId} className="text-xs text-dim">
        Needs a rule such as Tremor Senses. Its points stay out of the limit.
      </p>
    </div>
  )
}

const standsIn = (units: readonly ReserveUnit[], unitKey: string) =>
  units.some((unit) => unit.host.key === unitKey && unit.host.formation === 'battlefield')

/** Starting embarks an older list asked for that the frozen army cannot hold, until the table moves the unit. */
function DroppedEmbarks({ army, units }: { army: Army; units: readonly ReserveUnit[] }) {
  return units.flatMap((unit) =>
    unit.host.startingEmbarkRefused ? (
      <SetupNote key={unit.host.key}>
        {reserveUnitLabel(army.units, unit)} starts on the battlefield: the list put it in{' '}
        {transportLabel(army.units, unit.host.startsEmbarkedIn ?? '') ?? 'a transport'}, but {unit.host.startingEmbarkRefused}.
      </SetupNote>
    ) : (
      []
    ),
  )
}

function UnitFormationRow({
  army,
  unit,
  aboard = NOBODY,
  load = null,
  ride,
  units,
  moves,
}: {
  army: Army
  unit: ReserveUnit
  /** Who starts inside this unit. */
  aboard?: readonly ReserveUnit[]
  load?: ReserveEntry['load']
  /** The transport this unit starts in. */
  ride?: string
  units: readonly ReserveUnit[]
  moves: Moves
}) {
  const { host } = unit
  const { view, busy } = moves
  const { name, joined } = attachedUnitLabels(army.units, unit)
  const redeploy = view.firstPlayerId !== null
  const row = `${army.playerId}:${host.key}`
  const reasonId = useId()
  const redeploying = redeploy && host.deployedAtRollOff === true && host.formation === 'battlefield'
  const [splitting, setSplitting] = useState(false)
  const halved = isFirstHalf(host)
  const splittable = splitsOpen(view) && (halved || transportsSplitting(army, host).length > 0)
  const opener = useRef<HTMLButtonElement>(null)
  const closePanel = () => {
    setSplitting(false)
    opener.current?.focus()
  }
  const offered = UNIT_FORMATIONS.filter((formation) => {
    // The half in the transport that split its unit starts there until the unit is rejoined.
    if (halved && view.status === 'setup') return false
    if (formation === 'battlefield') return true
    // A passenger starts where its transport does, so it leaves that before it goes anywhere else.
    if (formation === 'embarked' || ride !== undefined) return false
    // A unit that can Deep Strike starts on the battlefield or in deep strike. Strategic Reserves stays only for a
    // redeploy, which the rules count as a return to Strategic Reserves: here after the first-turn roll, in the menu before it.
    if (formation === 'strategic-reserves') return !unit.formationOptions.includes('deep-strike') || redeploying
    return unit.formationOptions.includes(formation)
  })
  const choices = offered
    .filter((formation) => formation !== host.formation)
    .map((formation) => {
      const command: FormationCommand = { kind: 'set-unit-formation', unitKey: host.key, formation, playerId: army.playerId }
      return { formation, command, refusal: formationRefusal(view, command) }
    })
    .filter(({ refusal }) => refusal?.code !== 'starting-reserves-excluded')
  const reasons = [...new Set(choices.flatMap((choice) => (choice.refusal ? [asSentence(choice.refusal.message)] : [])))]
  const refused = moves.refusalFor(row)
  const boards = ride === undefined ? embarkChoices(view, army, [unit], units) : []
  const carries = embarkChoices(view, army, units, [unit])
  const embark = ({ passenger, transport }: EmbarkChoice) => {
    const unitKey = army.units[passenger]!.key
    moves.move(`${army.playerId}:${unitKey}`, {
      kind: 'set-unit-formation',
      unitKey,
      formation: 'embarked',
      transportKey: army.units[transport]!.key,
      playerId: army.playerId,
    })
  }

  return (
    <li data-reserve-unit={host.name} data-row-key={row} className={ride === undefined ? 'bleed-px-0 py-2 first:scroll-mt-14' : 'py-1.5'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 basis-32 wrap-anywhere">
          <span className="block text-[1.0625rem] leading-snug font-semibold text-bone">
            <span>{name}</span>
            {host.splitFrom ? null : <ModelCount models={host.models} />}
          </span>
          {joined.length ? <span className="block text-xs text-dim">{joinedWith(joined)}</span> : null}
          {host.splitFrom ? <span className="block text-xs text-dim">{halfModels(host) ?? countLabel(host.models, 'model')}</span> : null}
          {view.status === 'setup' && ride === undefined && host.postDeploymentReserve ? (
            <span className="block text-xs text-dim">Redeployed, outside the limit</span>
          ) : null}
          {unit.prebattleRules.length ? (
            <span className="block text-xs text-discarded">{unit.prebattleRules.map(formationLabel).join(' · ')}</span>
          ) : null}
        </span>
        <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
          <PointsChip points={unitPoints(unit) || null} />
          {choices.map(({ formation, command, refusal }) => {
            const press =
              ride !== undefined
                ? 'Remove'
                : formation === 'battlefield'
                  ? 'Deploy'
                  : formation !== 'strategic-reserves'
                    ? formationLabel(formation)
                    : 'Hold back'
            return (
              <Button
                key={formation}
                variant="outline"
                size="sm"
                className="w-21 px-1"
                disabled={busy || refusal !== null}
                aria-describedby={refusal ? `${reasonId}-${reasons.indexOf(asSentence(refusal.message))}` : undefined}
                aria-label={ride === undefined ? `${press}: ${name}` : `Remove ${name} from ${ride}`}
                onClick={() => moves.move(row, command)}
              >
                {press}
              </Button>
            )
          })}
        </span>
      </div>
      {reasons.map((reason, index) => (
        <p key={reason} id={`${reasonId}-${index}`} className="mt-1 text-2xs text-discarded">
          {reason}
        </p>
      ))}
      {aboard.length ? (
        <fieldset aria-label={`Embarked in ${name}`} className="my-1 min-w-0 border-l-2 border-edge pl-3">
          <ul className="divide-y divide-edge">
            {aboard.map((passenger) => (
              <UnitFormationRow key={passenger.host.key} army={army} unit={passenger} ride={name} units={units} moves={moves} />
            ))}
          </ul>
          {load ? <LoadLine load={load} /> : null}
        </fieldset>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-2 empty:hidden">
        <BoardAction unit={name} choices={boards} busy={busy} onEmbark={embark} />
        <CarryAction unit={name} choices={carries} busy={busy} onEmbark={embark} />
        {splittable ? (
          <Button
            ref={opener}
            data-reserve-split
            variant="outline"
            size="xs"
            aria-expanded={splitting}
            aria-label={halved ? `Change models in ${name}` : `Split ${name}`}
            onClick={() => setSplitting(!splitting)}
          >
            {halved ? 'Change models' : 'Split unit'}
          </Button>
        ) : null}
        {splittable && halved ? (
          <Button
            variant="outline"
            size="xs"
            disabled={busy}
            aria-label={`Rejoin ${name}`}
            onClick={() => {
              closePanel()
              moves.move(row, { kind: 'split-unit', unitKey: host.key, split: null, playerId: army.playerId })
            }}
          >
            Rejoin unit
          </Button>
        ) : null}
      </div>
      {splitting && splittable ? (
        <SplitUnitPanel
          view={view}
          army={army}
          unit={host}
          busy={busy}
          onCancel={closePanel}
          onSave={(command) => {
            closePanel()
            moves.move(row, command)
          }}
        />
      ) : null}
      <GrantPicks army={army} unit={unit} row={row} moves={moves} />
      {canTransport(host) ? <UncountedTransport army={army} transport={host} /> : null}
      {refused ? <Problem className="mt-1 text-xs">{refused}</Problem> : null}
    </li>
  )
}

/** Each of `riders` with each of `rides` it could ever start in, named by their places in the army, and why one can't take it now. */
function embarkChoices(view: BattleView, army: Army, riders: readonly ReserveUnit[], rides: readonly ReserveUnit[]): EmbarkChoice[] {
  const transports = rides.filter(({ host }) => canTransport(host) && !host.destroyed && host.formation !== 'embarked')
  return riders
    .filter(
      ({ host, joined }) => host.formation !== 'embarked' && ![host, ...joined].some((member) => canTransport(member) || member.destroyed),
    )
    .flatMap((rider) =>
      transports.flatMap(({ host: transport }): EmbarkChoice[] => {
        const refusal = formationRefusal(view, {
          kind: 'set-unit-formation',
          unitKey: rider.host.key,
          formation: 'embarked',
          transportKey: transport.key,
          playerId: army.playerId,
        })
        if (refusal?.code === 'transport-ineligible') return []
        const aboard = army.units.filter((unit) => unit.embarkedIn === transport.key)
        return [
          {
            passenger: army.units.findIndex((unit) => unit.key === rider.host.key),
            unit: reserveUnitLabel(army.units, rider),
            transport: army.units.findIndex((unit) => unit.key === transport.key),
            name: transportLabel(army.units, transport.key) ?? transport.name,
            load: transportAboard(transport, aboard),
            reason: refusal?.message ?? null,
          },
        ]
      }),
    )
    .toSorted((left, right) => Number(left.reason !== null) - Number(right.reason !== null))
}

/**
 * For a rule that lets the player pick this unit as the battle begins for a deployment ability it lacks,
 * as Thunderhawk Insertion's Deep Strike, up to the rule's count across the army.
 */
function GrantPicks({ army, unit, row, moves }: { army: Army; unit: ReserveUnit; row: string; moves: Moves }) {
  const reasonId = useId()
  const members = [unit.host, ...unit.joined]
  const offers = uniqueBy(
    members.flatMap((member) => member.grantPicks ?? []),
    (offer) => offer.rule,
  )
  if (!offers.length || moves.view.firstPlayerId !== null) return null
  const player = moves.view.players.find((candidate) => candidate.id === army.playerId)
  return (
    <div className="mt-2 flex flex-wrap gap-1 border-t border-edge px-0.5 pt-2">
      {offers.map((offer, index) => {
        const picked = members.some((member) => member.picked?.some((pick) => pick.rule === offer.rule))
        const command: PickCommand = {
          kind: 'pick-unit-grant',
          unitKey: unit.host.key,
          rule: offer.rule,
          picked: !picked,
          playerId: army.playerId,
        }
        const refusal = player ? grantPickRefusal(player, attachedUnits(player.units, unit.host.key), command) : null
        const reason = refusal ? asSentence(refusal.message) : null
        const label = `${formationLabel(offer.ability)} · ${offer.rule}${offer.withinInches ? ` (within ${offer.withinInches}″)` : ''}`
        return (
          <span key={offer.rule} className="inline-flex flex-col gap-0.5">
            <Button
              variant={picked ? 'secondary' : 'outline'}
              size="xs"
              aria-pressed={picked}
              disabled={moves.busy || reason !== null}
              aria-describedby={reason || offer.limited ? `${reasonId}-${index}` : undefined}
              aria-label={`${picked ? 'Take back' : 'Pick'} ${attachedUnitLabels(army.units, unit).name} for ${offer.rule}`}
              onClick={() => moves.move(row, command)}
            >
              {label}
            </Button>
            {reason ? (
              <span id={`${reasonId}-${index}`} className="text-3xs text-discarded">
                {reason}
              </span>
            ) : offer.limited ? (
              <span id={`${reasonId}-${index}`} className="text-3xs text-dim">
                {offer.rule} limits which units it picks further; check its card.
              </span>
            ) : null}
          </span>
        )
      })}
    </div>
  )
}

function formationRefusal(view: BattleView, command: FormationCommand) {
  const player = view.players.find((candidate) => candidate.id === command.playerId)
  return player ? unitFormationRefusal(view, player, command) : null
}

/** A transport whose capacity can't be worked out shows its rule, so the table can count who rides in it. */
function UncountedTransport({ army, transport }: { army: Army; transport: Army['units'][number] }) {
  if (transportAboard(transport, []) !== null) return null
  // A battle recorded before units kept their datasheet reads the rule by its words.
  const built = army.roster?.built
  const pick = transport.entryId ? built?.picks?.find((candidate) => candidate.entryId === transport.entryId) : undefined
  const owner = built && transport.entryId ? datasheetUnit(pick?.catalogueId ?? built.catalogueId, transport.entryId) : null
  return (
    <div className="mt-1 text-xs">
      <p className="text-dim">Model capacity unavailable</p>
      {transport.transportAbility && built ? (
        <SummaryById catalogueId={built.catalogueId} id={transport.transportAbility} />
      ) : transport.transportRule ? (
        owner ? (
          <DatasheetUnit.Provider value={owner}>
            <SummaryByName name="Transport" />
          </DatasheetUnit.Provider>
        ) : (
          <RuleText text={transport.transportRule} />
        )
      ) : null}
    </div>
  )
}
