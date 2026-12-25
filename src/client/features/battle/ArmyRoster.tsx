import { Calculator, ChevronLeft, Minus, Plus, Scroll, Shield } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ControlTooltip } from '../../components/ControlTooltip'
import { useRef, useState } from 'react'
import { Button, buttonVariants } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { casualtyOutcome, type Command, onTheTable, transportLabel, type UnitState } from '../../../core/battle'
import { battleUnitCounts } from '../../../core/attachedUnits'
import { fieldedPatrolUnit, patrolIdOf } from '../../../core/combatPatrol'
import { heldWargearName } from '../../../core/unitSplit'
import type { SendCommand } from './useCommand'
import { armyShelves, halvesTogether } from './armyUnits'
import { type Army, NO_UNITS, type Side, unitless } from '../../sides'
import { ArmyIdentity } from './ArmyIdentity'
import { Section } from '../rosters/builder/Section'
import { UnitCard } from '../rosters/builder/UnitCard'
import { AttachedUnitBlock } from '../rosters/builder/AttachedUnitBlock'
import { unitRoleRows } from '../rosters/builder/shelves'
import { formationLabel } from './setup/chrome'
import type { BattleCombatSelection } from '../simulator/BattleCombatDialog'
import { tint } from './battleTints'
import { ArmyLoadout, standingWargearCounts } from './ArmyLoadout'
import { ArmyThreats } from './ArmyThreats'
import { PatrolLoadout } from './PatrolLoadout'
import { combatPatrolQuery } from '../../queries'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { storedBattleToken } from '../../../contracts/battles'
import type { unitPickClock } from '../../../core/unitChoicePicks'

type Props = {
  army: Army
  side: Side
  onSimulate: (selection: BattleCombatSelection) => void
  /** A finished battle simulates every unit, destroyed ones included. */
  finished: boolean
  /** Casualties are recorded only while the battle is running. */
  actionable: boolean
  pending: boolean
  /** A parked prompt holds every battle-changing control, casualties included, until it is resumed or closed. */
  blocked?: boolean
  send: SendCommand
  /** The battle whose frozen copy of this army the Roster link opens. */
  token: string
  /** The round a running battle is in, which an army-wide pick on a datasheet records this round's use for; 0 records none. */
  choiceRound?: number
  /** The battle's moment and seats, and whose turn it ended in, which a unit's own pick on its datasheet is read against. */
  battle?: Parameters<typeof unitPickClock>[0]
}

type CasualtyCommand = Parameters<typeof casualtyOutcome>[1]
type Press = (command: CasualtyCommand) => void

/** What every unit row needs to show and record its losses. */
type UnitControls = {
  army: Army
  actionable: boolean
  pending: boolean
  blocked: boolean
  send: (command: Command) => void
  press: Press
}

/**
 * Casualty presses shown before the service answers, so a squad can be counted down
 * tap after tap. Each press is still its own queued command; one the service refuses
 * leaves the overlay and the count falls back to the authoritative screen. A press the
 * screen worked out on this device already shows leaves it too, or it would count twice.
 */
function usePendingCasualties(units: UnitState[], send: SendCommand) {
  const [presses, setPresses] = useState<{ id: number; command: CasualtyCommand }[]>([])
  const nextId = useRef(0)
  const press: Press = (command) => {
    const id = nextId.current++
    setPresses((current) => [...current, { id, command }])
    const settled = () => setPresses((current) => current.filter((candidate) => candidate.id !== id))
    send(command, { blocking: false, shown: settled, complete: settled })
  }
  const shown = presses.length
    ? units.map((unit) =>
        presses
          .filter(({ command }) => command.unitKey === unit.key)
          .reduce((folded, { command }) => Object.assign({}, folded, casualtyOutcome(folded, command)), unit),
      )
    : units
  return { units: shown, press }
}

