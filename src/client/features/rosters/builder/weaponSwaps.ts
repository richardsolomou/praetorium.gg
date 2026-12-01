import { sameWargear, wargearKey } from '../../../../core/wargearNames'
import {
  type LoadoutChoice,
  loadoutFixedCount,
  type LoadoutModel,
  modelCount,
  weaponProfilesFor,
  type WeaponProfileData,
} from './loadoutModel'

/**
 * A one-model card read as the weapons it can hold rather than the option groups that hand them out.
 *
 * A character's datasheet offers swaps ("this model's Bolt Pistol can be replaced with…") and sets that replace
 * several weapons at once. Listing each group with its options names the same weapon again and again, so here
 * every weapon is listed once and a tap on it is translated back into the one answer to one group that gets it,
 * with what that answer brings along and takes away worked out from the picks as they stand.
 */

/** One option group and the weapons the model starts with that it takes away, read from the group's name. */
export type SwapGroup = { choice: LoadoutChoice; gone: string[] }

type Counted = { key: string; name: string; count: number }

/** One answer to one group, and what it changes from the picks as they stand. */
export type SwapMove = {
  choice: LoadoutChoice
  optionId: string
  gone: readonly string[]
  /** How the unit's cost changes: the answer's points less those of the answers it puts down. */
  points: number
  gains: Counted[]
  losses: Counted[]
}

/** A weapon that can take one starting weapon's place in either of two groups, as a Power Fist for fists or bolter. */
export type SwapSlot = { group: SwapGroup; optionId: string; active: boolean; move: SwapMove | null }

export type SwapBand = 'Ranged' | 'Melee' | 'Wargear'

export type SwapRow = {
  key: string
  name: string
  count: number
  band: SwapBand
  /** A weapon the model starts with, which is put down only by taking something in its place. */
  starts: boolean
  /** A weapon the model starts with that nothing can replace, which is carried rather than chosen. */
  fixed: boolean
  /** A piece that only ever comes on top of another, as a Resurrection Orb or a Storm Shield. */
  optional: boolean
  /** The groups this weapon stands in for one starting weapon in, where there are two or more. */
  slots: SwapSlot[]
  /** What a tap on the card does, if anything. */
  tap: SwapMove | null
  /** The ways to the weapon where several reach it and none is a slot of its own. */
  ways: SwapMove[]
  /** What the answer that gave a weapon now held costs, as the counted card prints beside an option. */
  points: number
  /** The weapon and the pieces that ride with it, where a piece only ever comes and goes with it. */
  pieces?: string[]
  /** Those riders, which its marks need not offer again as gains. */
  riders?: string[]
  /** The choice this row is one answer of, drawn as one box under a line saying its rule. */
  box?: { key: string; rule: BoxRule }
}

/** A box's rule: exactly one of its rows, at most one, or any of them, each on its own. */
export type BoxRule = 'one' | 'upToOne' | 'optional'

export const BANDS: readonly SwapBand[] = ['Ranged', 'Melee', 'Wargear']

const partsOf = (name: string) => name.split(' and ')

/** "2× Master-crafted Power Weapon", or VS Data's "2 Heavy bolter", as the weapon and how many. */
const partWeapon = (part: string) => {
  const many = /^(\d+)(?:×\s*|\s+)/.exec(part)
  return many ? { name: part.slice(many[0].length), count: Number(many[1]) } : { name: part, count: 1 }
}

/** One part of an option's name, keyed so "2× Power Weapon" and "Power Weapon" stay apart. */
const partKey = (part: string) => {
  const { name, count } = partWeapon(part)
  return count > 1 ? `${count}×${wargearKey(name)}` : wargearKey(name)
}
const partsKey = (parts: readonly string[]) => parts.map(partKey).sort().join('|')

/**
 * The option a group holds, read from the counts: a press is drawn from the list's draft before its price comes back,
 * and VS Data names a group's answer by its counts alone, so `chosen` can lag a press behind.
 */
const answerOf = (choice: LoadoutChoice) => choice.options.find((option) => option.count > 0)?.id ?? ''

