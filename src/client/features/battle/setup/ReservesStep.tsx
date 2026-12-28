import { MapPin } from 'lucide-react'
import { type RefObject, useId, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnits, joinedWith, type AttachedUnit } from '../../../../core/attachedUnits'
import { uniqueBy } from '../../../../core/collections'
import {
  canTransport,
  type Command,
  grantPickRefusal,
  isFirstHalf,
  plannedPlacements,
  strategicReservePoints,
  strategicReserveSideTotals,
  transportAboard,
  attachedUnitLabels,
  transportLabel,
  UNIT_FORMATIONS,
  unitFormationRefusal,
} from '../../../../core/battle'
import type { BattleView } from '../../../../core/battleView'
import { RuleText, SummaryById, SummaryByName } from '../../../components/RuleText'
import { DatasheetUnit, datasheetUnit } from '../../../components/UnitFromVsData'
import { type Army, NO_UNITS, type Side, unitless } from '../../../sides'
import { cn } from '@/lib/utils'
import { ArmyName, formationLabel, offPhone, SetupNote, SetupSidePanel } from './chrome'
import { reserveSections, reserveUnitLabel } from './reservesModel'
import { halfModels, type SplitCommand, splitsOpen, SplitUnitPanel, transportsSplitting } from './SplitUnit'
import { asSentence, countLabel } from '../../../text'
import { Problem } from '../../../components/Problem'
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '../../../components/Popover'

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
  /** The unit row redrawn under the other heading while its split button had the focus, which the button there takes back. */
  refocusRef: RefObject<string | null>
}

