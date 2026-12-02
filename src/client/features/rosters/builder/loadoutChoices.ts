import { sameWargear } from '../../../../core/wargearNames'
import { type LoadoutChoice, loadoutFixedCount, type LoadoutModel, type LoadoutOption, modelCount, type SpreadUpdate } from './loadoutModel'

/**
 * A VS Data card read as its choices, the way a player reads them: each model's weapons that nothing replaces, then every
 * choice in a box headed by what it allows, holding the weapons the model starts with beside the options that can take
 * their place. Options that stand in for one weapon share that weapon's box, so one offered in two places, as a
 * Lieutenant's Power Fist for his fists or his bolter, has a row in each; one that replaces several weapons at once gets
 * a box of its own that names them.
 */

/**
 * How a row is answered: `whole` the squad at once, `pick` one answer of a group with room for one, `toggle` each of a
 * single model's pieces on or off, `step` a count of the bodies or mounts holding it.
 */
export type CountedMode = 'whole' | 'pick' | 'toggle' | 'step'

export type CountedRow = { option: LoadoutOption; mode: CountedMode }

/** A cap the rows under it share, said before the first press and counted as presses land, unless it is `bare`: no cap at all. */
export type CapLine = { text: string; taken: number; of: number; bare?: true }

/** An option group, and the cap its rows share where they count. */
export type ChoiceGroup = { choice: LoadoutChoice; rows: CountedRow[]; line: CapLine | null }

/**
 * A weapon the model starts with, and how many could hold it, or the weapons a group only ever replaces together, as a
 * Boltgun and Close combat weapon, read as one. `answers` are the groups that replace it, which pressing it puts down
 * where a press can: on a lone model, or a whole squad's swap.
 */
export type Standing = { name: string; pieces?: string[]; count: number; of: number | null; answers: ChoiceGroup[] }

/**
 * One choice: the line saying what it allows, the weapons it starts with, and its options. `replacedBy` names the
 * answers elsewhere that have taken its starting weapons away, as a Lieutenant's sets do his bolter's.
 */
export type ChoiceBox = { key: string; line: CapLine; standing: Standing[]; groups: ChoiceGroup[]; replacedBy: string[] }

export type CardEntry =
  /** A weapon no choice replaces. */
  | { kind: 'carried'; name: string; count: number }
  /** A weapon only answers that replace several at once can replace, which has no box of its own. */
  | { kind: 'standing'; standing: Standing }
  | { kind: 'box'; box: ChoiceBox }

const sum = (counts: readonly number[]) => counts.reduce((total, n) => total + n, 0)
const counted = ({ name, count }: { name: string; count: number }) => (count > 1 ? `${count}× ${name}` : name)
export const listed = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Whether a card can be drawn this way: every option on it is a VS Data option, and no model on it is itself an option. */
export const drawsCounted = (model: LoadoutModel, choices: readonly LoadoutChoice[]) =>
  model.rows.length > 0 &&
  model.members.every((member) => !member.choiceKey) &&
  model.rows.every((row) => choices.some((choice) => choice.key === row.choiceKey && choice.ownSlot && !choice.kind))

/** The squad's weapon a whole-squad answer replaces on every body that took no substitute. */
const wholeOf = (choice: LoadoutChoice, option: LoadoutOption) => Boolean(choice.uniform || option.wholeSquad)

function modeOf(choice: LoadoutChoice, option: LoadoutOption, bodies: number): CountedMode {
  if (wholeOf(choice, option)) return 'whole'
  if (choice.room <= 1) return 'pick'
  if (bodies === 1 && choice.options.every((candidate) => candidate.max <= 1)) return 'toggle'
  return 'step'
}