const overlaps = (left: readonly string[], right: readonly string[]) => left.some((name) => right.some((other) => sameWargear(name, other)))

/**
 * What a group takes away, read from its name, as "Lieutenant Bolt Pistol and Master-crafted Bolter". Trusted only
 * where every part is a weapon the model starts with; a group named otherwise is not a swap.
 */
function replaced(choice: LoadoutChoice, model: LoadoutModel) {
  if (!choice.optional) return []
  // VS Data says what an option replaces, which a name such as "Knives and Fists" cannot; this card takes one of each.
  const prefix = `${model.name} `
  const names = choice.replaces?.length
    ? choice.replaces.every((piece) => piece.count === 1)
      ? choice.replaces.map((piece) => piece.name)
      : []
    : choice.name.startsWith(prefix)
      ? choice.name.slice(prefix.length).split(' and ')
      : []
  return names.every((name) => model.fixed.some((piece) => sameWargear(piece.name, name))) ? names : []
}

export function swapGroupsOf(model: LoadoutModel, choices: readonly LoadoutChoice[]): SwapGroup[] {
  const keys = [...new Set(model.rows.map((row) => row.choiceKey))]
  return keys
    .flatMap((key) => choices.filter((choice) => choice.key === key && !choice.kind))
    .map((choice) => ({ choice, gone: replaced(choice, model) }))
}

/**
 * Whether a card reads as weapon swaps: one model, and every group an either-or named for the weapons it replaces, or
 * one that replaces nothing, as a Lokhust Lord's Nanoscarab Amulet or Resurrection Orb, whose pieces are optional wargear.
 * Squads, models that are themselves an option, and groups named some other way keep the card that counts each row.
 */
export function drawsAsSwaps(model: LoadoutModel, choices: readonly LoadoutChoice[]) {
  const groups = swapGroupsOf(model, choices)
  const pieces = (choice: LoadoutChoice) => choice.options.flatMap((option) => partsOf(option.name).map((part) => partWeapon(part).name))
  // An add-on's pieces get a row of their own each, so one the model holds or another group gives, as a Chaos Rhino's
  // second Combi-bolter, keeps the counted card.
  const addOn = (choice: LoadoutChoice) =>
    choice.addsOnly &&
    choice.optional &&
    !pieces(choice).some(
      (name) =>
        model.fixed.some((piece) => sameWargear(piece.name, name)) ||
        groups.some((other) => other.choice !== choice && overlaps(pieces(other.choice), [name])),
    )
  return (
    modelCount(model, choices) === 1 &&
    model.members.every((member) => !member.choiceKey) &&
    groups.length > 0 &&
    groups.every(
      ({ choice, gone }) =>
        (gone.length > 0 || addOn(choice)) &&
        choice.ownSlot &&
        choice.room <= 1 &&
        !choice.carried &&
        !choice.uniform &&
        !choice.options.some((option) => option.wholeSquad),
    )
  )
}

/**
 * What the model holds when each group gives the answer `answer` returns. Its card counts the starting weapons it
 * still holds, so each swap answered now hands back what it took before the answers asked for are given.
 */
function holding(model: LoadoutModel, groups: readonly SwapGroup[], answer: (choice: LoadoutChoice) => string) {
  const held = new Map<string, Counted>()
  const add = (name: string, count: number) => {
    const key = wargearKey(name)
    const entry = held.get(key) ?? { key, name, count: 0 }
    entry.count = Math.max(0, entry.count + count)
    held.set(key, entry)
  }
  const choices = groups.map(({ choice }) => choice)
  for (const piece of model.fixed) add(piece.name, loadoutFixedCount(model, piece, choices))
  for (const { choice, gone } of groups) if (answerOf(choice)) for (const name of gone) add(name, 1)
  for (const { choice, gone } of groups) {
    const option = choice.options.find((candidate) => candidate.id === answer(choice))
    if (!option) continue
    for (const name of gone) add(name, -1)
    for (const part of partsOf(option.name)) {
      const weapon = partWeapon(part)
      add(weapon.name, weapon.count)
    }
  }
  return held
}

