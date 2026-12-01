import { sameWargear } from '../../../../core/wargearNames'
import {
  type LoadoutChoice,
  loadoutFixedCount,
  type LoadoutModel,
  type LoadoutOption,
  modelCount,
  type SpreadUpdate,
  type WeaponProfileData,
} from './loadoutModel'
import { BANDS, bandOf, type SwapBand } from './weaponSwaps'

/**
 * A card of several bodies or mounts read as the weapons they hold, in the swap card's terms: each starting weapon with
 * how many still hold it, then each option that takes its place with what one of it takes away, under a line stating the
 * cap the option's rows share. A press only ever takes what its row says it takes; one that would take anything else is
 * not offered, and the line says why.
 */

/**
 * How a row is answered: `whole` the squad at once, `pick` one answer of a group with room for one, `toggle` each of a
 * single model's pieces on or off, `step` a count of the bodies or mounts holding it.
 */
export type CountedMode = 'whole' | 'pick' | 'toggle' | 'step'

export type CountedRow = { option: LoadoutOption; mode: CountedMode; gone: { name: string; count: number }[] }

/** A cap the rows under it share, said before the first press and counted as presses land, unless it is `bare`: no cap at all. */
export type CapLine = { text: string; taken: number; of: number; bare?: true }

export type CountedGroup = {
  choice: LoadoutChoice
  line: CapLine | null
  rows: CountedRow[]
  /** Add-ons that exclude each other, drawn as one box of their answers. */
  oneOf: boolean
  /** Its box holds the starting weapons only it replaces, so its rows need not say what they take away. */
  holds: boolean
}

/** `answers` is the either-or group this weapon is the standing answer to, where pressing it puts that group's answer down. */
export type HeldEntry = {
  kind: 'held'
  name: string
  count: number
  of: number | null
  band: SwapBand
  answers: CountedGroup | null
  fixed: boolean
}

export type CountedEntry =
  | HeldEntry
  /** `held` are the starting weapons only this group's options replace, drawn in its box as the choice's standing answer. */
  | { kind: 'group'; group: CountedGroup; band: SwapBand; held: HeldEntry[] }

const sum = (counts: readonly number[]) => counts.reduce((total, n) => total + n, 0)
const firstPiece = (name: string) => name.split(' and ')[0]!.replace(/^\d+(?:×\s*|\s+)/, '')
const counted = ({ name, count }: { name: string; count: number }) => (count > 1 ? `${count}× ${name}` : name)
const listed = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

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

/** Every starting weapon and option group of the card, in the datasheet's order within ranged, melee and other wargear. */
export function countedCard(
  model: LoadoutModel,
  choices: readonly LoadoutChoice[],
  weapons: readonly WeaponProfileData[],
): { band: SwapBand; entries: CountedEntry[] }[] {
  const bodies = modelCount(model, choices)
  const keys = [...new Set(model.rows.map((row) => row.choiceKey))]
  const groups = keys.flatMap((key) => choices.filter((choice) => choice.key === key && !choice.kind))
  const replacers = (name: string) => groups.filter((choice) => choice.replaces?.some((piece) => sameWargear(piece.name, name)))
  const built = groups.map((choice): CountedGroup => {
    const rows = choice.options.map((option): CountedRow => {
      const mode = modeOf(choice, option, bodies)
      // A whole-squad answer takes the squad weapon from every body that took no substitute.
      const holders = bodies - sum(choice.options.filter((other) => !wholeOf(choice, other)).map((other) => other.count))
      const gone = (choice.replaces ?? []).map((piece) => ({ ...piece, count: piece.count * (mode === 'whole' ? holders : 1) }))
      return { option, mode, gone }
    })
    const oneOf = Boolean(choice.addsOnly) && choice.room === 1 && rows.length > 1 && rows.every((row) => row.mode === 'pick')
    // The box can hold what it replaces only when no other group replaces any of it, or a mark would have to say so.
    const sole = Boolean(choice.replaces?.length) && choice.replaces!.every((piece) => replacers(piece.name).length === 1)
    const line = capLine(choice, rows, bodies, sole)
    return { choice, rows, line, oneOf, holds: sole && line !== null }
  })
  const replacing = (name: string) => built.filter(({ choice }) => replacers(name).includes(choice))
  const placed = new Set<CountedGroup>()
  const entries: CountedEntry[] = []
  for (const piece of model.fixed) {
    const count = loadoutFixedCount(model, piece, choices)
    const swaps = replacing(piece.name)
    const away = sum(
      swaps.map(({ choice }) => {
        const taken = sum(choice.options.map((option) => option.count))
        return taken * (choice.replaces?.find((gone) => sameWargear(gone.name, piece.name))?.count ?? 0)
      }),
    )
    const band = bandOf(piece.name, weapons)
    // A lone model's either-or, or a whole squad's, reads as a choice whose standing answer is this weapon.
    const answers = swaps.find((group) => group.rows.some((row) => row.mode === 'whole' || (row.mode === 'pick' && bodies === 1))) ?? null
    const held: HeldEntry = {
      kind: 'held',
      name: piece.name,
      count,
      of: count + away > 1 && swaps.length ? count + away : null,
      band,
      answers,
      fixed: !swaps.length,
    }
    // A weapon only one boxed group replaces is that choice's standing answer, so it sits in the group's box.
    const box = swaps.length === 1 && swaps[0]!.holds ? swaps[0]! : null
    if (!box) entries.push(held)
    for (const group of swaps) {
      const at = entries.find((entry) => entry.kind === 'group' && entry.group === group)
      if (at?.kind === 'group') {
        if (group === box) at.held.push(held)
        continue
      }
      placed.add(group)
      entries.push({ kind: 'group', group, band, held: group === box ? [held] : [] })
    }
  }
  for (const group of built) {
    if (placed.has(group)) continue
    const piece = group.choice.options[0]?.name
    entries.push({ kind: 'group', group, band: piece ? bandOf(firstPiece(piece), weapons) : 'Wargear', held: [] })
  }
  return BANDS.flatMap((band) => {
    const inBand = entries.filter((entry) => entry.band === band)
    return inBand.length ? [{ band, entries: inBand }] : []
  })
}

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
