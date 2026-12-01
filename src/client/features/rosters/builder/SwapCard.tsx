import { Fragment, type ReactNode, useState } from 'react'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { LoadoutChoice, LoadoutModel, WeaponProfileData } from './loadoutModel'
import { type OptionNote, WargearRow } from './LoadoutControls'
import { answersOf, type BoxRule, stepsFor, type SwapMove, type SwapRow, undoSteps, weaponSwaps } from './weaponSwaps'
import { useCompactLoadout } from './compactLoadout'

type Change = {
  key: string
  before: ReadonlyMap<string, string>
  gains: SwapMove['gains']
  losses: SwapMove['losses']
  /** The unit's price when the change was made, which VS Data's wargear costs move once the price comes back. */
  points: number
  /** The unit's other choices when the change was made; once one changes, the price no longer moves for this change alone. */
  elsewhere: string
}

/**
 * A one-model card as the weapons it can hold, each once, rather than the option groups that hand them out.
 *
 * Pressing a weapon takes it; what that brings along and takes away is shown on it beforehand as + and − marks, and
 * under it afterwards with a way back. A weapon that can stand in for either of two starting weapons says which with
 * a button for each. The reasoning lives in `weaponSwaps.ts`.
 */
export function SwapCard({
  model,
  choices,
  weapons,
  abilities,
  rules,
  onChoose,
  takes,
  controlsDisabled = false,
  points,
  optionNote,
  named,
}: {
  model: LoadoutModel
  choices: LoadoutChoice[]
  weapons: WeaponProfileData[]
  abilities: Datasheet['abilities']
  rules: Datasheet['keywordRules']
  onChoose: (key: string, optionId: string) => void
  /** Whether the unit takes a move's steps, pressed in order, so a move it would refuse part of is not offered. */
  takes?: (steps: [string, string][]) => boolean
  controlsDisabled?: boolean
  /** The unit's price as last priced. */
  points: number
  /** Something to say beside a weapon a press would take, as the simulator's odds for it. */
  optionNote?: OptionNote
  /** Whether the card names its kind of model, which only a unit of several kinds needs. */
  named: boolean
}) {
  const compact = useCompactLoadout()
  const rows = weaponSwaps(model, choices, weapons, takes)
  // The last change, shown under the weapon it came from until the next one.
  const [change, setChange] = useState<Change | null>(null)

  // What the unit holds outside this card, as its Enhancement or upgrade: a change there ends the line under the last swap,
  // whose points would otherwise take on that change's cost too.
  const own = new Set(model.rows.map((row) => row.choiceKey))
  const elsewhere = choices
    .filter((choice) => !own.has(choice.key))
    .map((choice) => `${choice.key}:${choice.chosen}:${choice.options.map((option) => option.count).join(',')}`)
    .join('|')

  const take = (move: SwapMove, key: string) => {
    if (controlsDisabled) return
    const before = answersOf(model, choices)
    for (const [choiceKey, optionId] of stepsFor(move, model, choices)) onChoose(choiceKey, optionId)
    setChange({ key, before, gains: move.gains, losses: move.losses, points, elsewhere })
  }
  const undo = () => {
    if (!change || controlsDisabled) return
    for (const [choiceKey, optionId] of undoSteps(change.before, choices)) onChoose(choiceKey, optionId)
    setChange(null)
  }

  const item = (row: SwapRow) => {
    const marks = row.count ? null : row.tap ? <Delta move={row.tap} weapon={row.key} riders={row.riders} /> : null
    const annotation = row.box ? null : row.slots.length ? (
      <span className="mt-1 flex flex-wrap gap-1">
        {row.slots.map((slot) => (
          <button
            key={slot.group.choice.key}
            type="button"
            disabled={controlsDisabled || (!slot.active && !slot.move)}
            aria-pressed={slot.active}
            aria-label={`${row.name} instead of ${slot.group.gone[0]}`}
            onClick={() => (slot.active || !slot.move ? undefined : take(slot.move, row.key))}
            className={`rounded-md border px-1 py-0.5 disabled:pointer-events-none disabled:opacity-50 ${slot.active ? 'border-parchment/60 bg-parchment/10' : 'border-edge hover:bg-raised'}`}
          >
            {slot.active || !slot.move ? (
              <span className="font-rules text-2xs text-parchment">instead of {slot.group.gone[0]}</span>
            ) : (
              <Delta move={slot.move} weapon={row.key} riders={row.riders} />
            )}
          </button>
        ))}
      </span>
    ) : row.ways.length ? (
      <span className="mt-1 flex flex-col items-start gap-1">
        {row.ways.map((move) => (
          <button
            key={`${move.choice.key}/${move.optionId}`}
            type="button"
            disabled={controlsDisabled}
            onClick={() => take(move, row.key)}
            className="rounded-md border border-edge px-1 py-0.5 hover:bg-raised"
          >
            {/* A weapon held already shows the one it would add as well. */}
            <Delta move={move} weapon={row.count ? '' : row.key} riders={row.riders} />
          </button>
        ))}
      </span>
    ) : !row.count && !row.tap ? (
      <span className="mt-0.5 block font-rules text-2xs text-faint">not with this loadout</span>
    ) : (
      marks
    )
    const shown =
      !row.box && change?.key === row.key && change.elsewhere === elsewhere && (change.gains.length > 0 || change.losses.length > 0)
    return (
      <Fragment key={row.key}>
        <WargearRow
          name={row.name}
          pieces={row.pieces}
          count={row.count}
          points={row.points || undefined}
          each={false}
          weapons={weapons}
          abilities={abilities}
          rules={rules}
          annotation={
            <>
              {annotation}
              {row.tap ? optionNote?.(row.tap.choice.key, row.tap.optionId) : null}
            </>
          }
          optional={row.optional}
          onSelect={row.tap && !controlsDisabled ? () => take(row.tap!, row.key) : undefined}
          // A weapon nothing can replace is carried, not chosen, so it reads as a count rather than a selection.
          highlightSelection={!row.fixed}
          control={
            row.fixed ? undefined : row.slots.length && !row.count ? (
              <span />
            ) : (
              <TakenMark optional={row.box ? row.box.rule === 'optional' : row.optional} taken={row.count > 0} count={row.count} />
            )
          }
        />
        {shown ? (
          <li className="-mt-2 flex flex-wrap items-center gap-1 rounded-b-lg border border-t-0 border-edge bg-raised px-2.5 py-1.5 font-rules text-2xs">
            <span className="text-faint">Changed:</span>
            <Chips gains={change.gains} losses={change.losses} />
            {points !== change.points ? (
              <span className="readout text-info">
                {points > change.points ? '+' : '−'}
                {Math.abs(points - change.points)} pts
              </span>
            ) : null}
            <button
              type="button"
              disabled={controlsDisabled}
              onClick={undo}
              className="ml-auto rounded-md border border-info/50 px-2 py-0.5 text-info hover:bg-info/10"
            >
              Undo
            </button>
          </li>
        ) : null}
      </Fragment>
    )
  }

  return (
    <section>
      {named ? (
        <p className="eyebrow mb-2 flex items-center justify-between gap-2 text-bone">
          <span className="min-w-0">{model.name}</span>
          <span className="readout normal-case text-dim" aria-label={`${model.name} models`}>
            1
          </span>
        </p>
      ) : null}
      <ul className="space-y-3">
        {rows.map((row, index) => {
          const heading =
            !compact && (index === 0 || rows[index - 1]!.band !== row.band) ? (
              <li className={`eyebrow text-faint ${index ? 'pt-2' : ''}`}>{row.band}</li>
            ) : null
          if (!row.box)
            return (
              <Fragment key={row.key}>
                {heading}
                {item(row)}
              </Fragment>
            )
          const { key, rule } = row.box
          if (rows[index - 1]?.box?.key === key) return null
          return (
            <Fragment key={key}>
              {heading}
              <OneOf id={key} header={<BoxLine text={RULES[rule]} />}>
                {rows.filter((other) => other.box?.key === key).map((other) => item(other))}
              </OneOf>
            </Fragment>
          )
        })}
      </ul>
    </section>
  )
}