function differ(before: Map<string, Counted>, after: Map<string, Counted>) {
  const gains: Counted[] = []
  const losses: Counted[] = []
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(key)?.count ?? 0
    const now = after.get(key)?.count ?? 0
    const name = after.get(key)?.name ?? before.get(key)!.name
    if (now > was) gains.push({ key, name, count: now - was })
    if (was > now) losses.push({ key, name, count: was - now })
  }
  return { gains, losses }
}

const within = (small: readonly Counted[], large: readonly Counted[]) =>
  small.every((entry) => (large.find((other) => other.key === entry.key)?.count ?? 0) >= entry.count)

/** Of several ways to the same weapon, only those that neither bring along nor give up more than another one. */
function leanest(moves: readonly SwapMove[]) {
  const size = (move: SwapMove) => move.gains.length + move.losses.length
  return moves.filter(
    (move, at) =>
      !moves.some(
        (other, step) =>
          other !== move && within(other.gains, move.gains) && within(other.losses, move.losses) && (size(other) < size(move) || step < at),
      ),
  )
}

/**
 * The answers every group could give from here, each with what it would bring and take away. Answering one group
 * puts down any other group's answer that gives up one of the same weapons, as the steps of `stepsFor` do.
 */
function movesFrom(model: LoadoutModel, groups: readonly SwapGroup[]) {
  const now = holding(model, groups, answerOf)
  const moves: SwapMove[] = []
  for (const { choice, gone } of groups) {
    for (const answer of ['', ...choice.options.map((option) => option.id)]) {
      if (answer === answerOf(choice)) continue
      const next = new Map(groups.map((group) => [group.choice.key, answerOf(group.choice)]))
      for (const other of groups)
        if (other.choice !== choice && answerOf(other.choice) && overlaps(other.gone, gone)) next.set(other.choice.key, '')
      next.set(choice.key, answer)
      const { gains, losses } = differ(
        now,
        holding(model, groups, (candidate) => next.get(candidate.key) ?? ''),
      )
      if (!gains.length && !losses.length) continue
      // An answer costs its own points less those of the priced pieces it takes away, as a Shield-Captain's Praesidium Shield.
      const pointsOf = (group: LoadoutChoice, id: string | undefined) => {
        const option = group.options.find((candidate) => candidate.id === id)
        return option ? option.points - (group.replaces ?? []).reduce((total, piece) => total + piece.points * piece.count, 0) : 0
      }
      const points = groups.reduce(
        (total, { choice: group }) => total + pointsOf(group, next.get(group.key)) - pointsOf(group, answerOf(group)),
        0,
      )
      moves.push({ choice, optionId: answer, gone, points, gains, losses })
    }
  }
  return { now, moves }
}

/**
 * Pieces that only ever come on top of another: taking one off an option leaves another option of the same group, as
 * "Resurrection Orb and Voidscythe" beside "Voidscythe".
 */
function extrasOf(choice: LoadoutChoice) {
  const names = new Set(choice.options.map((option) => partsKey(partsOf(option.name))))
  const extras = new Set<string>()
  for (const option of choice.options) {
    const parts = partsOf(option.name)
    for (const part of parts) {
      const rest = parts.filter((candidate) => candidate !== part)
      if (rest.length && names.has(partsKey(rest))) extras.add(wargearKey(partWeapon(part).name))
    }
  }
  return extras
}

export const bandOf = (name: string, weapons: readonly WeaponProfileData[]): SwapBand => {
  const matching = weaponProfilesFor({ name }, weapons)
  if (matching.some((profile) => profile.type === 'Ranged Weapons')) return 'Ranged'
  if (matching.some((profile) => profile.type === 'Melee Weapons')) return 'Melee'
  return 'Wargear'
}

/**
 * Every weapon the card's model can hold, once, in the datasheet's order within ranged, melee and other wargear, and
 * what a tap on each would do from the picks as they stand.
 */