function capLine(choice: LoadoutChoice, rows: readonly CountedRow[], bodies: number, holds: boolean): CapLine | null {
  const scored = rows.filter((row) => row.mode === 'step' || row.mode === 'toggle')
  if (!scored.length) return null
  const ids = scored.map((row) => row.option.id)
  const caps = (choice.caps ?? []).filter((cap) => cap.choices.some((id) => ids.includes(id)))
  const singles = caps.filter((cap) => cap.choices.length === 1)
  const all = caps.filter((cap) => ids.every((id) => cap.choices.includes(id))).toSorted((one, other) => one.max - other.max)[0]
  const each =
    ids.length > 1 &&
    scored.every((row) => row.mode === 'step') &&
    ids.every((id) => singles.some((cap) => cap.choices[0] === id && cap.each === singles[0]!.each))
      ? singles[0]!.each
      : null
  const singleRoom = ids.every((id) => singles.some((cap) => cap.choices[0] === id))
    ? sum(singles.filter((cap) => ids.includes(cap.choices[0]!)).map((cap) => cap.max))
    : Infinity
  const of = Math.min(choice.room, all?.max ?? Infinity, singleRoom)
  const per = caps.find((cap) => cap.perModels)?.perModels
  const scale = per ? ` per ${per} models` : ''
  const taken = sum(scored.map((row) => row.option.count))
  const gone = choice.replaces ?? []
  if (gone.length) {
    const parts = [
      ...(each !== null ? [`${each} of each`] : []),
      ...(all ? [ids.length > 1 ? `${all.each} in all` : `up to ${all.each}`] : []),
    ]
    const limits = parts.length ? ` · ${parts.join(', ')}${scale}` : ''
    // Beside the weapon it replaces, the box is one choice per model, which needs a meter only where not every model can swap.
    return holds
      ? { text: `One of these each${limits}`, taken, of, ...(of >= bodies ? { bare: true as const } : {}) }
      : { text: `In place of ${listed(gone.map(counted))}${limits}`, taken, of }
  }
  const everyBody = bodies > 1 && choice.room === bodies
  const text = all
    ? `Up to ${all.each}${ids.length > 1 ? ' of these' : ''}${scale}`
    : everyBody
      ? `${choice.optional ? 'Up to one' : 'One'}${ids.length > 1 ? ' of these' : ''} each`
      : `Up to ${of}${ids.length > 1 ? ' of these' : ''}`
  return { text, taken, of }
}

/** A line saying what a box allows, with no meter. */
export const bare = (text: string): CapLine => ({ text, taken: 0, of: 0, bare: true })