/** Show the frozen roster from the battle log in place, with current losses; either seated side can record either army’s losses. */
export function ArmyRoster({
  army,
  side,
  finished,
  actionable,
  pending,
  blocked = false,
  send,
  onSimulate,
  token,
  choiceRound = 0,
  battle,
}: Props) {
  const [open, setOpen] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [seek, setSeek] = useState<{ key: string; line: number; press: number } | null>(null)
  const [destroyedOpen, setDestroyedOpen] = useState(false)
  const { units, press } = usePendingCasualties(army.units, send)
  const roster = army.roster
  // None for an army whose rules version retired, which keeps no patrol, so its units show what the battle recorded.
  const patrolId = roster?.frozenRules ? null : patrolIdOf(roster?.built)
  const { data: patrol } = useQuery(combatPatrolQuery(roster?.built?.catalogueId ?? '', patrolId))
  const stored = storedBattleToken(token)
  if (!roster) return null

  const models = {
    standing: units.reduce((total, unit) => total + unit.alive, 0),
    total: units.reduce((total, unit) => total + unit.models, 0),
  }
  const standing = battleUnitCounts(units).standing
  const lost = units.filter((unit) => unit.destroyed)
  const picked = (unit: UnitState) => Boolean(roster.built?.picks?.length && unit.entryId)
  const patrolSheet = (unit: UnitState) => fieldedPatrolUnit(patrol, unit)?.sheet
  const readable = (unit: UnitState) => picked(unit) || Boolean(patrolSheet(unit))
  const sheets = units.some(readable)
  const selected = units.find((unit) => unit.key === selectedKey && readable(unit)) ?? null
  const selectedPatrolSheet = selected && patrolSheet(selected)
  const canSimulate = (unit: UnitState) => picked(unit) && (finished || (!unit.destroyed && onTheTable(unit)))
  const simulate = (unitKey?: string) => {
    setOpen(false)
    onSimulate({ playerId: army.playerId, unitKey })
  }
  const unitProps: UnitControls = { army, actionable, pending, blocked, send, press }
  // Allies field one Warlord between them, so only the list whose Warlord leads the side wears the crown.
  const leads = (side.warlord ?? army.playerId) === army.playerId
  const card = (unit: UnitState, inUnit = false) => (
    <BattleUnit
      key={unit.key}
      {...unitProps}
      unit={unit}
      warlord={leads && unit.warlord === true}
      inUnit={inUnit}
      selected={unit.key === selected?.key}
      onSelect={
        readable(unit)
          ? () => {
              setSelectedKey(unit.key)
              setSeek(null)
            }
          : undefined
      }
      onSeek={
        readable(unit)
          ? (line) => {
              setSelectedKey(unit.key)
              setSeek((last) => ({ key: unit.key, line, press: (last?.press ?? 0) + 1 }))
            }
          : undefined
      }
      onSimulate={canSimulate(unit) ? () => simulate(unit.key) : undefined}
    />
  )
  const list = units.length ? (
    <div>
      {armyShelves(units, leads).map(({ id, plural, count, entries }) => (
        // The dialog's body names its padding as `--gutter`, so on a phone the shelves' rules run to its edges, as on a page.
        <Section key={id} title={plural} count={count}>
          <div className="phone-bleed">
            {entries.map(([host, ...joined]) =>
              joined.length ? (
                <AttachedUnitBlock key={host!.key} name={host!.name} nickname={host!.unit.nickname} bodyguard={card(host!.unit, true)}>
                  {joined.map((member) => card(member.unit, true))}
                </AttachedUnitBlock>
              ) : (
                card(host!.unit)
              ),
            )}
          </div>
        </Section>
      ))}
      {/*
       * Off the shelves and under them: a unit that is gone is not part of the
       * army being read any more, and it is kept only so a mistaken loss can be
       * taken back.
       */}
      {lost.length ? (
        <Section title="Destroyed" count={lost.length} open={destroyedOpen} onOpenChange={setDestroyedOpen}>
          <div className="phone-bleed">{halvesTogether(lost, (unit) => unit).map((unit) => card(unit))}</div>
        </Section>
      ) : null}
    </div>
  ) : unitless(army) ? (
    <p className="text-sm text-dim">{NO_UNITS}</p>
  ) : (
    <pre className="overflow-auto rounded-lg border border-edge bg-sunken p-3 font-rules text-sm whitespace-pre-wrap select-text">
      {roster.text}
    </pre>
  )

  return (
    <>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        {/* Units is the army as it stands on the table; Roster is the list as it was fielded, with its points and wargear. */}
        <Button variant="secondary" size="xs" onClick={() => setOpen(true)} aria-label={`Units: ${roster.name}`}>
          <Shield aria-hidden /> Units
        </Button>
        {stored ? (
          <Link
            to="/rosters/$id"
            params={{ id: army.playerId }}
            search={{ battle: stored }}
            className={buttonVariants({ variant: 'secondary', size: 'xs' })}
            aria-label={`Roster: ${roster.name}`}
          >
            <Scroll aria-hidden /> Roster
          </Link>
        ) : null}
        {/* Read across the table mid-game, so only an opposing army in a running battle offers it. */}
        {actionable && !finished && !side.isViewer ? <ArmyThreats army={army} side={side} token={stored} /> : null}
        {units.some(canSimulate) ? (
          <Button variant="secondary" size="xs" onClick={() => simulate()} aria-label={`Simulate ${army.playerName}'s combat`}>
            <Calculator aria-hidden /> Simulate
          </Button>
        ) : null}
      </div>
      {/* What is left of it, so the number worth glancing at needs no dialog to read. */}
      {army.units.length ? (
        <p className="readout mt-1 text-2xs text-dim">
          <span data-army-units>
            {standing}/{army.unitCount}
          </span>{' '}
          units ·{' '}
          <span data-army-models>
            {models.standing}/{models.total}
          </span>{' '}
          models
        </p>
      ) : null}

      <BattlePromptDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          // Minimizing keeps the unit being read; closing starts the next look from the army.
          if (!next) setSelectedKey(null)
        }}
        minimizedLabel={`${army.playerName}'s units`}
        resumeLabel="Return to units"
      >
        <BattleDialogContent data-army-roster size={sheets ? 'lg' : 'md'} fill={sheets} className={tint(side.index).border}>
          <DialogHeader className={`flex-row items-center gap-2 py-3 ${selected ? 'max-[859px]:pl-2' : ''}`}>
            {selected ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 min-[860px]:hidden"
                aria-label={`Back to ${army.playerName}'s units`}
                onClick={() => setSelectedKey(null)}
              >
                <ChevronLeft aria-hidden />
              </Button>
            ) : null}
            <div className="min-w-0 space-y-1.5">
              {/* A compact screen shows the datasheet without its card, so the header names the unit and the army it is in. */}
              <DialogTitle className="truncate">
                <span className={selected ? 'max-[859px]:hidden' : ''}>{army.playerName}'s units</span>
                {selected ? <span className="min-[860px]:hidden">{selected.name}</span> : null}
              </DialogTitle>
              <DialogDescription render={<div />}>
                <ArmyIdentity army={army} leading={roster.name} className={selected ? 'max-[859px]:hidden' : ''} />
                {selected ? <span className="block truncate text-2xs text-dim min-[860px]:hidden">{roster.name}</span> : null}
              </DialogDescription>
            </div>
          </DialogHeader>

          {sheets ? (
            /*
             * The army and the selected unit's datasheet side by side where there is
             * room, so reading a datasheet never moves the list. A compact screen shows
             * one at a time.
             */
            <div className="grid min-h-0 flex-auto grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] min-[860px]:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <DialogBody data-army-list className={`min-[860px]:border-r min-[860px]:border-edge ${selected ? 'max-[859px]:hidden' : ''}`}>
                {list}
              </DialogBody>
              {/* Keyed so another unit's datasheet starts from the top. */}
              <DialogBody key={selected?.key} data-army-detail className={selected ? 'p-0' : 'max-[859px]:hidden'}>
                {selected && selectedPatrolSheet ? (
                  <PatrolLoadout
                    catalogueId={roster.built!.catalogueId}
                    sheet={selectedPatrolSheet}
                    patrol={patrol}
                    unit={selected}
                    seek={seek?.key === selected.key ? seek : undefined}
                  />
                ) : selected ? (
                  <ArmyLoadout
                    army={{ ...army, units }}
                    unit={selected}
                    seek={seek?.key === selected.key ? seek : undefined}
                    choiceRound={choiceRound}
                    {...(battle ? { battle } : {})}
                    token={token}
                    recordChoice={
                      army.played && actionable && !finished && !blocked && !pending && choiceRound > 0
                        ? (rule, change, unitKey) =>
                            send({
                              kind: 'use-army-choice',
                              rule,
                              ...change,
                              ...(unitKey === undefined ? {} : { unitKey }),
                              playerId: army.playerId,
                            })
                        : undefined
                    }
                  />
                ) : (
                  <p className="py-8 text-center text-sm text-dim">Select a unit to see its datasheet.</p>
                )}
              </DialogBody>
            </div>
          ) : (
            <DialogBody>{list}</DialogBody>
          )}
        </BattleDialogContent>
      </BattlePromptDialog>
    </>
  )
}