export function weaponSwaps(
  model: LoadoutModel,
  choices: readonly LoadoutChoice[],
  weapons: readonly WeaponProfileData[],
  /** Whether the unit takes a move's steps, pressed in order; one it would refuse part of is not offered. */
  takes: (steps: [string, string][]) => boolean = () => true,
): SwapRow[] {
  const groups = swapGroupsOf(model, choices)
  const { now, moves: found } = movesFrom(model, groups)
  const moves = found.filter((move) => takes(stepsFor(move, model, choices)))
  const starting = new Set(model.fixed.map((piece) => wargearKey(piece.name)))
  // What a priced piece the model starts with costs, which an answer that takes it away saves.
  const heldPrice = (name: string) =>
    groups.flatMap(({ choice }) => choice.replaces ?? []).find((piece) => sameWargear(piece.name, name))?.points ?? 0
  // An add-on group's pieces only ever come on top; so do the extras another group's options join to a weapon.
  const optional = new Set(
    groups.flatMap(({ choice }) =>
      choice.addsOnly
        ? choice.options.flatMap((option) => partsOf(option.name).map((part) => wargearKey(partWeapon(part).name)))
        : [...extrasOf(choice)],
    ),
  )

  // A weapon put down without taking another is offered first; then going back to what the model starts with.
  const rank = (move: SwapMove) =>
    !move.gains.length ? 0 : move.gains.every((gain) => starting.has(gain.key)) ? 1 + move.losses.length / 100 : 2 + move.gains.length

  // The weapons of a set taken now, which any other pick that removes one of them breaks up.
  const setParts = new Set(
    groups.flatMap(({ choice, gone }) => {
      const option = gone.length > 1 ? choice.options.find((candidate) => candidate.id === answerOf(choice)) : undefined
      return option ? partsOf(option.name).map((part) => wargearKey(partWeapon(part).name)) : []
    }),
  )
  const breaks = (move: SwapMove) => move.losses.some((loss) => setParts.has(loss.key))
  const backOnly = (move: SwapMove) => move.gains.every((gain) => starting.has(gain.key))

  // The datasheet's reading order: each starting weapon, then what can take its place, extras after what they join.
  const order: string[] = []
  const place = (name: string) => {
    const key = wargearKey(partWeapon(name).name)
    if (!order.includes(key)) order.push(key)
  }
  const swaps = groups.filter(({ choice }) => !choice.addsOnly)
  for (const { choice, gone } of [...swaps].sort((left, right) => left.gone.length - right.gone.length)) {
    gone.forEach(place)
    const extras = extrasOf(choice)
    const parts = choice.options.flatMap((option) => partsOf(option.name))
    parts.filter((part) => !extras.has(wargearKey(partWeapon(part).name))).forEach(place)
    parts.filter((part) => extras.has(wargearKey(partWeapon(part).name))).forEach(place)
  }
  for (const piece of model.fixed) place(piece.name)
  // What an add-on group gives comes after everything the model holds.
  for (const { choice } of groups) if (choice.addsOnly) choice.options.flatMap((option) => partsOf(option.name)).forEach(place)
  const names = new Map<string, string>()
  for (const piece of model.fixed) names.set(wargearKey(piece.name), piece.name)
  for (const { choice } of groups)
    for (const option of choice.options)
      for (const part of partsOf(option.name)) {
        const { name } = partWeapon(part)
        if (!names.has(wargearKey(name))) names.set(wargearKey(name), name)
      }

  const rows = order.map((key): SwapRow => {
    const name = names.get(key)!
    const count = now.get(key)?.count ?? 0
    const reaching = leanest(moves.filter((move) => move.gains.some((gain) => gain.key === key)))
    const isOptional = optional.has(key)
    const slots = groups.flatMap((group): SwapSlot[] => {
      if (group.gone.length !== 1) return []
      const option = group.choice.options.find(
        (candidate) => partsOf(candidate.name).length === 1 && sameWargear(partWeapon(candidate.name).name, name),
      )
      if (!option) return []
      const move = moves.find((candidate) => candidate.choice === group.choice && candidate.optionId === option.id) ?? null
      return [{ group, optionId: option.id, active: answerOf(group.choice) === option.id, move }]
    })
    // Breaking up a set is done the least way: a single swap, which hands back what the set replaced.
    const breaker =
      !count && setParts.size > 0 && reaching.length > 0 && reaching.every(breaks)
        ? ([...moves]
            .filter((move) => move.gains.some((gain) => gain.key === key) && breaks(move))
            .sort(
              (left, right) =>
                // A weapon the model starts with comes back by putting the set down, not by taking something else too.
                Number(starting.has(key) && !backOnly(left)) - Number(starting.has(key) && !backOnly(right)) ||
                Number(left.gone.length > 1) - Number(right.gone.length > 1) ||
                left.gains.length + left.losses.length - (right.gains.length + right.losses.length),
            )[0] ?? null)
        : null
    const one = reaching.length === 1 ? reaching[0]! : null
    // Like a radio button, a weapon already taken answers a tap only where it is an extra to put down.
    const drop =
      count && isOptional
        ? (moves
            .filter((move) => !move.gains.length && move.losses.some((loss) => loss.key === key))
            .sort((a, b) => rank(a) - rank(b))[0] ?? null)
        : null
    const tap = count ? drop : slots.length > 1 ? null : breaker ? breaker : slots.length === 1 ? (slots[0]!.move ?? one) : one
    return {
      key,
      name,
      count,
      band: bandOf(name, weapons),
      starts: starting.has(key),
      fixed: starting.has(key) && !groups.some(({ gone }) => gone.some((piece) => sameWargear(piece, name))),
      optional: isOptional,
      slots: slots.length > 1 ? slots : [],
      tap,
      // A weapon held can still be taken again in another place, as a Knight Tyrant's second Twin Desecrator Cannon.
      ways: !tap && slots.length <= 1 && !(count && isOptional) ? reaching : [],
      points: count
        ? (starting.has(key) ? heldPrice(name) : 0) +
          groups.reduce((total, { choice }) => {
            const option = choice.options.find((candidate) => candidate.id === answerOf(choice))
            const gives = option?.points && partsOf(option.name).some((part) => sameWargear(partWeapon(part).name, name))
            return total + (gives ? option.points : 0)
          }, 0)
        : 0,
    }
  })
  return boxed(withRiders(rows, groups, model, now), groups, model)
}