/** Every weapon nothing replaces and every choice of the card, in the order the model holds its weapons, add-ons last. */
export function choiceCard(model: LoadoutModel, choices: readonly LoadoutChoice[]): CardEntry[] {
  const bodies = modelCount(model, choices)
  const keys = [...new Set(model.rows.map((row) => row.choiceKey))]
  const groups: ChoiceGroup[] = keys
    .flatMap((key) => choices.filter((choice) => choice.key === key && !choice.kind))
    .map((choice) => {
      const rows = choice.options.map((option) => ({ option, mode: modeOf(choice, option, bodies) }))
      return { choice, rows, line: null }
    })
  const replacing = (name: string) => groups.filter(({ choice }) => choice.replaces?.some((piece) => sameWargear(piece.name, name)))
  const answered = ({ choice }: ChoiceGroup) => choice.options.some((option) => option.count > 0)
  // A group whose every weapon nothing else replaces is a choice of its own, those weapons its standing answer.
  const sole = (group: ChoiceGroup) =>
    Boolean(group.choice.replaces?.length) && group.choice.replaces!.every((piece) => replacing(piece.name).length === 1)
  const standingOf = (piece: LoadoutModel['fixed'][number]): Standing => {
    const count = loadoutFixedCount(model, piece, choices)
    const answers = replacing(piece.name)
    const away = sum(
      answers.map(({ choice }) => {
        const taken = sum(choice.options.map((option) => option.count))
        return taken * (choice.replaces?.find((gone) => sameWargear(gone.name, piece.name))?.count ?? 0)
      }),
    )
    return { name: piece.name, count, of: count + away > 1 ? count + away : null, answers }
  }
  const boxes = new Map<string, ChoiceBox>()
  const boxOf = (group: ChoiceGroup) => [...boxes.values()].find((box) => box.groups.some(({ choice }) => choice === group.choice))
  const entries: CardEntry[] = []
  const place = (box: ChoiceBox) => {
    if (boxes.has(box.key)) return
    boxes.set(box.key, box)
    entries.push({ kind: 'box', box })
  }
  // Answers taken outside a box that took its starting weapons away.
  const takenAway = (pieces: readonly string[], inside: readonly ChoiceGroup[]) =>
    bodies > 1
      ? []
      : groups
          .filter((group) => !inside.includes(group) && answered(group))
          .filter(({ choice }) => choice.replaces?.some((gone) => pieces.some((name) => sameWargear(gone.name, name))))
          .flatMap(({ choice }) => choice.options.filter((option) => option.count > 0).map((option) => option.name))
  const swapLine = (inside: readonly ChoiceGroup[]) =>
    inside.length === 1 && capLine(inside[0]!.choice, inside[0]!.rows, bodies, true)
      ? capLine(inside[0]!.choice, inside[0]!.rows, bodies, true)!
      : bare(inside.some(({ rows }) => rows.some((row) => row.mode === 'step')) ? 'One of these each' : 'One of these')

  for (const piece of model.fixed) {
    const replacers = replacing(piece.name)
    if (!replacers.length) {
      entries.push({ kind: 'carried', name: piece.name, count: loadoutFixedCount(model, piece, choices) })
      continue
    }
    const own = replacers.find(sole)
    if (own) {
      if (!boxOf(own)) {
        const pieces = own.choice.replaces!.map((gone) => gone.name)
        const held = model.fixed.filter((candidate) => pieces.some((name) => sameWargear(candidate.name, name))).map(standingOf)
        const per = (name: string) => own.choice.replaces!.find((gone) => sameWargear(gone.name, name))?.count ?? 1
        // Weapons a group only replaces together are one answer: the model holds them all, or what takes their place.
        const sets = Math.min(...held.map((one) => Math.floor(one.count / per(one.name))))
        const together: Standing =
          held.length === 1
            ? held[0]!
            : {
                name: held.map((one) => one.name).join(' and '),
                pieces: held.map((one) => one.name),
                count: sets,
                of: held[0]!.of,
                answers: [own],
              }
        // What the model holds beyond what the answer takes stays, as a Telemon's second projector beside its guns.
        const kept = held.length > 1 ? held.filter((one) => one.count > sets * per(one.name)) : []
        // A whole squad's swap with a few substitutes is one choice for the squad, then a line counting the few.
        const few = own.rows.some((row) => row.mode === 'whole') && own.rows.some((row) => row.mode === 'step')
        place({
          key: own.choice.key,
          line: few ? bare('One of these') : swapLine([own]),
          standing: [together],
          groups: [few ? { ...own, line: capLine(own.choice, own.rows, bodies, false) } : own],
          replacedBy: takenAway(pieces, [own]),
        })
        for (const one of kept) entries.push({ kind: 'carried', name: one.name, count: one.count - sets * per(one.name) })
      }
    } else {
      // Groups that stand in for this weapon alone share its box; those replacing it with others come after their last weapon.
      const alone = replacers.filter(({ choice }) => choice.replaces!.length === 1)
      if (alone.length)
        place({
          key: `weapon:${piece.name}`,
          line: swapLine(alone),
          standing: [standingOf(piece)],
          groups: alone.map((group) => ({ ...group, line: alone.length > 1 ? capLine(group.choice, group.rows, bodies, true) : null })),
          replacedBy: takenAway([piece.name], alone),
        })
      else entries.push({ kind: 'standing', standing: standingOf(piece) })
    }
    for (const group of replacers) {
      if (boxOf(group) || sole(group) || group.choice.replaces!.length === 1) continue
      const pieces = group.choice.replaces!.map((gone) => gone.name)
      const last = model.fixed.findLastIndex((held) => pieces.some((name) => sameWargear(held.name, name)))
      if (model.fixed[last] !== piece) continue
      place({
        key: group.choice.key,
        line: capLine(group.choice, group.rows, bodies, false) ?? bare(`In place of ${listed(group.choice.replaces!.map(counted))}`),
        standing: [],
        groups: [group],
        replacedBy: [],
      })
    }
  }
  const rest = groups.filter((group) => !boxOf(group))
  const lone = rest.filter(({ choice, rows }) => choice.addsOnly && rows.length === 1 && rows[0]!.mode === 'pick')
  for (const group of rest.filter((candidate) => !lone.includes(candidate))) {
    const { choice, rows } = group
    const picks = rows.every((row) => row.mode === 'pick')
    const line =
      capLine(choice, rows, bodies, false) ??
      bare(
        choice.replaces?.length && !choice.addsOnly
          ? `In place of ${listed(choice.replaces.map(counted))}`
          : picks && choice.optional
            ? 'Up to one of these'
            : 'One of these',
      )
    place({ key: choice.key, line, standing: [], groups: [group], replacedBy: [] })
  }
  // Wargear each taken or not on its own shares one box, as a Land Raider's hunter-killer missile and storm bolter.
  if (lone.length) place({ key: 'optional', line: bare('Optional'), standing: [], groups: lone, replacedBy: [] })
  // What the model always holds comes first, then what it chooses.
  return [...entries.filter((entry) => entry.kind !== 'box'), ...entries.filter((entry) => entry.kind === 'box')]
}

