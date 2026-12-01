import { Fragment } from 'react'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { LoadoutChoice, LoadoutModel, SpreadUpdate, WeaponProfileData } from './loadoutModel'
import { modelCount } from './loadoutModel'
import { type OptionNote, PoolStepper, WargearRow } from './LoadoutControls'
import { BoxLine, Chips, OneOf, TakenMark } from './SwapCard'
import { useCompactLoadout } from './compactLoadout'
import {
  type CapLine,
  countedCard,
  type CountedGroup,
  type CountedRow,
  type HeldEntry,
  oneLess,
  oneMore,
  wholeSquad,
  wholeSquadDown,
} from './countedSwaps'

const takesAll = () => true

/**
 * A card of several bodies or mounts, or of answers the whole squad gives at once, in the swap card's terms: what each
 * option takes away is on it before it is pressed, and the cap its rows share is said above them. The reasoning lives in
 * `countedSwaps.ts`.
 */
export function CountedSwapCard({
  model,
  choices,
  weapons,
  abilities,
  rules,
  onChoose,
  onSpread,
  takesSpread = takesAll,
  takesSteps = takesAll,
  editable,
  controlsDisabled = false,
  optionNote,
  named,
}: {
  model: LoadoutModel
  choices: LoadoutChoice[]
  weapons: WeaponProfileData[]
  abilities: Datasheet['abilities']
  rules: Datasheet['keywordRules']
  onChoose: (key: string, optionId: string) => void
  onSpread: (key: string, update: SpreadUpdate) => void
  /** Whether the unit takes a change to one group's counts, so a press it would refuse is not offered. */
  takesSpread?: (key: string, update: SpreadUpdate) => boolean
  takesSteps?: (steps: [string, string][]) => boolean
  editable: boolean
  controlsDisabled?: boolean
  optionNote?: OptionNote
  /** Whether the card names its kind of model and how many there are, which only a unit of several kinds needs. */
  named: boolean
}) {
  const bodies = modelCount(model, choices)
  const card = countedCard(model, choices, weapons)
  const whole = card.some(({ entries }) =>
    entries.some((entry) => entry.kind === 'group' && entry.group.rows.some((counted) => counted.mode === 'whole')),
  )
  const described = { weapons, abilities, rules }
  const compact = useCompactLoadout()

  /** A press of `update` on a group, where its counts change and the unit takes the change. */
  const press = (choice: LoadoutChoice, update: SpreadUpdate) =>
    !controlsDisabled &&
    update(Object.fromEntries(choice.options.map((candidate) => [candidate.id, candidate.count]))) &&
    takesSpread(choice.key, update)
      ? () => onSpread(choice.key, update)
      : undefined

  /** An either-or group answered with `id`, or put down with `''`, where the unit takes it. */
  const answer = (choice: LoadoutChoice, id: string) =>
    !controlsDisabled && takesSteps([[choice.key, id]]) ? () => onChoose(choice.key, id) : undefined
  /** A group's answer put down, back to the weapon it replaced. */
  const putDown = ({ choice, rows }: CountedGroup) =>
    rows.some((counted) => counted.mode === 'whole')
      ? press(choice, wholeSquadDown(choice))
      : choice.optional
        ? answer(choice, '')
        : undefined

  const row = ({ choice, oneOf, holds }: CountedGroup, { option, mode, gone }: CountedRow) => {
    const taken = option.count > 0
    const add = mode === 'step' || mode === 'toggle' ? press(choice, oneMore(choice, option)) : undefined
    const remove = mode === 'step' || mode === 'toggle' ? press(choice, oneLess(option)) : undefined
    // Like a radio button, an answer already taken does nothing when pressed again; only an extra is put down that way.
    const select =
      mode === 'whole'
        ? taken
          ? undefined
          : press(choice, wholeSquad(choice, option))
        : mode === 'pick'
          ? taken
            ? choice.addsOnly && choice.optional
              ? answer(choice, '')
              : undefined
            : answer(choice, option.id)
          : mode === 'toggle'
            ? taken
              ? remove
              : add
            : undefined
    // A taken answer has already made its trade; a stepper's row keeps saying what each more of it takes.
    const losses = holds || (taken && mode !== 'step') ? [] : gone.map((piece) => ({ key: piece.name, ...piece }))
    return (
      <WargearRow
        key={`${choice.key}/${option.id}`}
        name={option.name}
        pieces={option.pieces}
        count={option.count}
        points={option.points || undefined}
        each={bodies > 1}
        optional={Boolean(choice.addsOnly)}
        muted={!taken && mode !== 'pick' && mode !== 'whole' && !add}
        annotation={
          <>
            {losses.length ? (
              <span className="mt-1 flex flex-wrap gap-1 font-rules text-2xs">
                <Chips gains={[]} losses={losses} />
              </span>
            ) : null}
            {optionNote?.(choice.key, option.id)}
          </>
        }
        onSelect={editable && mode !== 'step' ? select : undefined}
        control={
          mode === 'step' ? (
            <PoolStepper
              name={option.name}
              count={option.count}
              editable={editable}
              disabled={controlsDisabled}
              onAdd={add}
              onRemove={remove}
            />
          ) : (
            <TakenMark
              // An answer of add-ons that exclude each other is one choice, so it is marked round like a swap.
              optional={Boolean(choice.addsOnly) && !oneOf}
              taken={taken}
              count={option.count}
            />
          )
        }
        {...described}
      />
    )
  }

  const heldRow = (entry: HeldEntry) => (
    <WargearRow
      key={`held/${entry.name}`}
      name={entry.name}
      count={entry.count}
      // A weapon nothing replaces is carried, not chosen, so it is not drawn as a selection.
      highlightSelection={!entry.fixed}
      onSelect={editable && entry.answers && !entry.count ? putDown(entry.answers) : undefined}
      annotation={entry.answers && !entry.count ? <Back group={entry.answers} /> : undefined}
      control={
        entry.answers ? (
          <TakenMark optional={false} taken={entry.count > 0} count={entry.count} />
        ) : (
          <span className="chip readout" aria-label={`${entry.name} count`}>
            {entry.of === null ? entry.count : `${entry.count} of ${entry.of}`}
          </span>
        )
      }
      {...described}
    />
  )

  return (
    <section>
      {named ? (
        <p className="eyebrow mb-2 flex items-center justify-between gap-2 text-bone">
          <span className="flex min-w-0 items-center gap-2">
            {model.name}
            {whole ? (
              <span className="rounded-sm border border-runner px-1.5 font-rules text-2xs font-medium normal-case text-dim">
                Whole squad
              </span>
            ) : null}
          </span>
          <span className="readout normal-case text-dim" aria-label={`${model.name} models`}>
            {bodies}
          </span>
        </p>
      ) : null}
      <ul className="space-y-3">
        {card.map(({ band, entries }, index) => (
          <Fragment key={band}>
            {compact ? null : <li className={`eyebrow text-faint ${index ? 'pt-2' : ''}`}>{band}</li>}
            {entries.map((entry) =>
              entry.kind === 'held' ? (
                heldRow(entry)
              ) : entry.group.oneOf ? (
                <OneOf
                  key={entry.group.choice.key}
                  id={entry.group.choice.key}
                  header={<BoxLine text={entry.group.choice.optional ? 'Up to one of these' : 'One of these'} />}
                >
                  {entry.group.rows.map((counted) => row(entry.group, counted))}
                </OneOf>
              ) : entry.group.line ? (
                // A cap line heads the box of the choice it counts: the weapon it replaces, any answer the whole squad
                // gives at once, then the rows it counts.
                <OneOf key={entry.group.choice.key} id={entry.group.choice.key} header={<Cap line={entry.group.line} />}>
                  {entry.held.map(heldRow)}
                  {entry.group.rows.filter((counted) => !counts(counted)).map((counted) => row(entry.group, counted))}
                  {entry.group.rows.filter(counts).map((counted) => row(entry.group, counted))}
                </OneOf>
              ) : (
                <Fragment key={entry.group.choice.key}>{entry.group.rows.map((counted) => row(entry.group, counted))}</Fragment>
              ),
            )}
          </Fragment>
        ))}
      </ul>
    </section>
  )
}