/**
 * Rows in band order, with each simple choice kept together at the end of its band as one box: a starting weapon with
 * what can take its place, add-ons of which at most one is taken, or a lone add-on. A box whose rows fall in different
 * bands goes among wargear, as an Impulsor's four arrays. Swaps that share a weapon, or give sets, keep their rows.
 */
function boxed(rows: SwapRow[], groups: readonly SwapGroup[], model: LoadoutModel): SwapRow[] {
  const keysOf = (choice: LoadoutChoice) => choice.options.map((option) => wargearKey(partWeapon(option.name).name))
  const single = (choice: LoadoutChoice) => choice.options.every((option) => partsOf(option.name).length === 1)
  // A row is a weapon, not an answer, so a box holds only answers of one piece each, none given by another group.
  const alone = (group: SwapGroup) =>
    single(group.choice) &&
    groups.every(
      (other) =>
        other === group || (!overlaps(other.gone, group.gone) && !keysOf(other.choice).some((key) => keysOf(group.choice).includes(key))),
    )
  type Box = { key: string; rule: BoxRule; keys: string[]; choices: LoadoutChoice[] }
  const boxes = groups.flatMap(({ choice, gone }, at): Box[] => {
    if (!alone(groups[at]!)) return []
    if (choice.addsOnly)
      return choice.options.length > 1 ? [{ key: choice.key, rule: 'upToOne', keys: keysOf(choice), choices: [choice] }] : []
    if (gone.length !== 1 || model.fixed.filter((piece) => sameWargear(piece.name, gone[0]!)).length !== 1) return []
    return [{ key: choice.key, rule: 'one', keys: [wargearKey(gone[0]!), ...keysOf(choice)], choices: [choice] }]
  })
  // Lone add-ons, each taken or not on its own, share one box, as a Land Raider's hunter-killer missile and storm bolter.
  const lone = groups
    .filter((group) => alone(group) && group.choice.addsOnly && group.choice.options.length === 1)
    .map(({ choice }) => choice)
  if (lone.length) boxes.push({ key: 'optional', rule: 'optional', keys: lone.flatMap(keysOf), choices: lone })
  const owner = (row: SwapRow) => boxes.findIndex(({ keys }) => keys.includes(row.key))
  const bandOfBox = boxes.map((_, at) => {
    const bands = new Set(rows.filter((row) => owner(row) === at).map((row) => row.band))
    return bands.size === 1 ? [...bands][0]! : 'Wargear'
  })
  const order = (row: SwapRow) => (row.box ? 1 + boxes.findIndex(({ key }) => key === row.box!.key) : 0)
  return rows
    .map((row) => {
      const at = owner(row)
      if (at < 0) return row
      const { key, rule, choices } = boxes[at]!
      // Each answer says what it costs, taken or not, since taking one only ever puts down another of the same box.
      const option = choices
        .flatMap((choice) => choice.options)
        .find((candidate) => wargearKey(partWeapon(candidate.name).name) === row.key)
      return { ...row, band: bandOfBox[at]!, box: { key, rule }, points: option ? option.points : row.points }
    })
    .sort((left, right) => BANDS.indexOf(left.band) - BANDS.indexOf(right.band) || order(left) - order(right))
}