/** The answers pressing `optionId` gives, in order: first putting down any other answer that took one of the same weapons. */
export function stepsFor(group: ChoiceGroup, optionId: string, entries: readonly CardEntry[]): [string, string][] {
  const gone = group.choice.replaces ?? []
  const others = entries.flatMap((entry) =>
    entry.kind === 'box' ? entry.box.groups : entry.kind === 'standing' ? entry.standing.answers : [],
  )
  const clear = [...new Set(others)]
    .filter(({ choice }) => choice !== group.choice && choice.options.some((option) => option.count > 0))
    .filter(({ choice }) => choice.replaces?.some((piece) => gone.some((name) => sameWargear(piece.name, name.name))))
    .map(({ choice }): [string, string] => [choice.key, ''])
  return [...clear, [group.choice.key, optionId]]
}

/** The answers that give a starting weapon back: every answer now taken that replaced it. */
export const putBackSteps = (standing: Standing): [string, string][] =>
  standing.answers
    .filter(({ choice }) => choice.options.some((option) => option.count > 0))
    .map(({ choice }): [string, string] => [choice.key, ''])

/** The counts one more of `option` leaves, where its group has room and nothing else gives way; else none. */
export function oneMore(choice: LoadoutChoice, option: LoadoutOption): SpreadUpdate {
  const substitutes = choice.options.some((candidate) => candidate.wholeSquad)
  const pooled = choice.options.filter((candidate) => !substitutes || !candidate.wholeSquad).map((candidate) => candidate.id)
  return (counts) => {
    const taken = sum(pooled.map((id) => counts[id] ?? 0))
    if ((counts[option.id] ?? 0) >= option.max || taken >= choice.room) return null
    return { ...counts, [option.id]: (counts[option.id] ?? 0) + 1 }
  }
}

export const oneLess =
  (option: LoadoutOption): SpreadUpdate =>
  (counts) =>
    (counts[option.id] ?? 0) > 0 ? { ...counts, [option.id]: (counts[option.id] ?? 0) - 1 } : null

