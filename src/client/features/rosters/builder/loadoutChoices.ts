import { uniqueBy } from '../../../../core/collections'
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

/**
 * A cap the rows under it share, said before the first press and counted as presses land, unless it is `bare`: no cap at
 * all. `label` is the place or role its rows fill, said before the text, which is empty where the label is all it says.
 */
export type CapLine = { text: string; taken: number; of: number; bare?: true; label?: string }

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
export const counted = ({ name, count }: { name: string; count: number }) => (count > 1 ? `${count}× ${name}` : name)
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

/** The caps a box's options share: each option's own, if all alike, and the one over them all, if any. */
function sharedCaps(choice: LoadoutChoice, ids: readonly string[], stepped: boolean) {
  const caps = (choice.caps ?? []).filter((cap) => cap.choices.some((id) => ids.includes(id)))
  const singles = caps.filter((cap) => cap.choices.length === 1)
  const all = caps.filter((cap) => ids.every((id) => cap.choices.includes(id))).toSorted((one, other) => one.max - other.max)[0]
  const each =
    ids.length > 1 && stepped && ids.every((id) => singles.some((cap) => cap.choices[0] === id && cap.each === singles[0]!.each))
      ? singles[0]!.each
      : null
  return { singles, all, each, per: caps.find((cap) => cap.perModels)?.perModels, many: ids.length > 1 }
}

/** Shared caps said once, as how many of each and how many in all. */
function capWords({ all, each, per, many }: ReturnType<typeof sharedCaps>): string | null {
  const parts = [...(each !== null ? [`${each} of each`] : []), ...(all ? [many ? `${all.each} in all` : `up to ${all.each}`] : [])]
  return parts.length ? `${parts.join(', ')}${per ? ` per ${per} models` : ''}` : null
}