/**
 * Rows with the pieces that ride on them. A piece the model starts with that no answer gives or takes away on its own, as
 * a Shield-Captain's Praesidium Shield, is part of the weapon it comes with, the Pyrithite Spear, and of any answer that
 * replaces only that weapon and keeps it, the Paragon Blade; it has no row of its own.
 */
function withRiders(rows: SwapRow[], groups: readonly SwapGroup[], model: LoadoutModel, now: Map<string, Counted>): SwapRow[] {
  const gives = (key: string) =>
    groups.some(({ choice }) =>
      choice.options.some((option) => partsOf(option.name).some((part) => wargearKey(partWeapon(part).name) === key)),
    )
  const heldCount = (key: string) => now.get(key)?.count ?? 0
  const riders = model.fixed.flatMap((piece) => {
    const key = wargearKey(piece.name)
    const removers = groups.filter(({ gone }) => gone.some((name) => wargearKey(name) === key))
    if (gives(key) || !removers.length || removers.some(({ gone }) => gone.length < 2)) return []
    // What it comes with: the rest of what takes it away, and the answers that replace only that and leave it held.
    const mates = new Set(removers.flatMap(({ gone }) => gone.map((name) => wargearKey(name))).filter((mate) => mate !== key))
    for (const { choice, gone } of groups)
      if (gone.length && gone.every((name) => mates.has(wargearKey(name))))
        for (const option of choice.options) for (const part of partsOf(option.name)) mates.add(wargearKey(partWeapon(part).name))
    // Held more or fewer times than its mates, as a Telemon's second projector beside one pair of fists, it is its own row.
    if (heldCount(key) !== [...mates].reduce((total, mate) => total + heldCount(mate), 0)) return []
    return [{ key, name: piece.name, mates }]
  })
  // Pieces that only ever go together ride on the first of them, which keeps its row.
  const riderKeys = new Set(riders.map((rider) => rider.key))
  for (const rider of riders) if ([...rider.mates].every((mate) => riderKeys.has(mate))) riderKeys.delete(rider.key)
  riders.splice(0, riders.length, ...riders.filter((rider) => riderKeys.has(rider.key)))
  riders.push(...bundleRiders(rows, groups, model, heldCount))
  if (!riders.length) return rows
  const held = (key: string) => heldCount(key) > 0
  return rows
    .filter((row) => !riders.some((rider) => rider.key === row.key))
    .map((row) => {
      const move = row.tap ?? row.ways[0]
      const riding = riders.filter(
        (rider) =>
          rider.mates.has(row.key) &&
          (row.count
            ? held(rider.key)
            : move
              ? move.gains.some((gain) => gain.key === rider.key) ||
                (held(rider.key) && !move.losses.some((loss) => loss.key === rider.key))
              : false),
      )
      if (!riding.length) return row
      const price = (rider: { name: string }) =>
        groups.flatMap(({ choice }) => choice.replaces ?? []).find((piece) => sameWargear(piece.name, rider.name))?.points ?? 0
      return {
        ...row,
        name: [row.name, ...riding.map((rider) => rider.name)].join(' and '),
        pieces: [row.name, ...riding.map((rider) => rider.name)],
        riders: riding.map((rider) => rider.key),
        points: row.count ? row.points + riding.reduce((total, rider) => total + price(rider), 0) : row.points,
      }
    })
}