const counts = ({ mode }: CountedRow) => mode === 'step' || mode === 'toggle'

/** What going back to the weapon a group replaced takes away: the answers now taken, and what they cost. */
function Back({ group }: { group: CountedGroup }) {
  const taken = group.rows.filter(({ option }) => option.count > 0).map(({ option }) => option)
  const points = taken.reduce((total, option) => total + option.points * option.count, 0)
  return (
    <span className="mt-1 flex flex-wrap gap-1 font-rules text-2xs">
      <Chips gains={[]} losses={taken.map((option) => ({ key: option.id, name: option.name, count: option.count }))} />
      {points ? <span className="readout text-info">−{points} pts</span> : null}
    </span>
  )
}

/** The cap a group's rows share: what it is, a meter of what is taken, and what to remove once it is exceeded. */
function Cap({ line }: { line: CapLine }) {
  const over = line.taken > line.of
  const full = line.taken === line.of && line.of > 0
  // A full cap needs no words: the meter reads it and the rows it closes are disabled. Over it, as after a smaller size, it does.
  const note = over ? `${line.taken - line.of} over the limit: remove ${line.taken - line.of}.` : null
  return (
    <div className="space-y-0.5 px-0.5 font-rules text-xs" data-cap>
      <span className="flex items-center justify-between gap-2">
        <span className={`min-w-0 ${over ? 'text-destructive' : 'text-dim'}`}>{line.text}</span>
        {line.bare ? null : (
          <span className={`readout flex shrink-0 items-center gap-1 ${over ? 'text-destructive' : full ? 'text-bone' : 'text-dim'}`}>
            {line.of <= 6
              ? Array.from({ length: line.of }, (_, at) => (
                  <span
                    key={at}
                    aria-hidden
                    className={`h-[3px] w-3.5 rounded-full ${at < line.taken ? (over ? 'bg-destructive' : 'bg-bone') : 'bg-runner'}`}
                  />
                ))
              : null}
            <span>
              {line.taken} of {line.of}
            </span>
          </span>
        )}
      </span>
      {note ? <span className={`block text-2xs ${over ? 'text-destructive' : 'text-dim'}`}>{note}</span> : null}
    </div>
  )
}