function BattleUnit({
  unit,
  warlord,
  inUnit,
  selected,
  onSelect,
  onSeek,
  onSimulate,
  ...controls
}: {
  selected: boolean
  onSelect?: () => void
  /** Opens the unit's datasheet at the wargear of one of its model lines. */
  onSeek?: (line: number) => void
  onSimulate?: () => void
  unit: UnitState
  warlord: boolean
  /** Drawn inside its attached unit's block, which already shows the units it joined. */
  inUnit: boolean
} & UnitControls) {
  const { actionable } = controls
  // A bodyguard unit kept in its block for the characters who joined it is only a name; bringing it back is the Destroyed shelf's.
  const fallen = inUnit && unit.destroyed
  // A whole unit on the table with nothing to press has nothing to report, so it says nothing.
  const worthSaying = actionable || unit.destroyed || unit.alive < unit.models || unit.damage > 0 || !onTheTable(unit)

  return (
    <UnitCard
      unit={{
        entryId: unit.entryId ?? unit.key,
        name: unit.name,
        wargear: standingWargearCounts(unit).map((piece) => ({ ...piece, name: heldWargearName(piece) })),
        attachment: null,
        enhancements: unit.enhancements ?? [],
        upgrades: unit.upgrades ?? [],
      }}
      warlord={warlord}
      nickname={unit.nickname}
      note={unit.note}
      custom={Boolean(unit.custom)}
      selected={selected}
      onSelect={onSelect}
      joined={inUnit ? unitRoleRows(unit.joined ?? []) : (unit.joined ?? [])}
      editable={false}
      fallen={fallen}
      tools={
        // A crossed-off bodyguard is simulated from the Destroyed shelf, where it is drawn whole.
        onSimulate && !fallen ? (
          <ControlTooltip label={`Simulate ${unit.name}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-my-1 text-faint hover:text-bone"
              aria-label={`Simulate ${unit.name}`}
              onClick={onSimulate}
            >
              <Calculator aria-hidden />
            </Button>
          </ControlTooltip>
        ) : undefined
      }
      status={fallen ? <DestroyedTag /> : worthSaying ? <UnitStatus {...controls} unit={unit} onSeek={onSeek} /> : undefined}
    />
  )
}

/** Expose model and wound controls only where the frozen unit has those counts; the domain decides whether a wound removes a model. */
function UnitStatus({
  unit,
  army,
  actionable,
  pending,
  blocked,
  send,
  press,
  onSeek,
}: { unit: UnitState; onSeek?: (line: number) => void } & UnitControls) {
  const { units, playerId } = army
  const mark = (destroyed: boolean) => press({ kind: 'set-unit', unitKey: unit.key, destroyed, playerId })
  // The wounds a squad still has are the front model's; the ones behind it are whole.
  const wounds = unit.wounds ? unit.wounds - unit.damage : 0

  if (unit.destroyed) {
    return (
      <>
        <DestroyedTag />
        {actionable ? (
          <Button
            variant="secondary"
            size="xs"
            className="ml-auto shrink-0"
            aria-label={`Bring ${unit.name} back`}
            disabled={blocked}
            onClick={() => mark(false)}
          >
            Bring back
          </Button>
        ) : null}
      </>
    )
  }

  return (
    <>
      {/* Where a unit is, when it is anywhere but on the table. */}
      {onTheTable(unit) ? null : (
        <span className={`${OUTLINE_TAG} shrink-0 border-edge text-dim`}>
          {formationLabel(unit.formation)}
          {unit.embarkedIn ? ` in ${transportLabel(units, unit.embarkedIn) ?? 'transport'}` : ''}
        </span>
      )}
      {actionable && !onTheTable(unit) ? (
        <Button
          variant="outline"
          size="xs"
          className="shrink-0"
          aria-label={`${unit.formation === 'embarked' ? 'Disembark' : 'Set up'} ${unit.name} on the battlefield`}
          disabled={pending}
          onClick={() => send({ kind: 'set-unit-formation', unitKey: unit.key, formation: 'battlefield', playerId })}
        >
          {unit.formation === 'embarked' ? 'Disembark' : 'Arrive'}
        </Button>
      ) : null}
      {unit.modelLines && unit.lines ? (
        // The rows below change the count; this keeps the whole unit readable at a glance.
        <span className="flex shrink-0 items-center gap-1.5">
          <Readout noun="models" left={unit.alive} of={unit.models} />
        </span>
      ) : (
        <>
          {unit.models > 1 ? (
            <Counter
              noun="models"
              left={unit.alive}
              of={unit.models}
              whole={unit.alive === unit.models}
              actionable={actionable}
              disabled={blocked}
              removeLabel={`Remove a model from ${unit.name}`}
              returnLabel={`Return a model to ${unit.name}`}
              onStep={(delta) => press({ kind: 'wound-unit', unitKey: unit.key, delta, playerId })}
            />
          ) : null}
          {unit.wounds && unit.wounds > 1 ? (
            <Counter
              noun="wounds"
              left={wounds}
              of={unit.wounds}
              whole={unit.alive === unit.models && unit.damage === 0}
              actionable={actionable}
              disabled={blocked}
              removeLabel={`Take a wound off ${unit.name}`}
              returnLabel={`Heal a wound on ${unit.name}`}
              onStep={(delta) => press({ kind: 'damage-unit', unitKey: unit.key, delta, playerId })}
            />
          ) : null}
        </>
      )}
      {actionable ? (
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto shrink-0 text-dim hover:bg-destructive/10 hover:text-destructive"
          aria-label={`Mark ${unit.name} destroyed`}
          disabled={blocked}
          onClick={() => mark(true)}
        >
          Destroyed
        </Button>
      ) : null}
      {unit.modelLines && unit.lines ? (
        <ModelLines
          unit={unit}
          lines={unit.modelLines}
          standing={unit.lines}
          actionable={actionable}
          blocked={blocked}
          press={press}
          playerId={playerId}
          onSeek={onSeek}
        />
      ) : null}
    </>
  )
}

/** One row per kind of model, so a squad records which of its sergeant, specialists and troopers fell. */
function ModelLines({
  unit,
  lines,
  standing,
  actionable,
  blocked,
  press,
  playerId,
  onSeek,
}: {
  unit: UnitState
  lines: NonNullable<UnitState['modelLines']>
  standing: NonNullable<UnitState['lines']>
  actionable: boolean
  blocked: boolean
  press: Press
  playerId: Army['playerId']
  onSeek?: (line: number) => void
}) {
  return (
    <ul data-model-lines className="flex w-full min-w-0 flex-col gap-1.5">
      {lines.map((line, at) => {
        // A split unit's half keeps the lines of the models its other half took, so a line's place names the same models on both.
        if (!line.models) return null
        const { alive, damage } = standing[at]!
        const wounds = line.wounds ?? unit.wounds
        const rowClassName = `flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 ${alive ? '' : 'text-dim'}`
        return (
          // oxlint-disable-next-line react/no-array-index-key -- The log names a model line by its position, which never changes.
          <li key={at} data-model-line={line.name} className={rowClassName}>
            <span className="min-w-0 flex-1 basis-40">
              {onSeek ? (
                <button
                  type="button"
                  className={`text-left text-xs font-medium underline-offset-2 hover:underline ${alive ? '' : 'line-through'}`}
                  aria-label={`Show the ${line.name} in ${unit.name}'s datasheet`}
                  onClick={() => onSeek(at)}
                >
                  {line.name}
                </button>
              ) : (
                <span className={`text-xs font-medium ${alive ? '' : 'line-through'}`}>{line.name}</span>
              )}
              {line.wargear.length ? (
                <span className="block truncate text-2xs text-dim">
                  {/* A piece not carried one each, such as one storm bolter among four, says how many so it isn't read as everyone's. */}
                  {line.wargear
                    .map((piece) =>
                      piece.count === line.models && !piece.either ? piece.name : `${piece.count}× ${heldWargearName(piece)}`,
                    )
                    .join(', ')}
                </span>
              ) : null}
            </span>
            <Counter
              noun={line.models === 1 ? 'model' : 'models'}
              left={alive}
              of={line.models}
              whole={alive === line.models}
              actionable={actionable}
              disabled={blocked}
              removeLabel={`Remove a model from ${line.name} in ${unit.name}`}
              returnLabel={`Return a model to ${line.name} in ${unit.name}`}
              onStep={(delta) => press({ kind: 'wound-unit', unitKey: unit.key, delta, line: at, playerId })}
            />
            {wounds && wounds > 1 ? (
              <Counter
                noun="wounds"
                left={alive ? wounds - damage : 0}
                of={wounds}
                whole={alive === line.models && damage === 0}
                actionable={actionable}
                disabled={blocked || !alive}
                removeLabel={`Take a wound off ${line.name} in ${unit.name}`}
                returnLabel={`Heal a wound on ${line.name} in ${unit.name}`}
                onStep={(delta) => press({ kind: 'damage-unit', unitKey: unit.key, delta, line: at, playerId })}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * One count of what a unit has left, and the two presses that change it.
 *
 * `whole` rather than `left === of`, because a squad's front model can be back to
 * full wounds with three of its fellows already dead, and there is nothing left to
 * heal on it.
 */
function Counter({
  noun,
  left,
  of,
  whole,
  actionable,
  disabled,
  removeLabel,
  returnLabel,
  onStep,
}: {
  noun: string
  left: number
  of: number
  whole: boolean
  actionable: boolean
  disabled: boolean
  removeLabel: string
  returnLabel: string
  onStep: (delta: number) => void
}) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {actionable ? (
        <Button variant="outline" size="icon-xs" aria-label={removeLabel} disabled={disabled} onClick={() => onStep(-1)}>
          <Minus aria-hidden />
        </Button>
      ) : null}
      <Readout noun={noun} left={left} of={of} />
      {actionable ? (
        <Button variant="outline" size="icon-xs" disabled={disabled || whole} aria-label={returnLabel} onClick={() => onStep(1)}>
          <Plus aria-hidden />
        </Button>
      ) : null}
    </span>
  )
}

function Readout({ noun, left, of }: { noun: string; left: number; of: number }) {
  return (
    <>
      <span data-count={noun} className="readout text-xs font-semibold">
        {left}/{of}
      </span>
      <span className="text-2xs text-dim">{noun}</span>
    </>
  )
}

const DestroyedTag = () => <span className={`${OUTLINE_TAG} shrink-0 border-destructive/50 text-destructive`}>Destroyed</span>
