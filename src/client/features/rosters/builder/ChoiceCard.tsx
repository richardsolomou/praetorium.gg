import type { ReactNode } from 'react'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { LoadoutChoice, LoadoutModel, SpreadUpdate, WeaponProfileData } from './loadoutModel'
import { modelCount } from './loadoutModel'
import { AbilityNotes, type OptionNote, optionAbilities, PoolStepper, WargearRow } from './LoadoutControls'
import {
  type CapLine,
  type ChoiceBox,
  type ChoiceGroup,
  choiceCard,
  type CountedRow,
  oneLess,
  oneMore,
  pointsChange,
  putBackSteps,
  type Standing,
  stepsFor,
  wholeSquad,
  wholeSquadDown,
} from './loadoutChoices'

const takesAll = () => true

/**
 * A VS Data card as its choices: each in a box headed by what it allows, the weapons the model starts with among its
 * rows, so a press never needs to say what it takes away. The reasoning lives in `loadoutChoices.ts`.
 */
export function ChoiceCard({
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
  /** Whether the unit takes these answers, given in order, so a press it would refuse part of is not offered. */
  takesSteps?: (steps: [string, string][]) => boolean
  editable: boolean
  controlsDisabled?: boolean
  /** Something to say beside an option, as the simulator's odds for it. */
  optionNote?: OptionNote
  /** Whether the card names its kind of model and how many there are, which only a unit of several kinds needs. */
  named: boolean
}) {
  const bodies = modelCount(model, choices)
  const card = choiceCard(model, choices)
  const described = { weapons, abilities, rules }

  /** A press of `update` on a group, where its counts change and the unit takes the change. */
  const press = (choice: LoadoutChoice, update: SpreadUpdate) =>
    !controlsDisabled &&
    update(Object.fromEntries(choice.options.map((candidate) => [candidate.id, candidate.count]))) &&
    takesSpread(choice.key, update)
      ? () => onSpread(choice.key, update)
      : undefined

  /** Answers given in order, where the unit takes them all. */
  const give = (steps: [string, string][]) =>
    !controlsDisabled && steps.length && takesSteps(steps)
      ? () => {
          for (const [key, optionId] of steps) onChoose(key, optionId)
        }
      : undefined

  const row = (group: ChoiceGroup, { option, mode }: CountedRow, lone: boolean, shared: readonly string[]) => {
    const { choice } = group
    const taken = option.count > 0
    const add = mode === 'step' || mode === 'toggle' ? press(choice, oneMore(choice, option)) : undefined
    const remove = mode === 'step' || mode === 'toggle' ? press(choice, oneLess(option)) : undefined
    // Like a radio button, a taken answer does nothing when pressed again, unless nothing has to stand in its place.
    const select =
      mode === 'whole'
        ? taken
          ? undefined
          : press(choice, wholeSquad(choice, option))
        : mode === 'pick'
          ? taken
            ? choice.optional && !standsIn(group)
              ? give([[choice.key, '']])
              : undefined
            : give(stepsFor(group, option.id, card))
          : mode === 'toggle'
            ? taken
              ? remove
              : add
            : undefined
    // An option not taken says what taking it changes, counting what it puts down; a taken one says what it costs.
    const change = mode === 'pick' && !taken ? pointsChange(stepsFor(group, option.id, card), card) : null
    return (
      <WargearRow
        key={`${choice.key}/${option.id}`}
        name={option.name}
        pieces={option.pieces}
        split
        skipAbilities={shared}
        count={option.count}
        points={change === null ? option.points || undefined : undefined}
        each={bodies > 1}
        optional={lone || mode === 'toggle'}
        muted={!taken && mode !== 'pick' && mode !== 'whole' && !add}
        annotation={
          <>
            {change ? <PointsChange points={change} /> : null}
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
            // One of several is marked round; wargear taken or not on its own is ticked in a square.
            <TakenMark optional={lone || mode === 'toggle'} taken={taken} count={option.count} />
          )
        }
        {...described}
      />
    )
  }

  // Whether a group's box holds the weapons it replaces, so putting its answer down means pressing one of them.
  const standsIn = (group: ChoiceGroup) =>
    card.some(
      (entry) => entry.kind === 'box' && entry.box.standing.length > 0 && entry.box.groups.some(({ choice }) => choice === group.choice),
    )

  const standingRow = (standing: Standing, inBox: boolean, shared: readonly string[] = []) => {
    const wholeAnswer = standing.answers.find(({ rows }) => rows.some((counted) => counted.mode === 'whole' && counted.option.count > 0))
    // A lone model gives its weapon back by putting down what replaced it; a whole squad by putting its swap down.
    const back = standing.count
      ? undefined
      : wholeAnswer
        ? press(wholeAnswer.choice, wholeSquadDown(wholeAnswer.choice))
        : bodies === 1
          ? give(putBackSteps(standing))
          : undefined
    // Outside a box a weapon is carried until a set takes it, and only then is there anything to press.
    const pressable =
      (bodies === 1 || standing.answers.some(({ rows }) => rows.some((counted) => counted.mode === 'whole'))) && (inBox || !standing.count)
    return (
      <WargearRow
        key={`held/${standing.name}`}
        name={standing.name}
        pieces={standing.pieces}
        split
        skipAbilities={shared}
        count={standing.count}
        highlightSelection={inBox}
        annotation={back && bodies === 1 ? <PointsChange points={pointsChange(putBackSteps(standing), card)} /> : undefined}
        onSelect={editable ? back : undefined}
        control={
          pressable ? (
            <TakenMark optional={false} taken={standing.count > 0} count={standing.count} />
          ) : (
            <span className="chip readout" aria-label={`${standing.name} count`}>
              {standing.of === null ? standing.count : `${standing.count} of ${standing.of}`}
            </span>
          )
        }
        {...described}
      />
    )
  }

  const box = ({ key, line, standing, groups: inside, replacedBy }: ChoiceBox) => {
    const lone = key === 'optional'
    const whole = inside.some(({ rows }) => rows.some((counted) => counted.mode === 'whole'))
    // A rule several rows carry, as a Lieutenant's Storm Shield, is said once under them rather than under each.
    const answers = [...standing, ...inside.flatMap(({ rows }) => rows.map(({ option }) => option))]
    const found = answers.flatMap((one) => optionAbilities(one, abilities))
    const shared = found.filter((ability, at) => found.findIndex((other) => other.id === ability.id) !== at)
    const sharedIds = [...new Set(shared.map((ability) => ability.id))]
    return (
      <OneOf
        key={key}
        id={key}
        header={
          <>
            <Cap line={line} tag={whole ? 'Whole squad' : undefined} />
            {replacedBy.length ? <p className="px-0.5 font-rules text-2xs text-faint">Replaced by {replacedBy.join(', ')}</p> : null}
          </>
        }
      >
        {standing.map((one) => standingRow(one, true, sharedIds))}
        {inside.flatMap((group) => [
          ...group.rows.filter((counted) => !counts(counted)).map((counted) => row(group, counted, lone, sharedIds)),
          ...(group.line ? [<li key={`${group.choice.key}/line`}>{<Cap line={group.line} />}</li>] : []),
          ...group.rows.filter(counts).map((counted) => row(group, counted, lone, sharedIds)),
        ])}
        {sharedIds.length ? (
          <li key="abilities" className="space-y-2 rounded-lg border border-edge px-2.5 pb-2">
            <AbilityNotes matching={sharedIds.map((id) => shared.find((ability) => ability.id === id)!)} rules={rules} />
          </li>
        ) : null}
      </OneOf>
    )
  }

  return (
    <section>
      {named ? (
        <p className="eyebrow mb-2 flex items-center justify-between gap-2 text-bone">
          <span className="min-w-0">{model.name}</span>
          <span className="readout normal-case text-dim" aria-label={`${model.name} models`}>
            {bodies}
          </span>
        </p>
      ) : null}
      <ul className="space-y-3">
        {card.map((entry) =>
          entry.kind === 'box' ? (
            box(entry.box)
          ) : entry.kind === 'standing' ? (
            standingRow(entry.standing, false)
          ) : (
            <WargearRow
              key={`carried/${entry.name}`}
              name={entry.name}
              count={entry.count}
              // A weapon nothing replaces is carried, not chosen, so it is not drawn as a selection.
              highlightSelection={false}
              {...described}
            />
          ),
        )}
      </ul>
    </section>
  )
}

