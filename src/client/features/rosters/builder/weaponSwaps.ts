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
}

const BANDS: readonly SwapBand[] = ['Ranged', 'Melee', 'Wargear']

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
  const prefix = `${model.name} `
  if (!choice.optional || !choice.name.startsWith(prefix)) return []
  const names = choice.name.slice(prefix.length).split(' and ')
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
      let clears = false
      for (const other of groups)
        if (other.choice !== choice && answerOf(other.choice) && overlaps(other.gone, gone)) {
          next.set(other.choice.key, '')
          clears = true
        }
      // An option's `max` counts the caps it shares with the other groups' answers as they stand, as the counted card's
      // + does; a move that also puts another answer down may free that room, so only a move that doesn't is held to it.
      const option = choice.options.find((candidate) => candidate.id === answer)
      if (option && !option.count && option.max < 1 && !clears) continue
      next.set(choice.key, answer)
      const { gains, losses } = differ(
        now,
        holding(model, groups, (candidate) => next.get(candidate.key) ?? ''),
      )
      if (!gains.length && !losses.length) continue
      const pointsOf = (group: LoadoutChoice, id: string | undefined) => group.options.find((option) => option.id === id)?.points ?? 0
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

const bandOf = (name: string, weapons: readonly WeaponProfileData[]): SwapBand => {
  const matching = weaponProfilesFor({ name }, weapons)
  if (matching.some((profile) => profile.type === 'Ranged Weapons')) return 'Ranged'
  if (matching.some((profile) => profile.type === 'Melee Weapons')) return 'Melee'
  return 'Wargear'
}

/**
 * Every weapon the card's model can hold, once, in the datasheet's order within ranged, melee and other wargear, and
 * what a tap on each would do from the picks as they stand.
 */
export function weaponSwaps(model: LoadoutModel, choices: readonly LoadoutChoice[], weapons: readonly WeaponProfileData[]): SwapRow[] {
  const groups = swapGroupsOf(model, choices)
  const { now, moves } = movesFrom(model, groups)
  const starting = new Set(model.fixed.map((piece) => wargearKey(piece.name)))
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
    const takes = leanest(moves.filter((move) => move.gains.some((gain) => gain.key === key)))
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
      !count && setParts.size > 0 && takes.length > 0 && takes.every(breaks)
        ? ([...moves]
            .filter((move) => move.gains.some((gain) => gain.key === key) && breaks(move))
            .sort(
              (left, right) =>
                Number(left.gone.length > 1) - Number(right.gone.length > 1) ||
                left.gains.length + left.losses.length - (right.gains.length + right.losses.length),
            )[0] ?? null)
        : null
    const one = takes.length === 1 ? takes[0]! : null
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
      optional: isOptional,
      slots: slots.length > 1 ? slots : [],
      tap,
      // A weapon held can still be taken again in another place, as a Knight Tyrant's second Twin Desecrator Cannon.
      ways: !tap && slots.length <= 1 && !(count && isOptional) ? takes : [],
      points: count
        ? groups.reduce((total, { choice }) => {
            const option = choice.options.find((candidate) => candidate.id === answerOf(choice))
            const gives = option?.points && partsOf(option.name).some((part) => sameWargear(partWeapon(part).name, name))
            return total + (gives ? option.points : 0)
          }, 0)
        : 0,
    }
  })
  return rows.sort((left, right) => BANDS.indexOf(left.band) - BANDS.indexOf(right.band))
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
