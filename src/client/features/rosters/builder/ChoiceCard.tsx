import type { ReactNode } from 'react'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { LoadoutChoice, LoadoutModel, LoadoutOption, SpreadUpdate, WeaponProfileData } from './loadoutModel'
import { countBy } from '../../../../core/collections'
import { type HeldWargear, improvedOnce, modelCount, weaponProfilesFor } from './loadoutModel'
import { AbilityNotes, type OptionNote, optionAbilities, PoolStepper, signedPoints, WargearRow } from './LoadoutControls'
import type { WargearPress } from './usePicks'
import {
  bare,
  counted as withCount,
  type CapLine,
  type CardEntry,
  type ChoiceBox,
  type ChoiceGroup,
  choiceCard,
  type CountedRow,
  listed,
  moveTo,
  noneOf,
  oneAdded,
  oneLess,
  oneMore,
  type Orb,
  overlordWeapons,
  putBackSteps,
  type Special,
  type SquadLoadout,
  squadLoadout,
  type Standing,
  stepsFor,
  twinNotes,
  type WeaponSlot,
  weaponSlots,
  wholeSquad,
  wholeSquadDown,
} from './loadoutChoices'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/Select'

const takesAll = () => true
const unpriced = () => undefined

/** Weapons the model starts with stand among each box's rows, so a press never needs to say what it takes away. */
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
  priceChange = unpriced,
  editable,
  controlsDisabled = false,
  optionNote,
  named,
  rosterEditor = false,
  improved,
}: {
  model: LoadoutModel
  choices: LoadoutChoice[]
  weapons: WeaponProfileData[]
  abilities: Datasheet['abilities']
  rules: Datasheet['keywordRules']
  onChoose: (key: string, optionId: string) => void
  onSpread: (key: string, update: SpreadUpdate) => void
  /** Whether the unit takes changes to its groups' counts, made in turn, so a press it would refuse is not offered. */
  takesSpread?: (updates: readonly (readonly [string, SpreadUpdate])[]) => boolean
  /** Whether the unit takes these answers, given in order, so a press it would refuse part of is not offered. */
  takesSteps?: (steps: [string, string][]) => boolean
  /** What presses made in turn, once those in `after` are made, change the unit's points by; undefined where unknown. */
  priceChange?: (presses: readonly WargearPress[], after?: readonly WargearPress[]) => number | undefined
  editable: boolean
  controlsDisabled?: boolean
  optionNote?: OptionNote
  /** Whether the card names its kind of model and how many there are, which only a unit of several kinds needs. */
  named: boolean
  rosterEditor?: boolean
  /** The profiles of the copy of its weapon an Enhancement improves, where this card shows it (`improvedOnCard`). */
  improved?: readonly WeaponProfileData[]
}) {
  const bodies = modelCount(model, choices)
  const card = choiceCard(model, choices)
  // The simulator's odds compare every option side by side, so where they are shown the card keeps its boxes in place of slots.
  const { slots, rest } = optionNote ? { slots: [], rest: card } : weaponSlots(card, bodies, { orb: rosterEditor })
  const twins = twinNotes(card)
  const squad = squadLoadout(card, bodies, (option) => optionAbilities(option, abilities).length > 0)
  const improvedFor = improvedOnce(improved, weapons)
  const described = (row: HeldWargear, count: number) => ({
    wargearIds: row.wargearIds,
    weapons,
    abilities,
    rules,
    improved: improvedFor(row, count),
  })

  /** Presses of `update` on groups, made in turn, where each group's counts change and the unit takes every change. */
  const pressAll = (updates: readonly (readonly [LoadoutChoice, SpreadUpdate])[]) =>
    !controlsDisabled &&
    updates.every(([choice, update]) => update(Object.fromEntries(choice.options.map((candidate) => [candidate.id, candidate.count])))) &&
    takesSpread(updates.map(([choice, update]) => [choice.key, update] as const))
      ? () => {
          for (const [choice, update] of updates) onSpread(choice.key, update)
        }
      : undefined

  /** A press of `update` on a group, where its counts change and the unit takes the change. */
  const press = (choice: LoadoutChoice, update: SpreadUpdate) => pressAll([[choice, update]])

  /** Answers given in order, where the unit takes them all. */
  const give = (steps: [string, string][]) =>
    !controlsDisabled && steps.length && takesSteps(steps)
      ? () => {
          for (const [key, optionId] of steps) onChoose(key, optionId)
        }
      : undefined

  /** An option already taken with no room for more changes nothing, so its row keeps its own price. */
  const moreChange = (choice: LoadoutChoice, option: LoadoutOption) => {
    const more = [[choice.key, oneMore(choice, option)]] as const
    return priceChange(more) ?? (option.count ? undefined : priceChange(more, [[choice.key, noneOf(choice)]]))
  }

  /**
   * Shown only where every held swap says the same, while a saving is said by the swap itself, as the weapon's own row
   * has nothing to press.
   */
  const backChange = (answers: readonly ChoiceGroup[]) => {
    const changes = new Set(
      answers.flatMap(({ choice }) =>
        choice.options.filter((option) => option.count > 0).map((option) => priceChange([[choice.key, oneLess(option)]])),
      ),
    )
    const [change] = changes
    return changes.size === 1 && change && change > 0 ? change : undefined
  }

  const row = (group: ChoiceGroup, { option, mode }: CountedRow, lone: boolean, shared: readonly string[], allows?: ReactNode) => {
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
    // A taken answer keeps its own price beside it; any other says what its press changes, one model at a time or all at once.
    const change =
      mode === 'step' || (mode === 'toggle' && !taken)
        ? moreChange(choice, option)
        : taken
          ? undefined
          : priceChange(mode === 'whole' ? [[choice.key, wholeSquad(choice, option)]] : stepsFor(group, option.id, card))
    const twin = twins.get(`${choice.key}/${option.id}`)
    const open = mode === 'step' || mode === 'toggle' ? add : select
    const note = optionNote?.(choice.key, option.id)
    return (
      <WargearRow
        key={`${choice.key}/${option.id}`}
        name={option.name}
        pieces={option.pieces}
        split
        skipAbilities={twin && !twin.rules ? [...shared, ...optionAbilities(option, abilities).map((ability) => ability.id)] : shared}
        count={option.count}
        points={change ?? option.points}
        each={bodies > 1 && (mode !== 'whole' || change === undefined)}
        optional={lone || mode === 'toggle'}
        muted={!taken && mode !== 'pick' && mode !== 'whole' && !add}
        annotation={
          <>
            {allows}
            {twin ? (
              <span className="block font-rules text-2xs text-faint">{!taken && !open && twin.taken ? twin.taken : twin.form}</span>
            ) : null}
            {note}
          </>
        }
        onSelect={editable && mode !== 'step' ? select : undefined}
        control={
          mode === 'step' ? (
            <PoolStepper
              name={option.name}
              count={option.count}
              range={option}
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
        {...described(option, option.count)}
      />
    )
  }

  // Whether a group's box holds the weapons it replaces, so putting its answer down means pressing one of them.
  const standsIn = (group: ChoiceGroup) =>
    card.some(
      (entry) => entry.kind === 'box' && entry.box.standing.length > 0 && entry.box.groups.some(({ choice }) => choice === group.choice),
    )

  const standingRow = (standing: Standing, inBox: boolean, shared: readonly string[] = [], note?: ReactNode) => {
    const wholeAnswer = standing.answers.find(({ rows }) => rows.some((counted) => counted.mode === 'whole' && counted.option.count > 0))
    // A lone model gives its weapon back by putting down what replaced it; a whole squad by putting its swap down.
    const back = standing.count
      ? undefined
      : wholeAnswer
        ? press(wholeAnswer.choice, wholeSquadDown(wholeAnswer.choice))
        : bodies === 1
          ? give(putBackSteps(standing))
          : undefined
    // Only a weapon some model no longer holds has anything to give back.
    const change = wholeAnswer
      ? priceChange([[wholeAnswer.choice.key, wholeSquadDown(wholeAnswer.choice)]])
      : bodies === 1 && !standing.count
        ? priceChange(putBackSteps(standing))
        : backChange(standing.answers)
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
        points={change}
        each={bodies > 1 && !wholeAnswer}
        highlightSelection={inBox}
        annotation={note}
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
        {...described(standing, standing.count)}
      />
    )
  }

  /** The Overlord's Resurrection Orb, taken on its own beside a weapon VS Data stores it with. */
  const orbBox = (key: string, { taken, points, steps }: Orb) => (
    <OneOf key={`${key}/orb`} id={`${key}/orb`}>
      <WargearRow
        name="Resurrection Orb"
        count={taken ? 1 : 0}
        points={(taken || !steps ? undefined : priceChange(steps)) ?? points}
        each={false}
        optional
        muted={!steps}
        annotation={<span className="font-rules text-2xs text-faint">Optional · Available with Staff of light or Voidscythe</span>}
        onSelect={editable && steps ? give(steps) : undefined}
        pressed={taken}
        control={<TakenMark optional taken={taken} count={1} />}
        {...described({ name: 'Resurrection Orb' }, 0)}
      />
    </OneOf>
  )

  const box = ({ key, line, standing, groups: inside, replacedBy }: ChoiceBox) => {
    const [firstGroup] = inside
    const overlord = rosterEditor && inside.length === 1 && firstGroup ? overlordWeapons(firstGroup.choice) : undefined
    if (overlord && firstGroup) {
      const { pairs, hasOrb } = overlord
      const select = (id: string) => (editable ? give([[firstGroup.choice.key, id]]) : undefined)
      return [
        <OneOf key={key} id={key} header={<Cap line={line} />}>
          {standing.map((one) => standingRow(one, true))}
          {pairs.map(({ weapon, withOrb }) => {
            const taken = weapon.count + withOrb.count
            const answer = hasOrb ? withOrb : weapon
            return (
              <WargearRow
                key={weapon.id}
                name={weapon.name}
                pieces={weapon.pieces}
                count={taken}
                points={(taken ? undefined : priceChange([[firstGroup.choice.key, answer.id]])) ?? weapon.points}
                each={false}
                onSelect={taken ? undefined : select(answer.id)}
                control={<TakenMark optional={false} taken={taken > 0} count={taken} />}
                {...described(weapon, taken)}
              />
            )
          })}
        </OneOf>,
        orbBox(key, overlord.orb),
      ]
    }
    const lone = key === 'optional'
    // Keeping the replaced weapons is an answer of its own (the empty one), so its odds stand beside them; else the best
    // answer could be the one row that says nothing.
    const kept = firstGroup && inside.length === 1 ? optionNote?.(firstGroup.choice.key, '') : undefined
    const whole = inside.some(({ rows }) => rows.some((counted) => counted.mode === 'whole'))
    // A rule several rows carry, as a Lieutenant's Storm Shield, is said once under them rather than under each.
    const answers = [...standing, ...inside.flatMap(({ rows }) => rows.map(({ option }) => option))]
    const found = answers.flatMap((one) => optionAbilities(one, abilities))
    const shared = found.filter((ability, at) => found.findIndex((other) => other.id === ability.id) !== at)
    const sharedIds = [...new Set(shared.map((ability) => ability.id))]
    // The header says what the unit must hold only when it holds for the whole box; else each group says its own above its rows.
    const needs = (group: (typeof inside)[number]) => group.choice.prerequisites ?? []
    const first = inside[0]
    const boxNeeds =
      !standing.length && first && inside.every((group) => needs(group).join('\n') === needs(first).join('\n')) ? needs(first) : []
    const prerequisiteLine = (prerequisite: string) => (
      <p key={prerequisite} className="px-0.5 font-rules text-2xs text-faint">
        {prerequisite}
      </p>
    )
    const [only, ...others] = inside.flatMap(({ rows }) => rows)
    if (first && only && !others.length && !standing.length && !whole && !boxNeeds.length && !replacedBy.length) {
      return (
        <OneOf key={key} id={key}>
          {row(first, only, lone, [], <CapNote line={line} />)}
        </OneOf>
      )
    }
    return (
      <OneOf
        key={key}
        id={key}
        header={
          <>
            <Cap line={line} tag={whole ? 'Whole squad' : undefined} />
            {replacedBy.length ? <p className="px-0.5 font-rules text-2xs text-faint">Replaced by {replacedBy.join(', ')}</p> : null}
            {boxNeeds.map(prerequisiteLine)}
          </>
        }
      >
        {standing.map((one, at) => standingRow(one, true, sharedIds, at === 0 ? kept : undefined))}
        {inside.flatMap((group) => [
          ...(!boxNeeds.length && needs(group).length
            ? [<li key={`${group.choice.key}/needs`}>{needs(group).map(prerequisiteLine)}</li>]
            : []),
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

  const pieces = (option: Pick<LoadoutOption, 'name' | 'pieces'>) => option.pieces ?? option.name.split(' and ')
  const armed = (piece: string) => weaponProfilesFor({ name: piece }, weapons).length > 0

  /** The squad's weapon swap model by model: those keeping the weapon, then each group holding another. */
  const squadWeapons = ({ key, swap, weapon, weapons: offered, header }: SquadLoadout) => {
    const { choice } = swap
    const adds = offered.map(({ option }) => ({
      option: { ...option, points: moreChange(choice, option) ?? option.points },
      take: press(choice, oneMore(choice, option)),
    }))
    return (
      <OneOf key={key} id={key} header={<Cap line={header} />}>
        <WargearRow
          key="kept"
          name={weapon.name}
          count={weapon.count}
          points={backChange([swap])}
          highlightSelection={false}
          {...described(weapon, weapon.count)}
        />
        {offered
          .filter(({ option }) => option.count > 0)
          .map(({ option }) => (
            <WargearRow
              key={option.id}
              name={option.name}
              pieces={option.pieces}
              split
              count={option.count}
              points={moreChange(choice, option) ?? option.points}
              each
              title={
                <WeaponPick
                  label={`${option.name} swap`}
                  value={option.id}
                  disabled={!editable || controlsDisabled}
                  items={offered.map(({ option: candidate }) => ({
                    option: {
                      ...candidate,
                      // The whole group moves together, so its menu says what all of it changes.
                      points: priceChange([[choice.key, moveTo(option.id, candidate.id)]]) ?? candidate.points * option.count,
                    },
                    take: candidate.id === option.id ? undefined : press(choice, moveTo(option.id, candidate.id)),
                  }))}
                />
              }
              control={
                <PoolStepper
                  name={option.name}
                  count={option.count}
                  range={option}
                  editable={editable}
                  disabled={controlsDisabled}
                  onAdd={press(choice, oneMore(choice, option))}
                  onRemove={press(choice, oneLess(option))}
                />
              }
              {...described(option, option.count)}
            />
          ))}
        {editable ? (
          <li key="add">
            <WeaponPick
              label={`Swap a ${weapon.name}`}
              placeholder={`+ Swap a ${weapon.name}`}
              value={null}
              disabled={controlsDisabled || !adds.some(({ take }) => take)}
              items={adds}
            />
          </li>
        ) : null}
      </OneOf>
    )
  }

  /** `label` names the place of the choices offering it, where its box names none. */
  const specialRow = (special: Special, weapon: string, label: string | undefined) => {
    const { option, swap, addOn, form, most } = special
    const own = (group: ChoiceGroup) => group.rows.find((counted) => counted.option.id === option.id)!.option
    const held = form === 'swap' ? swap : form === 'addOn' ? addOn : undefined
    const count = held ? own(held).count : 0
    // Taking a specialist offered both ways gives it the add-on, which keeps the weapon as well.
    const offered = addOn ?? swap!
    const toggle = held ? press(held.choice, oneLess(own(held))) : press(offered.choice, oneMore(offered.choice, own(offered)))
    const other = form === 'swap' ? addOn : form === 'addOn' ? swap : undefined
    const switchForm =
      held && other
        ? pressAll([
            [held.choice, oneLess(own(held))],
            [other.choice, oneAdded(option.id)],
          ])
        : undefined
    const gear = pieces(option).filter((piece) => !armed(piece))
    const both = Boolean(swap && addOn)
    // A specialist with nothing but its weapon is titled by that weapon, so its note need not name it again.
    const arms = gear.length ? listed(pieces(option).filter(armed)) : ''
    const swapped = `${arms ? `${arms} in place` : 'In place'} of ${weapon}`
    const note = both
      ? form === 'swap'
        ? swapped
        : form === 'addOn'
          ? arms
          : `${arms ? `${arms}, with` : 'With'} or without ${weapon}`
      : swap
        ? swapped
        : `Keeps ${weapon}${arms ? `, with ${arms}` : ''}`
    return (
      <WargearRow
        key={option.id}
        name={option.name}
        pieces={option.pieces}
        title={<span>{gear.length ? listed(gear) : option.name}</span>}
        count={count}
        points={(held && most <= 1 ? undefined : moreChange(offered.choice, own(offered))) ?? own(held ?? offered).points}
        each
        optional
        muted={!held && !toggle}
        annotation={
          <>
            {note || label ? (
              <span className="block font-rules text-2xs text-faint">
                {label ? <span className="font-semibold text-bone">{label}</span> : null}
                {label && note ? ' · ' : null}
                {note}
              </span>
            ) : null}
            {both && held ? (
              // `relative` holds the hidden checkbox inside the scrolled panel: positioned against the scroll area's
              // clipped root, focusing it would hide the whole loadout.
              <label className="relative mt-1 flex w-fit cursor-pointer items-center gap-1.5 text-xs text-bone has-disabled:cursor-default has-disabled:text-dim has-focus-visible:outline-2 has-focus-visible:outline-primary">
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={form === 'addOn'}
                  disabled={!editable || !switchForm}
                  onChange={switchForm}
                />
                <TakenMark optional taken={form === 'addOn'} count={1} />
                Keeps {weapon}
              </label>
            ) : null}
          </>
        }
        onSelect={editable && most <= 1 ? toggle : undefined}
        control={
          most > 1 ? (
            <PoolStepper
              name={option.name}
              count={count}
              range={own(held ?? offered)}
              editable={editable}
              disabled={controlsDisabled}
              onAdd={press(offered.choice, oneMore(offered.choice, own(offered)))}
              onRemove={held ? press(held.choice, oneLess(own(held))) : undefined}
            />
          ) : (
            <TakenMark optional taken={Boolean(held)} count={1} />
          )
        }
        {...described(option, count)}
      />
    )
  }

  /** What a lone model holds in one place, changed from a dropdown of what may take its place. */
  const slotRow = ({ key, held, replaces, prerequisites, line, label: place, offers }: WeaponSlot, menuLabel: string) => {
    const name = held?.name ?? 'None'
    const count = held?.count ?? 0
    const swapped = replaces ? `In place of ${listed(replaces)}` : line
    const note = prerequisites ? [...(swapped ? [`${swapped}.`] : []), ...prerequisites].join(' ') : swapped
    const menu = editable && offers.length > 0
    return (
      <WargearRow
        key={key}
        name={name}
        pieces={held?.pieces}
        split
        count={count}
        points={held?.points}
        each={false}
        highlightSelection={Boolean(held)}
        annotation={
          note || place ? (
            <span className="block font-rules text-2xs text-faint">
              {place ? <span className="font-semibold text-bone">{place}</span> : null}
              {place && note ? ' · ' : null}
              {note}
            </span>
          ) : undefined
        }
        title={
          menu ? (
            <WeaponPick
              label={menuLabel}
              value="held"
              disabled={controlsDisabled}
              unavailable="Not available"
              items={[
                // Said with its count, as the options beside it are, so a pair never reads as one.
                { option: { id: 'held', name: withCount({ name, count }) }, take: undefined },
                ...offers.map((offer) => ({
                  // An option offered both on top of the weapons and in place of one says which this is.
                  option: {
                    id: offer.key,
                    name: offer.name,
                    note: offer.note ?? twins.get(offer.key)?.form,
                    points: priceChange(offer.steps) ?? offer.points,
                  },
                  take: give(offer.steps),
                })),
              ]}
            />
          ) : undefined
        }
        // Two of the same weapon held in one place say how many; one says nothing, nor does a menu, whose name already says it.
        control={count > 1 && !menu ? undefined : <span />}
        {...described({ name, pieces: held?.pieces, wargearIds: held?.wargearIds }, count)}
      />
    )
  }
  /** Each slot's dropdown named for what it holds, numbered where two would read the same. */
  const slotNames = slots.map(({ held, line, label: place }) => (held ? `Change ${held.name}` : `Choose ${place ?? line ?? 'None'}`))
  const slotCounts = countBy(slotNames, (name) => name)
  const slotLabels = slotNames.map((name, at) =>
    slotCounts.get(name)! > 1 ? `${name} ${slotNames.slice(0, at + 1).filter((other) => other === name).length}` : name,
  )

  const specialists = ({ key, specials, weapon, specialsLabel }: SquadLoadout) => (
    <OneOf
      key={`${key}/specialists`}
      id={`${key}/specialists`}
      header={<Cap line={{ ...bare('Specialists, one model each'), ...(specialsLabel ? { label: specialsLabel } : {}) }} />}
    >
      {specials.map((special) => specialRow(special, weapon.name, specialsLabel ? undefined : special.label))}
    </OneOf>
  )

  // What the model always holds comes first, then its slots, then the boxes left.
  const draw = (entry: CardEntry) =>
    entry.kind === 'box' ? (
      squad && entry.box.key === squad.key ? (
        [squadWeapons(squad), specialists(squad)]
      ) : squad?.addOns.includes(entry.box.key) ? null : (
        box(entry.box)
      )
    ) : entry.kind === 'standing' ? (
      standingRow(entry.standing, false)
    ) : (
      <WargearRow
        key={`carried/${entry.name}`}
        name={entry.name}
        count={entry.count}
        // A weapon nothing replaces is carried, not chosen, so it is not drawn as a selection.
        highlightSelection={false}
        {...described(entry, entry.count)}
      />
    )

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
        {rest.filter((entry) => entry.kind !== 'box').map(draw)}
        {slots.length ? (
          <OneOf key="wargear" id="wargear" header={slots.length > 1 ? <Cap line={bare('Wargear')} /> : undefined}>
            {slots.map((slot, at) => slotRow(slot, slotLabels[at]!))}
          </OneOf>
        ) : null}
        {slots.flatMap((slot) => (slot.orb ? [orbBox(slot.key, slot.orb)] : []))}
        {rest.filter((entry) => entry.kind === 'box').map(draw)}
      </ul>
    </section>
  )
}

const counts = ({ mode }: CountedRow) => mode === 'step' || mode === 'toggle'

/** One choice: the line saying what it allows, then its rows. A choice of one row has no header, and its card no box around it. */
function OneOf({ id, header, children }: { id: string; header?: ReactNode; children: ReactNode }) {
  return (
    <li className={header ? 'space-y-1 rounded-xl border border-edge p-1.5' : undefined} data-one-of={id}>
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

const overNote = ({ taken, of }: CapLine) => (taken > of ? `${taken - of} over the limit: remove ${taken - of}.` : null)

/** What a lone row's choice allows, said inside its card, where its own count stands in for the meter. */
function CapNote({ line }: { line: CapLine }) {
  const note = overNote(line)
  return (
    <span className="block font-rules text-2xs text-faint" data-cap>
      {line.label ? <span className="font-semibold text-bone">{line.label}</span> : null}
      {line.label && line.text ? ' · ' : null}
      {line.text}
      {note ? <span className="block text-destructive">{note}</span> : null}
    </span>
  )
}

/** What a choice allows, a meter of what is taken where it has a limit, and what to remove once it is exceeded. */
function Cap({ line, tag }: { line: CapLine; tag?: string }) {
  const over = line.taken > line.of
  const full = line.taken === line.of && line.of > 0
  // A full cap needs no words: the meter reads it and the rows it closes are disabled. Over it, as after a smaller size, it does.
  const note = overNote(line)
  return (
    <div className="space-y-0.5 px-0.5 font-rules text-xs" data-cap>
      <span className="flex items-center justify-between gap-2">
        <span className={`flex min-w-0 flex-wrap items-center gap-2 ${over ? 'text-destructive' : 'text-dim'}`}>
          {line.label ? (
            <span>
              <span className="font-semibold text-bone">{line.label}</span>
              {line.text ? ` · ${line.text}` : null}
            </span>
          ) : (
            line.text
          )}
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

/** A choice among weapons from a list, each taken by its press where the unit allows it. */
function WeaponPick({
  label,
  placeholder,
  value,
  disabled,
  items,
  unavailable = 'At its limit',
}: {
  label: string
  placeholder?: string
  value: string | null
  disabled: boolean
  /** `note` says what else taking it does, as a set's other weapons. */
  items: readonly { option: Pick<LoadoutOption, 'id' | 'name'> & { note?: string; points?: number }; take: (() => void) | undefined }[]
  /** Why an answer the unit refuses can't be picked. */
  unavailable?: string
}) {
  return (
    <Select
      items={items.map(({ option }) => ({ value: option.id, label: option.name }))}
      value={value}
      disabled={disabled}
      onValueChange={(chosen) => items.find(({ option }) => option.id === chosen)?.take?.()}
    >
      <SelectTrigger
        aria-label={label}
        className={`min-w-0 rounded-md border-runner bg-panel text-sm font-semibold text-bone ${
          placeholder
            ? 'h-8 w-full justify-center border-dashed font-normal text-dim'
            : 'min-h-8 w-fit max-w-full py-1 text-left whitespace-normal data-[size=default]:h-auto *:data-[slot=select-value]:line-clamp-none'
        }`}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false} className="min-w-56">
        {items.map(({ option, take }) => (
          <SelectItem key={option.id} value={option.id} disabled={option.id !== value && !take}>
            <span className="flex min-w-0 flex-col">
              <span>{option.name}</span>
              {option.note ? <span className="font-rules text-2xs text-faint">{option.note}</span> : null}
              {option.id !== value && !take ? <span className="font-rules text-2xs">{unavailable}</span> : null}
            </span>
            {option.id !== value && option.points ? (
              <span data-points className="readout ml-auto shrink-0 text-2xs text-info">
                {signedPoints(option.points)} pts
              </span>
            ) : null}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