function capLine(choice: LoadoutChoice, rows: readonly CountedRow[], bodies: number, holds: boolean): CapLine | null {
  const scored = rows.filter((row) => row.mode === 'step' || row.mode === 'toggle')
  if (!scored.length) return null
  const ids = scored.map((row) => row.option.id)
  const shared = sharedCaps(
    choice,
    ids,
    scored.every((row) => row.mode === 'step'),
  )
  const { singles, all, per } = shared
  const singleRoom = ids.every((id) => singles.some((cap) => cap.choices[0] === id))
    ? sum(singles.filter((cap) => ids.includes(cap.choices[0]!)).map((cap) => cap.max))
    : Infinity
  const of = Math.min(choice.room, all?.max ?? Infinity, singleRoom)
  const scale = per ? ` per ${per} models` : ''
  const taken = sum(scored.map((row) => row.option.count))
  const gone = choice.replaces ?? []
  if (gone.length) {
    const words = capWords(shared)
    const limits = words ? ` · ${words}` : ''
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

/**
 * A box with its choices' place said beside its own line, where every choice in it fills the same one. A box whose
 * choices fill different places, or only some of them one, says none, so a place never reads as covering another
 * choice's rows.
 */
function labelled(box: ChoiceBox): ChoiceBox {
  const [first] = box.groups.map(({ choice }) => choice.slotLabel)
  return first && box.groups.every(({ choice }) => choice.slotLabel === first) ? { ...box, line: { ...box.line, label: first } } : box
}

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
  const place = (unlabelled: ChoiceBox) => {
    if (boxes.has(unlabelled.key)) return
    const box = labelled(unlabelled)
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

/** The counts of a group putting down everything it holds. */
export const noneOf =
  (choice: LoadoutChoice): SpreadUpdate =>
  () =>
    Object.fromEntries(choice.options.map((option) => [option.id, 0]))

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

/**
 * A specialist: an answer that takes a model of its own, offered as a swap, an add-on or both; `form` is the one taken,
 * and `most` how many the unit has room for.
 */
export type Special = {
  option: LoadoutOption
  swap?: ChoiceGroup
  addOn?: ChoiceGroup
  form: 'swap' | 'addOn' | null
  most: number
  /** Whether a limit counts it among the swapped weapons. */
  counted: boolean
  /** The places of the choices offering it, said on its row where the specialists share none. */
  label?: string
}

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
  header: CapLine
  /** The place or role the specialists fill, where every choice offering one fills the same. */
  specialsLabel?: string
  addOns: string[]
}

/**
 * What the squad's swaps allow, said over them: their shared caps and, where those caps hold all of them, a meter that
 * counts the specialists a limit names with them.
 */
function swapHeader(weapon: string, choice: LoadoutChoice, weapons: readonly CountedRow[], specials: readonly Special[]): CapLine {
  const shared = sharedCaps(
    choice,
    weapons.map((row) => row.option.id),
    true,
  )
  const among = specials.filter((special) => special.counted)
  const words = capWords(shared)
  const text = `In place of ${weapon}${words ? ` · ${words}${among.length ? `, counting ${listed(among.map(({ option }) => option.name))}` : ''}` : ''}`
  if (!shared.all) return bare(text)
  const taken =
    sum(weapons.filter((row) => shared.all!.choices.includes(row.option.id)).map((row) => row.option.count)) +
    sum(
      among.map(
        ({ option, form, swap, addOn }) =>
          (form === 'swap' ? swap : form === 'addOn' ? addOn : undefined)?.rows.find((row) => row.option.id === option.id)?.option.count ??
          0,
      ),
    )
  return { text, taken, of: shared.all.max }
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
    const weapons = swap!.rows.filter((row) => !special(row.option))
    const ids = weapons.map((row) => row.option.id)
    // A limit naming a specialist with the swapped weapons counts it among them, as a cyclone among heavy weapons.
    const among = (option: LoadoutOption, group: ChoiceGroup | undefined) =>
      (group?.choice.joint ?? [])
        .filter(({ choices }) => choices.includes(option.id) && ids.some((id) => choices.includes(id)))
        .map(({ max }) => max)
    const offered = [...swap!.rows.filter((row) => special(row.option)), ...addOns.flatMap(({ rows }) => rows)].map((row) => row.option)
    const specials = [...new Map(offered.map((option) => [option.id, option])).values()].map((option): Special => {
      const inSwap = swap!.rows.find((row) => row.option.id === option.id)
      const addOn = addOns.find(({ rows }) => rows.some((row) => row.option.id === option.id))
      const held = addOn?.rows.find((row) => row.option.id === option.id)!.option.count
      const shared = [...among(option, inSwap && swap!), ...among(option, addOn)]
      const form = inSwap && inSwap.option.count > 0 ? 'swap' : held ? 'addOn' : null
      // It says the place of the form it is taken in, or untaken, of the form a press takes: the add-on where it has one.
      const label = (form === 'swap' ? swap! : (addOn ?? swap!)).choice.slotLabel
      return {
        ...(label ? { label } : {}),
        option,
        ...(inSwap ? { swap: swap! } : {}),
        ...(addOn ? { addOn } : {}),
        form,
        // A limit shared with the swaps holds at the unit's size whatever is taken, where an option's own `max` shrinks as
        // the swaps fill it.
        most: shared.length
          ? Math.min((addOn ?? swap!).choice.room, ...shared)
          : Math.max(
              ...[inSwap, addOn?.rows.find((row) => row.option.id === option.id)].flatMap((row) =>
                row ? [Math.max(row.option.max, row.option.count)] : [],
              ),
            ),
        counted: shared.length > 0,
      }
    })
    // A specialist offered both ways is one model whose form is switched, which several of it could not say.
    if (specials.some(({ swap: inSwap, addOn, most }) => inSwap && addOn && most > 1)) return null
    // An add-on's bearer keeps the weapon, so it is counted among the specialists, not those only holding the weapon.
    const bearers = sum(addOns.flatMap(({ rows }) => rows.map((row) => row.option.count)))
    const header = swapHeader(box.standing[0]!.name, swap!.choice, weapons, specials)
    const offering = [...new Set(specials.flatMap((one) => [one.swap, one.addOn].flatMap((group) => group ?? [])))]
    const [specialsLabel] = offering.map(({ choice }) => choice.slotLabel)
    return {
      key: box.key,
      swap: swap!,
      weapon: { name: box.standing[0]!.name, count: box.standing[0]!.count - bearers },
      weapons,
      specials,
      header: box.line.label ? { ...header, label: box.line.label } : header,
      ...(specialsLabel && offering.every(({ choice }) => choice.slotLabel === specialsLabel) ? { specialsLabel } : {}),
      addOns: partners.map((partner) => partner.key),
    }
  }
  return null
}

/**
 * The Overlord's Resurrection Orb: whether it is taken, what it adds, and the answer that takes or puts it down, which
 * only a weapon it comes with gives.
 */
export type Orb = { taken: boolean; points?: number; steps?: [string, string][] }

/** VS Data stores the Overlord's Orb with each compatible weapon. Keep those IDs when editing either piece. */
export function overlordWeapons(choice: LoadoutChoice) {
  const unit = 'necrons.overlord.'
  if (choice.key !== `${unit}overlord-tachyon-arrow-and-overlords-blade` || choice.options.length !== 4) return undefined
  const pairs = ['staff-of-light', 'voidscythe'].flatMap((slug) => {
    const weapon = choice.options.find(({ id }) => id === `${unit}${slug}`)
    const withOrb = choice.options.find(({ id }) => id === `${unit}resurrection-orb-and-${slug}`)
    return weapon && withOrb ? [{ weapon, withOrb }] : []
  })
  if (pairs.length !== 2) return undefined
  const equipped = pairs.find(({ weapon, withOrb }) => weapon.count > 0 || withOrb.count > 0)
  const hasOrb = Boolean(equipped?.withOrb.count)
  const orb: Orb = equipped
    ? {
        taken: hasOrb,
        points: equipped.withOrb.points - equipped.weapon.points,
        steps: [[choice.key, hasOrb ? equipped.weapon.id : equipped.withOrb.id]],
      }
    : { taken: false }
  return { pairs, equipped, hasOrb, orb }
}

/** Something a slot could hold instead, and the answers that take it, given in order. */
export type SlotOffer = { key: string; name: string; pieces?: readonly string[]; points?: number; note?: string; steps: [string, string][] }

/**
 * One place on a lone model's card: what it holds and how many, or `null` for optional wargear not taken, and what it
 * offers in its place. `replaces` names the weapons a swap or set took away; `line` says what an optional choice allows;
 * `label` names the place its box fills, as a tank's Sponsons; `orb` is the Overlord's Resurrection Orb, taken beside
 * the weapon the slot holds.
 */
export type WeaponSlot = {
  key: string
  held: { name: string; pieces?: readonly string[]; points?: number; count: number } | null
  replaces?: string[]
  /** What the unit must hold to keep what this slot holds, as "Only for a unit that takes Chainfist." */
  prerequisites?: string[]
  line?: string
  label?: string
  offers: SlotOffer[]
  orb?: Orb
}

/**
 * A lone model's choices read as slots, as a character or a vehicle holds its wargear: one per weapon it holds, each
 * offering its swaps and every set that replaces it, a set taken in place of the weapons it replaced, and optional
 * wargear starting on None. What adds on its own and anything counted stay boxes, in `rest`. With `orb`, the Overlord's
 * weapons are offered without the Resurrection Orb VS Data pairs them with, which the slot carries as its own toggle.
 */
export function weaponSlots(
  card: readonly CardEntry[],
  bodies: number,
  { orb = false }: { orb?: boolean } = {},
): { slots: WeaponSlot[]; rest: CardEntry[] } {
  if (bodies !== 1) return { slots: [], rest: [...card] }
  const picks = ({ rows }: ChoiceGroup) => rows.every((row) => row.mode === 'pick')
  // Only answers a press gives whole: a counted group keeps its stepper box, so its options are never offered twice.
  const groups = [
    ...new Set(
      card.flatMap((entry) => (entry.kind === 'box' ? entry.box.groups : entry.kind === 'standing' ? entry.standing.answers : [])),
    ),
  ].filter(picks)
  /**
   * `option` offered under the name of `shown`, as the Overlord's Voidscythe that keeps the Orb it comes with, noting
   * what else it takes away and what the unit must hold for it to stay offered.
   */
  const offer = (group: ChoiceGroup, option: LoadoutOption, note?: string, shown: LoadoutOption = option): SlotOffer => {
    const needs = group.choice.prerequisites?.join(' ')
    const said = note && needs ? `${note}. ${needs}` : (note ?? needs)
    return {
      key: `${group.choice.key}/${shown.id}`,
      name: shown.name,
      ...(shown.pieces ? { pieces: shown.pieces } : {}),
      ...(shown.points ? { points: shown.points } : {}),
      ...(said ? { note: said } : {}),
      steps: stepsFor(group, option.id, card),
    }
  }
  const untaken = (group: ChoiceGroup, note?: string) =>
    group.rows.filter(({ option }) => option.count === 0).map(({ option }) => offer(group, option, note))
  const isSet = ({ choice }: ChoiceGroup) => !choice.addsOnly && (choice.replaces?.length ?? 0) > 1
  const replacing = (group: ChoiceGroup, name: string) => group.choice.replaces?.some((gone) => sameWargear(gone.name, name)) ?? false
  /** Every set not taken that replaces one of `weapons`, but those already offered as the slot's own, saying what else it takes away. */
  const setsFor = (weapons: readonly string[], own: readonly ChoiceGroup[]) =>
    groups
      .filter((group) => isSet(group) && !own.includes(group) && weapons.some((name) => replacing(group, name)))
      .flatMap((group) => {
        const others = group.choice.replaces!.map((gone) => gone.name).filter((name) => !weapons.some((held) => sameWargear(held, name)))
        return untaken(group, others.length ? `Also replaces ${listed(others)}` : undefined)
      })
  const takenAll = (inside: readonly ChoiceGroup[]) =>
    inside.flatMap((group) => group.rows.filter(({ option }) => option.count > 0).map(({ option }) => ({ group, option })))
  const takenIn = (inside: readonly ChoiceGroup[]) => takenAll(inside)[0]
  const unique = (offers: readonly SlotOffer[]) => uniqueBy(offers, ({ key }) => key)

  const slots: WeaponSlot[] = []
  const rest: CardEntry[] = []
  for (const entry of card) {
    if (entry.kind === 'carried') {
      rest.push(entry)
      continue
    }
    if (entry.kind === 'standing') {
      // Only a set replaces it, so it is held until one is taken, and that set's slot stands in its place. A counted set
      // keeps its box instead, so the weapon keeps its slot while another set's menu still offers to replace it, saying
      // what took it.
      const { standing } = entry
      const sets = setsFor(standing.pieces ?? [standing.name], [])
      const taken = takenAll(standing.answers)
      if (standing.count > 0) slots.push({ key: `held:${standing.name}`, held: standing, offers: sets })
      else if (sets.length && taken.length && !taken.some(({ group }) => picks(group)))
        slots.push({
          key: `held:${standing.name}`,
          held: standing,
          line: `Replaced by ${listed(taken.map(({ option }) => option.name))}`,
          offers: sets,
        })
      continue
    }
    const { box } = entry
    const standing = box.standing[0]
    const label = box.line.label ? { label: box.line.label } : {}
    if (!box.groups.every(picks)) {
      rest.push(entry)
    } else if (standing) {
      const pieces = standing.pieces ?? [standing.name]
      const sets = setsFor(pieces, box.groups)
      const paired = orb && box.groups.length === 1 ? overlordWeapons(box.groups[0]!.choice) : undefined
      // The Overlord's weapons are offered bare, each keeping the Orb if the one held has it.
      const own = paired
        ? paired.pairs
            .filter((pair) => pair !== paired.equipped)
            .map(({ weapon, withOrb }) => offer(box.groups[0]!, paired.hasOrb ? withOrb : weapon, undefined, weapon))
        : box.groups.flatMap((group) => untaken(group))
      const shown = (option: LoadoutOption) => (paired?.equipped?.withOrb === option ? paired.equipped.weapon : option)
      const taken = takenAll(box.groups)
      const from = slots.length
      if (standing.count === 0 && box.replacedBy.length) {
        // A set holding this weapon's place is drawn as the set's own slot. One counted keeps its box, so the weapon keeps
        // its slot, and the swaps in its menu, saying what took it.
        const drawn = groups.some(
          (group) => isSet(group) && !box.groups.includes(group) && takenIn([group]) && pieces.some((name) => replacing(group, name)),
        )
        if (drawn) continue
        slots.push({
          key: box.key,
          held: standing,
          line: `Replaced by ${listed(box.replacedBy)}`,
          ...label,
          offers: unique([...own, ...sets]),
        })
      } else if (standing.count > 0 || !taken.length) {
        // Where some are still held, as one of a Nob's two pistols, what took another's place answers for the box's swaps.
        slots.push({ key: box.key, held: standing, ...label, offers: unique([...(taken.length ? [] : own), ...sets]) })
      }
      // Each answer taken holds the place of the weapon it replaced, offering it back.
      for (const { group, option } of taken) {
        // Said with how many it gives back, as a Devilfish's 2× Twin pulse carbine beside its 2× Smart missile system.
        const given = counted({
          name: standing.name,
          count: group.choice.replaces?.find((gone) => sameWargear(gone.name, standing.name))?.count ?? 1,
        })
        const back: SlotOffer = { key: `${box.key}/back`, name: given, pieces: standing.pieces, steps: [[group.choice.key, '']] }
        slots.push({
          key: slots.length === from ? box.key : `${box.key}/${group.choice.key}/${option.id}`,
          held: shown(option),
          replaces: [given],
          ...(group.choice.prerequisites ? { prerequisites: group.choice.prerequisites } : {}),
          ...label,
          offers: unique([back, ...own, ...sets]),
        })
      }
      if (paired && slots[from]) slots[from] = { ...slots[from], orb: paired.orb }
    } else if (box.groups.every(isSet)) {
      // A set not taken is offered from each weapon it replaces; one taken holds their place, offering them back, each
      // one's own swaps and the other sets over them.
      const taken = takenIn(box.groups)
      if (!taken) continue
      const gone = taken.group.choice.replaces!.map((piece) => piece.name)
      const swaps = gone.flatMap((name) =>
        groups
          .filter((group) => !isSet(group) && !group.choice.addsOnly && replacing(group, name))
          .flatMap((group) => untaken(group, `In place of ${name}`)),
      )
      slots.push({
        key: box.key,
        held: taken.option,
        replaces: gone,
        ...label,
        offers: unique([
          { key: `${box.key}/back`, name: listed(gone), pieces: gone, steps: [[taken.group.choice.key, '']] },
          ...untaken(taken.group),
          ...swaps,
          ...setsFor(gone, [taken.group]),
        ]),
      })
    } else if (box.key !== 'optional' && box.groups.length === 1) {
      const group = box.groups[0]!
      const taken = takenIn(box.groups)
      const none: SlotOffer = { key: `${box.key}/none`, name: 'None', steps: [[group.choice.key, '']] }
      slots.push({
        key: box.key,
        held: taken?.option ?? null,
        line: box.line.text,
        ...label,
        offers: [...(taken && group.choice.optional ? [none] : []), ...untaken(group)],
      })
    } else {
      rest.push(entry)
    }
  }
  return { slots, rest }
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
