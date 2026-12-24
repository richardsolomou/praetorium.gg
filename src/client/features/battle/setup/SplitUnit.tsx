import { useQuery } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { attachedUnits } from '../../../../core/attachedUnits'
import { canTransport, type Command, fieldedPlace, isFirstHalf, type SubmittedUnit, transportLabel } from '../../../../core/battle'
import type { BattleView } from '../../../../core/battleView'
import { evenSplit, splittingTransports, type UnitSplit, unitSplitRefusal } from '../../../../core/unitSplit'
import { nicknamedUnit } from '../../../../core/unitNotes'
import { sameWargear } from '../../../../core/wargearNames'
import { Stepper } from '../../../components/Stepper'
import type { Army } from '../../../sides'
import { CHOOSABLE, CHOSEN } from './chrome'
import { asSentence, formatList } from '../../../text'
import { armyCombatantsQuery, fieldedPlacement } from '../armyPickSources'

export type SplitCommand = Extract<Command, { kind: 'split-unit' }>
type Unit = Army['units'][number]

/** Whether the setup may still split units or put them back together, which the first-turn roll ends. */
export const splitsOpen = (view: Pick<BattleView, 'status' | 'firstPlayerId'>) => view.status === 'setup' && view.firstPlayerId === null

/** The transports whose rule splits this whole unit, empty where it is a half or its army has none. */
export const transportsSplitting = (army: Army, unit: Unit) =>
  unit.splitFrom || unit.models < 2 || canTransport(unit) ? [] : splittingTransports(army.units, unit)

/** A half's models in words, by the kinds the list tells apart. */
export function halfModels(half: Unit): string | null {
  const kinds = half.modelLines?.flatMap((line) => (line.models ? [`${line.models}× ${line.name}`] : []))
  return kinds?.length ? kinds.join(', ') : null
}

/** How the unit opens in the panel: as it is split now, or on an even split the transport has room for, with who joined it where they fit. */
function openingSplit(army: Army, unit: Unit, original: SubmittedUnit, refused: (split: UnitSplit) => boolean): UnitSplit {
  const joined = attachedUnits(army.units, unit.key).filter((member) => member.key !== unit.key)
  if (isFirstHalf(unit) && unit.embarkedIn) {
    const other = army.units.find((candidate) => candidate.splitFrom?.key === unit.key && candidate.key !== unit.key)
    const keeps = other?.splitFrom?.without ? 1 : unit.splitFrom?.without ? 2 : undefined
    return {
      transportKey: unit.embarkedIn,
      models: unit.modelLines?.map((line) => line.models) ?? [unit.models],
      joined: joined.map((member) => member.key),
      ...(keeps ? { keeps } : {}),
    }
  }
  const even = evenSplit(original)
  const sizes = original.modelLines?.map((line) => line.models) ?? [original.models]
  const splits = splittingTransports(army.units, original).flatMap((transport) =>
    [even, sizes.map((size, at) => size - even[at]!)].map((models): UnitSplit => ({
      transportKey: transport.key,
      models,
      joined: [],
      ...(transport.splitsUnit?.oneHalfKeeps ? { keeps: 1 as const } : {}),
    })),
  )
  // Who joined the unit rides with the half in the transport where there is room, those attached to each other together.
  let opening = splits.find((split) => !refused(split)) ?? splits[0]!
  for (const member of joined.filter(({ attachedTo }) => attachedTo === unit.key)) {
    const riding = { ...opening, joined: opening.joined.concat(partyOf(army, member)) }
    if (!refused(riding)) opening = riding
  }
  return opening
}

/** A unit that joined another and those attached to it in turn, which go with the same half. */
const partyOf = (army: Army, member: Unit): string[] => [
  member.key,
  ...army.units.filter((unit) => unit.attachedTo === member.key).flatMap((unit) => partyOf(army, unit)),
]

/**
 * Splits a unit between a transport and wherever its other half starts: how many of each kind of model ride, who goes with
 * which half, and which keeps an ability only one can. It opens on an even split, and names what the rules refuse in the
 * words the service would.
 */