/** Taken or not: round for a swap, square for an extra. */
export function TakenMark({ optional, taken, count }: { optional: boolean; taken: boolean; count: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {count > 1 ? <span className="readout text-xs text-parchment">{count}×</span> : null}
      <span
        aria-hidden
        className={`flex size-4 items-center justify-center border-[1.5px] text-[10px] leading-none ${optional ? 'rounded-sm' : 'rounded-full'} ${
          taken ? `border-parchment bg-parchment text-panel` : 'border-faint'
        }`}
      >
        {taken ? '✓' : ''}
      </span>
    </span>
  )
}

/** What a pick brings besides the weapon pressed and what rides with it, what it takes away, and what it costs. */
function Delta({ move, weapon, riders }: { move: SwapMove; weapon: string; riders?: readonly string[] }) {
  const gains = move.gains.flatMap((gain) =>
    riders?.includes(gain.key) ? [] : gain.key === weapon ? (gain.count > 1 ? [{ ...gain, count: gain.count - 1 }] : []) : [gain],
  )
  // A pick that only adds says nothing: every one that takes something away says what.
  if (!gains.length && !move.losses.length && !move.points) return null
  return (
    <span className="mt-1 flex flex-wrap gap-1 font-rules text-2xs">
      <Chips gains={gains} losses={move.losses} />
      {move.points ? (
        <span className="readout text-info">
          {move.points > 0 ? '+' : '−'}
          {Math.abs(move.points)} pts
        </span>
      ) : null}
    </span>
  )
}

export function Chips({ gains, losses }: { gains: SwapMove['gains']; losses: SwapMove['losses'] }) {
  const counted = (entry: SwapMove['gains'][number]) => `${entry.count > 1 ? `${entry.count}× ` : ''}${entry.name}`
  return (
    <>
      {gains.map((gain) => (
        <span key={`+${gain.key}`} className="rounded border border-parchment/40 px-1 text-parchment">
          + {counted(gain)}
        </span>
      ))}
      {losses.map((loss) => (
        <span key={`-${loss.key}`} className="rounded border border-edge px-1 text-dim">
          − {counted(loss)}
        </span>
      ))}
    </>
  )
}

/** Add-ons that exclude each other: one box of their answers, each pressed in place of the one taken. */
const RULES: Record<BoxRule, string> = { one: 'One of these', upToOne: 'Up to one of these', optional: 'Optional' }

export const BoxLine = ({ text }: { text: string }) => <p className="px-0.5 font-rules text-xs text-dim">{text}</p>

export function OneOf({ id, header, children }: { id: string; header: ReactNode; children: ReactNode }) {
  return (
    <li className="space-y-1.5 rounded-xl border border-edge p-2" data-one-of={id}>
      {header}
      <ul className="space-y-2">{children}</ul>
    </li>
  )
}