const counts = ({ mode }: CountedRow) => mode === 'step' || mode === 'toggle'

/** One choice: the line saying what it allows, then its rows. */
function OneOf({ id, header, children }: { id: string; header: ReactNode; children: ReactNode }) {
  return (
    <li className="space-y-1 rounded-xl border border-edge p-1.5" data-one-of={id}>
      {header}
      <ul className="space-y-1.5">{children}</ul>
    </li>
  )
}

/** Taken or not: round for one of several, square for wargear taken on its own. */
function TakenMark({ optional, taken, count }: { optional: boolean; taken: boolean; count: number }) {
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

/** What a choice allows, a meter of what is taken where it has a limit, and what to remove once it is exceeded. */
function Cap({ line, tag }: { line: CapLine; tag?: string }) {
  const over = line.taken > line.of
  const full = line.taken === line.of && line.of > 0
  // A full cap needs no words: the meter reads it and the rows it closes are disabled. Over it, as after a smaller size, it does.
  const note = over ? `${line.taken - line.of} over the limit: remove ${line.taken - line.of}.` : null
  return (
    <div className="space-y-0.5 px-0.5 font-rules text-xs" data-cap>
      <span className="flex items-center justify-between gap-2">
        <span className={`flex min-w-0 flex-wrap items-center gap-2 ${over ? 'text-destructive' : 'text-dim'}`}>
          {line.text}
          {tag ? <span className="rounded-sm border border-runner px-1.5 text-2xs font-medium">{tag}</span> : null}
        </span>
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

/** What a press changes the unit's points by. */
function PointsChange({ points }: { points: number }) {
  return points ? (
    <span className="readout block text-2xs text-info">
      {points > 0 ? '+' : '−'}
      {Math.abs(points)} pts
    </span>
  ) : null
}