export function SplitUnitPanel({
  view,
  army,
  unit,
  onSave,
  onCancel,
}: {
  view: BattleView
  army: Army
  /** The whole unit, or its first half to change how it is split. */
  unit: Unit
  onSave: (command: SplitCommand) => void
  onCancel: () => void
}) {
  const id = useId()
  const player = view.players.find((candidate) => candidate.id === army.playerId)
  const secondHalf = army.units.find((candidate) => candidate.splitFrom?.key === unit.key && candidate.key !== unit.key)
  const original = army.splitOriginals?.find((candidate) => candidate.key === unit.key) ?? unit
  const refusalOf = (split: UnitSplit) => (player ? unitSplitRefusal(view, player, original, split) : null)
  const [draft, setDraft] = useState(() => openingSplit(army, unit, original, (split) => refusalOf(split) !== null))
  const change = (next: Partial<UnitSplit>) => setDraft((current) => ({ ...current, ...next }))

  const transports = splittingTransports(army.units, original)
  const transport = transports.find((candidate) => candidate.key === draft.transportKey)
  const nameOf = (key: string) => transportLabel(army.units, key) ?? 'transport'
  const kept = transport?.splitsUnit?.oneHalfKeeps ?? []
  // The rule names abilities only some of the units it splits have, so the unit's datasheet says whether there is one to keep.
  const datasheets = useQuery({
    ...armyCombatantsQuery(army, view.token),
    enabled: kept.length > 0 && Boolean(army.roster?.built?.picks?.length),
  })
  const loading = kept.length > 0 && datasheets.isLoading
  const placed = fieldedPlacement(army.units, army.roster?.built?.picks ?? [])[fieldedPlace(army.units, unit)]
  const abilities = placed && datasheets.data?.[placed.key]?.selected.abilities
  const keeping = abilities ? kept.filter((name) => abilities.some((ability) => sameWargear(ability.name, name))) : loading ? [] : kept
  const { keeps, ...plain } = draft
  const split: UnitSplit = keeping.length ? { ...plain, keeps: keeps ?? (1 as const) } : plain

  const lines = original.modelLines ?? [{ name: original.name, models: original.models, wargear: [] }]
  const riding = split.models.reduce((total, count) => total + count, 0)
  const refusal = refusalOf(split)
  // Everyone who joined the unit, with whichever half they are now.
  const riders = army.units.filter((member) => member.attachedTo === unit.key || (secondHalf && member.attachedTo === secondHalf.key))
  const place = `the ${transport?.name ?? 'transport'}`

  return (
    <section aria-label={unit.splitFrom ? `Change ${original.name}` : `Split ${original.name}`} className="mt-2 border border-runner">
      <div className="space-y-1 p-3">
        <h4 className="text-sm font-semibold">{unit.splitFrom ? 'Change models' : `Split ${original.name}`}</h4>
        <p className="text-xs text-dim">Choose who starts in {place}. The rest form the other half.</p>
        {transports.length > 1 ? (
          <Choice label="Transport">
            {transports.map(({ key }) => (
              <Option key={key} chosen={key === draft.transportKey} onChoose={() => change({ transportKey: key })}>
                {nameOf(key)}
              </Option>
            ))}
          </Choice>
        ) : null}
        <ul>
          {lines.map((line, at) => {
            const count = split.models[at] ?? 0
            const step = (by: number) => change({ models: split.models.map((models, index) => (index === at ? models + by : models)) })
            return (
              // oxlint-disable-next-line react/no-array-index-key -- A split names a model line by its position, which never changes.
              <li key={at} className="flex items-center justify-between gap-2 border-b border-edge py-1.5">
                <span className="min-w-0">
                  <span className="block text-sm">{line.name}</span>
                  {line.wargear.length ? (
                    <span className="block text-3xs text-dim">{line.wargear.map((piece) => piece.name).join(', ')}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Stepper
                    label={`${line.name} in ${place}`}
                    countLabel={`${line.name} in ${place}`}
                    count={count}
                    onRemove={count > 0 ? () => step(-1) : undefined}
                    onAdd={count < line.models ? () => step(1) : undefined}
                  />
                  <span className="readout w-10 text-xs text-dim">of {line.models}</span>
                </span>
              </li>
            )
          })}
        </ul>
        {riders.map((member) => {
          const party = partyOf(army, member)
          const rides = split.joined.includes(member.key)
          const others = split.joined.filter((key) => !party.includes(key))
          return (
            <Choice key={member.key} label={nicknamedUnit(member.name, member.nickname)}>
              <Option chosen={rides} onChoose={() => change({ joined: [...others, ...party] })}>
                In {place}
              </Option>
              <Option chosen={!rides} onChoose={() => change({ joined: others })}>
                Other half
              </Option>
            </Choice>
          )
        })}
        {keeping.length ? (
          <Choice label={`Keeps the ${formatList(keeping)}`}>
            <Option chosen={split.keeps === 1} onChoose={() => change({ keeps: 1 })}>
              In {place}
            </Option>
            <Option chosen={split.keeps === 2} onChoose={() => change({ keeps: 2 })}>
              Other half
            </Option>
          </Choice>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-sunken px-3 py-2">
        <output id={id} className="min-w-0 text-xs text-dim">
          {riding} in {place}, {original.models - riding} in the other half
          {refusal ? <span className="block text-discarded">{asSentence(refusal.message)}</span> : null}
          {loading && !refusal ? <span className="block">Reading the unit’s abilities…</span> : null}
        </output>
        <span className="flex gap-1">
          <Button variant="outline" size="xs" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            size="xs"
            disabled={refusal !== null || loading}
            aria-describedby={id}
            onClick={() => onSave({ kind: 'split-unit', unitKey: unit.key, split, playerId: army.playerId })}
          >
            {unit.splitFrom ? 'Save' : 'Split unit'}
          </Button>
        </span>
      </div>
    </section>
  )
}

/** One two-way or transport choice of the panel: what it is about, and its options beside it. */
function Choice({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset aria-label={label} className="flex flex-wrap items-center justify-between gap-2 border-b border-edge py-1.5 last:border-0">
      <span className="min-w-0 text-sm">{label}</span>
      <span className="flex flex-wrap gap-1">{children}</span>
    </fieldset>
  )
}

function Option({ chosen, onChoose, children }: { chosen: boolean; onChoose: () => void; children: ReactNode }) {
  return (
    <Button variant="outline" size="xs" aria-pressed={chosen} className={chosen ? CHOSEN : CHOOSABLE} onClick={onChoose}>
      {children}
    </Button>
  )
}