export function ReservesStep({ view, sides, send, problem, sentFrom, onSent, shown, busy }: Props) {
  const refocusRef = useRef<string | null>(null)
  const moves: Moves = {
    view,
    busy,
    refocusRef,
    move: (row, command) => {
      onSent(row)
      send(command)
    },
    refusalFor: (row) => (row === sentFrom ? problem : null),
  }
  const redeploy = view.firstPlayerId !== null
  return (
    <div className="space-y-4">
      {redeploy ? (
        <SetupNote>
          If an army rule lets you redeploy a unit after the first-turn roll, record that move here. It does not count towards the limit.
        </SetupNote>
      ) : null}
      <div className={`grid items-start gap-6 ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {sides.map((side) => (
          <ReserveSide key={side.index} side={side} moves={moves} className={offPhone(side, shown)} />
        ))}
      </div>
    </div>
  )
}

function ReserveSide({ side, moves, className }: { side: Side; moves: Moves; className: string }) {
  const totals = side.armies.length > 1 ? strategicReserveSideTotals(side.armies) : null
  return (
    <SetupSidePanel side={side} className={cn('space-y-3', className)}>
      {totals ? (
        <span className="block text-xs text-dim">
          {totals.points}/{totals.limit} reserve points shared
        </span>
      ) : null}
      {side.armies.map((army) => (
        <ArmySetup key={army.playerId} army={army} multiple={side.armies.length > 1} moves={moves} />
      ))}
    </SetupSidePanel>
  )
}

function ArmySetup({ army, multiple, moves }: { army: Army; multiple: boolean; moves: Moves }) {
  const sections = reserveSections(army.units)
  const reserveLimit = army.roster?.built?.strategicReserveLimit
  const reservePoints = strategicReservePoints(army.units)
  const units = sections.flatMap((section) => section.units)

  return (
    <article className="space-y-2">
      <div className="phone-bleed flex flex-wrap items-baseline justify-between gap-2 border-b border-edge bleed-px-0 pb-1">
        <ArmyName army={army} multiple={multiple} />
        <span className="flex max-w-full shrink-0 flex-wrap justify-end gap-x-3 text-xs text-dim">
          {unitless(army) ? null : <span>{countLabel(units.length, 'unit')}</span>}
          {multiple || reserveLimit === undefined || unitless(army) ? null : (
            <span className="readout">
              {reservePoints}/{reserveLimit} reserve points
            </span>
          )}
        </span>
      </div>
      {unitless(army) ? <p className="text-sm text-dim">{NO_UNITS}</p> : null}
      <DroppedEmbarks army={army} units={units} />
      <StartingPlan army={army} units={units} moves={moves} />
      {sections.map((section) => (
        <section key={section.label} className="space-y-1">
          <p className="text-sm font-medium text-dim">{section.label}</p>
          {section.units.map((unit) => (
            <UnitFormationRow key={unit.host.key} army={army} unit={unit} units={units} moves={moves} />
          ))}
        </section>
      ))}
    </article>
  )
}

/**
 * Only whoever brought the army's roster is sent its plan (`planReader`), so nobody else learns there is one. It is used whole before the first-turn roll; what it
 * can't place stays on the battlefield, with why, for as long as that holds.
 */
function StartingPlan({ army, units, moves }: { army: Army; units: AttachedUnit<Army['units'][number]>[]; moves: Moves }) {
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

const standsIn = (units: AttachedUnit<Army['units'][number]>[], unitKey: string) =>
  units.some((unit) => unit.host.key === unitKey && unit.host.formation === 'battlefield')

/** Starting embarks an older list asked for that the frozen army cannot hold, until the table moves the unit. */
function DroppedEmbarks({ army, units }: { army: Army; units: AttachedUnit<Army['units'][number]>[] }) {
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
  units,
  moves,
}: {
  army: Army
  unit: AttachedUnit<Army['units'][number]>
  units: AttachedUnit<Army['units'][number]>[]
  moves: Moves
}) {
  const { host } = unit
  const { name, joined } = attachedUnitLabels(army.units, unit)
  const redeploy = moves.view.firstPlayerId !== null
  const row = `${army.playerId}:${host.key}`
  const reasonId = useId()
  const transportName = transportLabel(army.units, host.embarkedIn ?? '')
  const redeploying = redeploy && host.deployedAtRollOff === true && host.formation === 'battlefield'
  const [splitting, setSplitting] = useState(false)
  const halved = isFirstHalf(host)
  const splittable = splitsOpen(moves.view) && (halved || transportsSplitting(army, host).length > 0)
  const opener = useRef<HTMLButtonElement>(null)
  const closePanel = () => {
    setSplitting(false)
    opener.current?.focus()
  }
  const { refocusRef } = moves
  // Without some of the units that joined it, a half can Deep Strike where the unit couldn't, so its row starts afresh there.
  useLayoutEffect(() => {
    const button = splittable ? opener.current : null
    if (refocusRef.current === row) {
      refocusRef.current = null
      button?.focus()
    }
    return () => {
      if (button && button === document.activeElement) refocusRef.current = row
    }
  }, [refocusRef, row, splittable])
  const offered = UNIT_FORMATIONS.filter((formation) => {
    // The half in the transport that split its unit starts there until the unit is rejoined.
    if (halved && moves.view.status === 'setup') return false
    if (formation === 'battlefield') return true
    // A unit that can Deep Strike starts on the battlefield or in deep strike. Strategic Reserves stays only for a
    // redeploy after the first-turn roll, which the rules count as a return to Strategic Reserves.
    if (formation === 'strategic-reserves') return !unit.formationOptions.includes('deep-strike') || redeploying
    if (formation === 'embarked') return false
    return unit.formationOptions.includes(formation)
  })
  const choices = offered
    .filter((formation) => formation !== host.formation)
    .map((formation) => {
      const command: FormationCommand = { kind: 'set-unit-formation', unitKey: host.key, formation, playerId: army.playerId }
      return { formation, command, refusal: formationRefusal(moves.view, command) }
    })
  const reasons = [...new Set(choices.flatMap((choice) => (choice.refusal ? [choice.refusal] : [])))]
  const refused = moves.refusalFor(row)

  return (
    <div data-reserve-unit={host.name} className="phone-bleed border-b border-edge bleed-px-0 pb-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-0.5">
        <span className="min-w-0">
          <span className="block text-sm font-semibold wrap-anywhere">{name}</span>
          {joined.length ? <span className="block text-3xs text-dim wrap-anywhere">{joinedWith(joined)}</span> : null}
          {host.splitFrom ? <span className="block text-3xs text-dim">{halfModels(host) ?? countLabel(host.models, 'model')}</span> : null}
        </span>
        {unit.prebattleRules.length ? (
          <span className="text-xs text-discarded">{unit.prebattleRules.map(formationLabel).join(' · ')}</span>
        ) : null}
      </div>
      <div className="mt-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0 text-dim" />
            <span className="text-sm text-bone">
              {formationLabel(host.formation)}
              {host.formation === 'embarked' && transportName ? ` in ${transportName}` : ''}
            </span>
          </span>
          <span className="flex flex-wrap gap-1">
            {splittable ? (
              <Button
                ref={opener}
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
                disabled={moves.busy}
                aria-label={`Rejoin ${name}`}
                onClick={() => {
                  closePanel()
                  moves.move(row, { kind: 'split-unit', unitKey: host.key, split: null, playerId: army.playerId })
                }}
              >
                Rejoin unit
              </Button>
            ) : null}
            {choices.map(({ formation, command, refusal }) => {
              const returning = redeploying && formation === 'strategic-reserves'
              return (
                <Button
                  key={formation}
                  variant="outline"
                  size="xs"
                  disabled={moves.busy || refusal !== null}
                  aria-describedby={refusal ? `${reasonId}-${reasons.indexOf(refusal)}` : undefined}
                  aria-label={`${returning ? 'Redeploy' : 'Start'} ${name} ${returning ? 'into' : 'in'} ${formationLabel(formation)}`}
                  onClick={() => moves.move(row, command)}
                >
                  {formation === 'battlefield'
                    ? 'Put on the battlefield'
                    : `${returning ? 'Redeploy into' : 'Start in'} ${formationLabel(formation).toLocaleLowerCase()}`}
                </Button>
              )
            })}
          </span>
        </div>
        {reasons.map((reason, index) => (
          <p key={reason} id={`${reasonId}-${index}`} className="mt-1 px-0.5 text-3xs text-discarded">
            {reason}
          </p>
        ))}
      </div>
      {splitting && splittable ? (
        <SplitUnitPanel
          view={moves.view}
          army={army}
          unit={host}
          busy={moves.busy}
          onCancel={closePanel}
          onSave={(command) => {
            closePanel()
            moves.move(row, command)
          }}
        />
      ) : null}
      <GrantPicks army={army} unit={unit} row={row} moves={moves} />
      {canTransport(host) ? <TransportBoarding army={army} transport={host} units={units} row={row} moves={moves} /> : null}
      {refused ? <Problem className="mt-1 px-0.5 text-xs">{refused}</Problem> : null}
    </div>
  )
}

/**
 * For a rule that lets the player pick this unit as the battle begins for a deployment ability it lacks,
 * as Thunderhawk Insertion's Deep Strike, up to the rule's count across the army.
 */
function GrantPicks({ army, unit, row, moves }: { army: Army; unit: AttachedUnit<Army['units'][number]>; row: string; moves: Moves }) {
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

function formationRefusal(view: BattleView, command: FormationCommand): string | null {
  const player = view.players.find((candidate) => candidate.id === command.playerId)
  const refusal = player ? unitFormationRefusal(view, player, command) : null
  return refusal ? asSentence(refusal.message) : null
}

function TransportBoarding({
  army,
  transport,
  units,
  row,
  moves,
}: {
  army: Army
  transport: Army['units'][number]
  units: AttachedUnit<Army['units'][number]>[]
  row: string
  moves: Moves
}) {
  const reasonId = useId()
  const [open, setOpen] = useState(false)
  const name = transportLabel(army.units, transport.key) ?? transport.name
  // A battle recorded before units kept their datasheet reads the rule by its words.
  const built = army.roster?.built
  const pick = transport.entryId ? built?.picks?.find((candidate) => candidate.entryId === transport.entryId) : undefined
  const owner = built && transport.entryId ? datasheetUnit(pick?.catalogueId ?? built.catalogueId, transport.entryId) : null
  const passengers = units.filter((unit) => unit.host.embarkedIn === transport.key)
  const candidates = units.filter(
    (unit) =>
      !canTransport(unit.host) && !unit.joined.some(canTransport) && ![unit.host, ...unit.joined].some((member) => member.destroyed),
  )
  const canBoard = !transport.destroyed && transport.formation !== 'embarked'
  const aboard = transportAboard(
    transport,
    army.units.filter((unit) => unit.embarkedIn === transport.key),
  )

  return (
    <div className="mt-2 border-t border-edge px-0.5 pt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-dim">Transport</span>
        {candidates.length && canBoard ? (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<Button variant="outline" size="xs" aria-label={`Embark units in ${name}`} />}>
              Embark units
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-[min(28rem,70dvh)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto">
              <PopoverTitle>Embark in {name}</PopoverTitle>
              <PopoverDescription>
                {aboard === null ? 'Model capacity unavailable for this roster.' : `${aboard} aboard`}
              </PopoverDescription>
              <div className="space-y-1.5">
                {candidates.map((unit) => {
                  const embarked = unit.host.embarkedIn === transport.key
                  const members = [unit.host, ...unit.joined]
                  const models = members.reduce((total, member) => total + member.alive, 0)
                  const command: FormationCommand = {
                    kind: 'set-unit-formation',
                    unitKey: unit.host.key,
                    formation: embarked ? 'battlefield' : 'embarked',
                    ...(embarked ? {} : { transportKey: transport.key }),
                    playerId: army.playerId,
                  }
                  const refusal = formationRefusal(moves.view, command)
                  return (
                    <div key={unit.host.key} className="flex items-center justify-between gap-2 border-b border-edge py-1.5">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-bone">{reserveUnitLabel(army.units, unit)}</p>
                        <p className="text-3xs text-dim">{countLabel(models, 'model')}</p>
                        {refusal ? (
                          <p id={`${reasonId}-${unit.host.key}`} className="text-3xs text-discarded">
                            {refusal}
                          </p>
                        ) : null}
                      </div>
                      <Button
                        variant={embarked ? 'secondary' : 'outline'}
                        size="xs"
                        disabled={moves.busy || refusal !== null}
                        aria-describedby={refusal ? `${reasonId}-${unit.host.key}` : undefined}
                        aria-label={`${embarked ? 'Disembark' : 'Embark'} ${reserveUnitLabel(army.units, unit)} ${embarked ? 'from' : 'in'} ${name}`}
                        onClick={() => moves.move(row, command)}
                      >
                        {embarked ? 'Remove' : 'Embark'}
                      </Button>
                    </div>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
      {transport.transportAbility && army.roster?.built ? (
        <SummaryById catalogueId={army.roster.built.catalogueId} id={transport.transportAbility} className="mt-1 text-xs" />
      ) : transport.transportRule ? (
        owner ? (
          <DatasheetUnit.Provider value={owner}>
            <SummaryByName name="Transport" className="mt-1 text-xs" />
          </DatasheetUnit.Provider>
        ) : (
          <RuleText text={transport.transportRule} className="mt-1 text-xs" />
        )
      ) : null}
      <p className="mt-1 text-xs text-dim">{aboard === null ? 'Model capacity unavailable' : `${aboard} embarked`}</p>
      {passengers.length ? (
        <p className="mt-2 text-xs text-bone">Embarked: {passengers.map((unit) => reserveUnitLabel(army.units, unit)).join(', ')}</p>
      ) : null}
    </div>
  )
}