/** The squad putting its whole-squad answer down, back to the weapon it replaced, leaving any substitutes standing. */
export const wholeSquadDown =
  (choice: LoadoutChoice): SpreadUpdate =>
  (counts) => {
    const whole = choice.options.filter((candidate) => wholeOf(choice, candidate) && (counts[candidate.id] ?? 0) > 0)
    return whole.length ? { ...counts, ...Object.fromEntries(whole.map((candidate) => [candidate.id, 0])) } : null
  }

/** The squad taking `option` whole, or putting its whole-squad answer down, which leaves any substitutes standing. */
export const wholeSquad =
  (choice: LoadoutChoice, option: LoadoutOption): SpreadUpdate =>
  (counts) => {
    const whole = choice.options.filter((candidate) => wholeOf(choice, candidate)).map((candidate) => candidate.id)
    const cleared = Object.fromEntries(whole.map((id) => [id, 0]))
    return (counts[option.id] ?? 0) > 0 ? { ...counts, ...cleared } : { ...counts, ...cleared, [option.id]: choice.room }
  }

/** A group of models moving from one weapon to another together, as a squad's two plasma gunners taking meltaguns. */
export const moveTo =
  (from: string, to: string): SpreadUpdate =>
  (counts) =>
    from !== to && (counts[from] ?? 0) > 0 ? { ...counts, [from]: 0, [to]: (counts[to] ?? 0) + counts[from]! } : null

/**
 * One more of an option, leaving the unit to say whether it has room: an option's own maximum counts what the unit holds
 * now, so it reads none left for a specialist that is only moving from one form to the other.
 */
export const oneAdded =
  (optionId: string): SpreadUpdate =>
  (counts) => ({ ...counts, [optionId]: (counts[optionId] ?? 0) + 1 })

/** A specialist: an answer that takes a model of its own, offered as a swap, an add-on or both; `form` is the one taken. */
export type Special = { option: LoadoutOption; swap?: ChoiceGroup; addOn?: ChoiceGroup; form: 'swap' | 'addOn' | null }

/**
 * A squad whose weapon swap and add-ons each model answers only one of, as a Tempestus Command Squad, read model by model:
 * those keeping the weapon, groups swapping it for another weapon, and each specialist once, though its option may be
 * offered both as a swap and on top of the weapon. `addOns` are the boxes the specialists stand for.
 */
export type SquadLoadout = {
  key: string
  swap: ChoiceGroup
  weapon: { name: string; count: number }
  weapons: CountedRow[]
  specials: Special[]
  line: string | null
  addOns: string[]
}

/** The squad's swap read model by model, where its card has one; `special` tells a specialist from a plain weapon. */
export function squadLoadout(card: readonly CardEntry[], bodies: number, special: (option: LoadoutOption) => boolean): SquadLoadout | null {
  if (bodies < 2) return null
  const boxes = card.flatMap((entry) => (entry.kind === 'box' ? [entry.box] : []))
  for (const box of boxes) {
    const swap = box.groups[0]
    if (box.standing.length !== 1 || box.groups.length !== 1 || !swap!.rows.every((row) => row.mode === 'step')) continue
    const partners = boxes.filter(
      (other) =>
        other.groups.length === 1 && other.groups[0]!.choice.addsOnly && swap!.choice.oneWith?.includes(other.groups[0]!.choice.key),
    )
    if (!partners.length) continue
    const addOns = partners.map((partner) => partner.groups[0]!)
    const offered = [...swap!.rows.filter((row) => special(row.option)), ...addOns.flatMap(({ rows }) => rows)].map((row) => row.option)
    const specials = [...new Map(offered.map((option) => [option.id, option])).values()].map((option): Special => {
      const inSwap = swap!.rows.find((row) => row.option.id === option.id)
      const addOn = addOns.find(({ rows }) => rows.some((row) => row.option.id === option.id))
      const held = addOn?.rows.find((row) => row.option.id === option.id)!.option.count
      return {
        option,
        ...(inSwap ? { swap: swap! } : {}),
        ...(addOn ? { addOn } : {}),
        form: inSwap && inSwap.option.count > 0 ? 'swap' : held ? 'addOn' : null,
      }
    })
    // A specialist is one model, so a squad offering several of one is left as its boxes draw it.
    const forms = specials.flatMap(({ option, swap: inSwap, addOn }) =>
      [inSwap, addOn].flatMap((group) => group?.rows.filter((row) => row.option.id === option.id) ?? []),
    )
    if (forms.some(({ option }) => option.max > 1)) return null
    const weapons = swap!.rows.filter((row) => !special(row.option))
    // An add-on's bearer keeps the weapon, so it is counted among the specialists, not those only holding the weapon.
    const bearers = sum(addOns.flatMap(({ rows }) => rows.map((row) => row.option.count)))
    return {
      key: box.key,
      swap: swap!,
      weapon: { name: box.standing[0]!.name, count: box.standing[0]!.count - bearers },
      weapons,
      specials,
      line: limits(
        swap!.choice,
        weapons.map((row) => row.option.id),
      ),
      addOns: partners.map((partner) => partner.key),
    }
  }
  return null
}

