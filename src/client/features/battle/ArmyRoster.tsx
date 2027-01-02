import { Calculator, ChevronLeft, Minus, Plus, Scroll, Shield } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { armyAction } from './armyAction'
import { ControlTooltip } from '../../components/ControlTooltip'
import { memo, useCallback, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import type { Command, UnitState } from '../../../core/battle'
import { casualtyOutcome, onTheTable, transportLabel } from '../../../core/battleUnits'
import { battleUnitCounts } from '../../../core/attachedUnits'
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
import { useUnitSheets } from './unitSheets'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { storedBattleToken } from '../../../contracts/battles'
import type { unitPickClock } from '../../../core/unitChoicePicks'
import { fadeX } from '../../scrollEdges'

type Props = {
  army: Army
  side: Pick<Side, 'index' | 'isViewer' | 'warlord'>
  onSimulate: (selection: BattleCombatSelection) => void
  finished: boolean
  actionable: boolean
  pending: boolean
  blocked?: boolean
  send: SendCommand
  token: string
  /** The round a running battle is in, which an army-wide pick on a datasheet records this round's use for; 0 records none. */
  choiceRound?: number
  /** Draws what opens from the army as full rows, where the army has a dialog to itself. */
  rows?: boolean
  battle?: Parameters<typeof unitPickClock>[0]
}

type CasualtyCommand = Parameters<typeof casualtyOutcome>[1]
type Press = (command: CasualtyCommand) => void

type UnitControls = {
  playerId: Army['playerId']
  /** What an embarked unit rides in, by name. */
  transport?: string | undefined
  actionable: boolean
  pending: boolean
  blocked: boolean
  send: (command: Command) => void
  press: Press
}

/**
 * Casualty presses shown before the service answers, each still its own queued command; one the service
 * refuses, or that the screen already worked out on this device, leaves the overlay, or it would count
 * twice.
 */
function usePendingCasualties(units: UnitState[], send: SendCommand) {
  const [presses, setPresses] = useState<{ id: number; command: CasualtyCommand }[]>([])
  const nextId = useRef(0)
  const press: Press = useCallback(
    (command) => {
      const id = nextId.current++
      setPresses((current) => [...current, { id, command }])
      const settled = () => setPresses((current) => current.filter((candidate) => candidate.id !== id))
      send(command, { blocking: false, shown: settled, complete: settled })
    },
    [send],
  )
  const shown = presses.length
    ? units.map((unit) =>
        presses
          .filter(({ command }) => command.unitKey === unit.key)
          .reduce((folded, { command }) => Object.assign({}, folded, casualtyOutcome(folded, command)), unit),
      )
    : units
  return { units: shown, press }
}

/** Either seated side can record either army's losses. Memoized, as most commands leave an army's units as they were. */
export const ArmyRoster = memo(function ArmyRoster({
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
  rows = false,
  battle,
}: Props) {
  const [open, setOpen] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [seek, setSeek] = useState<{ key: string; line: number; press: number } | null>(null)
  const [destroyedOpen, setDestroyedOpen] = useState(false)
  const { units, press } = usePendingCasualties(army.units, send)
  const roster = army.roster
  const { patrol, picked, patrolSheet, readable } = useUnitSheets(army)
  const stored = storedBattleToken(token)
  const { playerId } = army
  const simulate = useCallback(
    (unitKey?: string) => {
      setOpen(false)
      onSimulate({ playerId, unitKey })
    },
    [onSimulate, playerId],
  )
  const select = useCallback((unitKey: string) => {
    setSelectedKey(unitKey)
    setSeek(null)
  }, [])
  const seekLine = useCallback((unitKey: string, line: number) => {
    setSelectedKey(unitKey)
    setSeek((last) => ({ key: unitKey, line, press: (last?.press ?? 0) + 1 }))
  }, [])
  if (!roster) return null

  const models = {
    standing: units.reduce((total, unit) => total + unit.alive, 0),
    total: units.reduce((total, unit) => total + unit.models, 0),
  }
  const standing = battleUnitCounts(units).standing
  const lost = units.filter((unit) => unit.destroyed)
  const sheets = units.some(readable)
  const selected = units.find((unit) => unit.key === selectedKey && readable(unit)) ?? null
  const selectedPatrolSheet = selected && patrolSheet(selected)
  const canSimulate = (unit: UnitState) => picked(unit) && (finished || !unit.destroyed)
  const unitProps = { playerId: army.playerId, actionable, pending: pending || blocked, blocked, send, press }
  // Allies field one Warlord between them, so only the list whose Warlord leads the side wears the crown.
  const leads = (side.warlord ?? army.playerId) === army.playerId
  const card = (unit: UnitState, inUnit = false) => (
    <BattleUnit
      key={unit.key}
      {...unitProps}
      unit={unit}
      transport={(unit.embarkedIn && transportLabel(units, unit.embarkedIn)) || undefined}
      warlord={leads && unit.warlord === true}
      inUnit={inUnit}
      selected={unit.key === selected?.key}
      onSelect={readable(unit) ? select : undefined}
      onSeek={readable(unit) ? seekLine : undefined}
      onSimulate={canSimulate(unit) ? simulate : undefined}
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
      {lost.length ? (
        <Section title="Destroyed" count={lost.length} open={destroyedOpen} onOpenChange={setDestroyedOpen}>
          <div className="phone-bleed">{halvesTogether(lost, (unit) => unit).map((unit) => card(unit))}</div>
        </Section>
      ) : null}
    </div>
  ) : unitless(army) ? (
    <p className="text-sm text-dim">{NO_UNITS}</p>
  ) : (
    <pre
      ref={fadeX}
      className="overflow-auto rounded-lg border border-edge bg-sunken p-3 font-rules text-sm whitespace-pre-wrap select-text"
    >
      {roster.text}
    </pre>
  )

  const action = armyAction(rows)
  const counts = army.units.length ? (
    <>
      <span data-army-units>
        {standing}/{army.unitCount}
      </span>{' '}
      units ·{' '}
      <span data-army-models>
        {models.standing}/{models.total}
      </span>{' '}
      models
    </>
  ) : null

  return (
    <>
      <div
        className={rows ? 'phone-bleed divide-y divide-edge border-b border-edge' : 'mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1'}
      >
        <button type="button" className={action.className} onClick={() => setOpen(true)} aria-label={`Units: ${roster.name}`}>
          {action.face(Shield, 'Units', counts)}
        </button>
        {stored ? (
          <Link
            to="/rosters/$id"
            params={{ id: army.playerId }}
            search={{ battle: stored }}
            className={action.className}
            aria-label={`Roster: ${roster.name}`}
          >
            {action.face(Scroll, 'Roster', 'The list as it was brought')}
          </Link>
        ) : null}
        {actionable && !finished && !side.isViewer ? <ArmyThreats army={army} side={side} token={stored} asRow={rows} /> : null}
        {units.some(canSimulate) ? (
          <button type="button" className={action.className} onClick={() => simulate()} aria-label={`Simulate ${army.playerName}'s combat`}>
            {action.face(Calculator, 'Simulate', 'Try its units in combat')}
          </button>
        ) : null}
      </div>
      {counts && !rows ? <p className="readout mt-1 text-2xs text-dim">{counts}</p> : null}

      <BattlePromptDialog
        sheet="tall"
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
            <div className="grid min-h-0 flex-auto grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] min-[860px]:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
              <DialogBody data-army-list className={`min-[860px]:border-r min-[860px]:border-edge ${selected ? 'max-[859px]:hidden' : ''}`}>
                {list}
              </DialogBody>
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
                    choicesBlocked={blocked}
                    {...(battle ? { battle } : {})}
                    token={token}
                    recordChoice={
                      army.played && actionable && !finished && !pending && choiceRound > 0
                        ? (rule, change, unitKey) =>
                            send({
                              kind: 'use-army-choice',
                              ...rule,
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
})

/** Memoized, as a casualty changes one unit of the army's list. */
const BattleUnit = memo(function BattleUnit({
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
  onSelect?: (unitKey: string) => void
  onSeek?: (unitKey: string, line: number) => void
  onSimulate?: (unitKey: string) => void
  unit: UnitState
  warlord: boolean
  inUnit: boolean
} & UnitControls) {
  const { actionable } = controls
  // A bodyguard unit kept in its block for the characters who joined it is only a name; bringing it back is the Destroyed shelf's.
  const fallen = inUnit && unit.destroyed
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
      onSelect={onSelect && (() => onSelect(unit.key))}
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
              onClick={() => onSimulate(unit.key)}
            >
              <Calculator aria-hidden />
            </Button>
          </ControlTooltip>
        ) : undefined
      }
      status={
        fallen ? (
          <DestroyedTag />
        ) : worthSaying ? (
          <UnitStatus {...controls} unit={unit} onSeek={onSeek && ((line) => onSeek(unit.key, line))} />
        ) : undefined
      }
    />
  )
})

/** Expose model and wound controls only where the frozen unit has those counts; the domain decides whether a wound removes a model. */
function UnitStatus({
  unit,
  playerId,
  transport,
  actionable,
  pending,
  blocked,
  send,
  press,
  onSeek,
}: { unit: UnitState; onSeek?: (line: number) => void } & UnitControls) {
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
      {onTheTable(unit) ? null : (
        <span className={`${OUTLINE_TAG} shrink-0 border-edge text-dim`}>
          {formationLabel(unit.formation)}
          {unit.embarkedIn ? ` in ${transport ?? 'transport'}` : ''}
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
 * `whole` rather than `left === of`: a squad's front model can be back to full wounds with others already
 * dead, leaving nothing to heal.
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