/**
 * Pieces an answer only ever gives together, none of which the model starts with or any answer gives alone, as a
 * Terminator Sergeant's "Storm Shield and Thunder Hammer": all but one ride on the row of the one drawn first by band,
 * the weapon before its wargear.
 */
function bundleRiders(rows: readonly SwapRow[], groups: readonly SwapGroup[], model: LoadoutModel, heldCount: (key: string) => number) {
  const fixed = new Set(model.fixed.map((piece) => wargearKey(piece.name)))
  const given = groups.flatMap(({ choice }) =>
    choice.options.map((option) => partsOf(option.name).map((part) => wargearKey(partWeapon(part).name))),
  )
  const together = (parts: readonly string[]) => [...parts].sort().join('|')
  // The one set of pieces every answer giving this piece gives with it, or none where it comes alone or in two sets.
  const bundleOf = (key: string) => {
    const withIt = given.filter((parts) => parts.includes(key))
    const [first] = withIt
    return !fixed.has(key) && first && first.length > 1 && withIt.every((parts) => together(parts) === together(first)) ? first : null
  }
  const placed = new Set<string>()
  return rows.flatMap((row) => {
    const bundle = bundleOf(row.key)
    if (!bundle || placed.has(row.key) || !bundle.every((key) => together(bundleOf(key) ?? []) === together(bundle))) return []
    const members = rows
      .filter((candidate) => bundle.includes(candidate.key))
      .sort((left, right) => BANDS.indexOf(left.band) - BANDS.indexOf(right.band))
    for (const member of members) placed.add(member.key)
    const [host, ...rest] = members
    if (!host || rest.some((rider) => heldCount(rider.key) !== heldCount(host.key))) return []
    return rest.map((rider) => ({ key: rider.key, name: rider.name, mates: new Set([host.key]) }))
  })
}

/** The group answers a move gives, in order: first putting down any answer in its way, then its own. */
export function stepsFor(move: SwapMove, model: LoadoutModel, choices: readonly LoadoutChoice[]): [string, string][] {
  const groups = swapGroupsOf(model, choices)
  const clear = groups.flatMap(({ choice, gone }): [string, string][] =>
    choice !== move.choice && answerOf(choice) && overlaps(gone, move.gone) ? [[choice.key, '']] : [],
  )
  return [...clear, [move.choice.key, move.optionId]]
}

/** Every group's answer, as a move found it, so an undo can give them back. */
export const answersOf = (model: LoadoutModel, choices: readonly LoadoutChoice[]) =>
  new Map(swapGroupsOf(model, choices).map(({ choice }) => [choice.key, answerOf(choice)]))

/**
 * The answers that put every group back as it was: those to clear first, so a set given back is not blocked by a swap
 * still standing in its way, then those to give again.
 */
export function undoSteps(before: ReadonlyMap<string, string>, choices: readonly LoadoutChoice[]): [string, string][] {
  const changed = [...before].filter(([key, chosen]) => {
    const choice = choices.find((candidate) => candidate.key === key)
    return choice !== undefined && answerOf(choice) !== chosen
  })
  return [...changed.filter(([, chosen]) => !chosen), ...changed.filter(([, chosen]) => chosen)]
}