/** The caps a squad's weapon swaps share, said once: how many of each, and how many in all. */
function limits(choice: LoadoutChoice, ids: readonly string[]): string | null {
  const caps = choice.caps ?? []
  const singles = ids.map((id) => caps.find((cap) => cap.choices.length === 1 && cap.choices[0] === id))
  const each = singles.length && singles.every((cap) => cap && cap.each === singles[0]!.each) ? singles[0]!.each : null
  const all = caps.find((cap) => cap.choices.length > 1 && ids.every((id) => cap.choices.includes(id)))
  const parts = [
    ...(each !== null ? [`${each === 1 ? 'one' : each} of each`] : []),
    ...(all ? [`${all.each} in all${all.perModels ? ` per ${all.perModels} models` : ''}`] : []),
  ]
  return parts.length ? parts.join(', ') : null
}

/** How a row tells itself apart from the same option a card offers elsewhere, by `choiceKey/optionId`. */
export type TwinNote = { form: string; taken: string | null; rules: boolean }

/**
 * Each row of an option the card offers both in place of a weapon and on top of what the model holds, as a Tempestus
 * Scion's Medi-pack: which form it is, what holds it when another form is taken, and whether it says the option's rules.
 * The add-on gives all a swap does and keeps the weapons, so it says them unless a swap is the form taken.
 */
export function twinNotes(card: readonly CardEntry[]): Map<string, TwinNote> {
  const groups = card.flatMap((entry) => (entry.kind === 'box' ? entry.box.groups : []))
  const weapons = (group: ChoiceGroup) => (group.choice.addsOnly ? [] : (group.choice.replaces ?? []).map(counted))
  const notes = new Map<string, TwinNote>()
  for (const group of groups) {
    for (const { option } of group.rows) {
      const offering = groups.filter(({ rows }) => rows.some((row) => row.option.id === option.id))
      const addOn = offering.find(({ choice }) => choice.addsOnly)
      const swaps = offering.filter((other) => weapons(other).length)
      if (!addOn || !swaps.length || (group !== addOn && !swaps.includes(group))) continue
      const kept = listed([...new Set(swaps.flatMap(weapons))])
      const held = offering.find(({ rows }) => rows.some((row) => row.option.id === option.id && row.option.count > 0))
      const elsewhere = held && held !== group && (held === addOn || swaps.includes(held)) ? held : undefined
      notes.set(`${group.choice.key}/${option.id}`, {
        form: group === addOn ? `Keeps ${kept}` : `Without ${listed(weapons(group))}`,
        taken: elsewhere ? `Already taken, ${elsewhere === addOn ? `keeping ${kept}` : `without ${listed(weapons(elsewhere))}`}` : null,
        rules: (held ?? addOn) === group,
      })
    }
  }
  return notes
}
