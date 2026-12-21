import { groupBy } from './collections'
import type { CombatCarrier } from './combatLoadout'
import { wargearKey } from './wargearNames'

/** A battle's line of models, with the carriers whose models it holds, so the simulator can field what still stands. */
export type ModelLineDraft = {
  name: string
  models: number
  wargear: { name: string; count: number }[]
  carriers: number[]
}

const perModel = (carrier: CombatCarrier) =>
  JSON.stringify(
    carrier.weapons
      .filter((weapon) => weapon.count > 0)
      .map((weapon) => [wargearKey(weapon.name), weapon.count / carrier.models])
      .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  )

/**
 * A unit's models by what they are and carry: one line per kind a player would point at on the table.
 *
 * Carriers with the same name and the same wargear each are one line, since nobody can tell them apart. A
 * squad of one kind with a single piece of wargear the weapons leave out, held by fewer than all of them
 * (a Chaos icon, a Vexilla), splits its bearers off, as the data does itself for a vox-caster. Two such pieces
 * stay unsplit: nothing says whether one model carries both.
 */
export function modelLineDrafts(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  /** The `wargearKey`s of what the unit has rather than a model (`unitHeldWargearIn`, `unitTakenWargearIn`), which split off no bearer. */
  unitHeld: ReadonlySet<string> = new Set(),
): ModelLineDraft[] {
  const lines = sameCarriers(carriers)
  return named(lines.length === 1 ? bearersApart(lines[0]!, carriers, wargear, unitHeld, true) : lines, wargear)
}

/**
 * A unit's models as a list writes them down: one line per kind of model the data names and what each line carries, never
 * named for its wargear, so a list read back finds each model by name. A bearer the data marks, as a "Shock Trooper w/
 * Plasma Gun", carries the piece it is marked for; one the data doesn't, as a Chaos icon's, is a line of its own kind.
 * Each piece a model takes counts, so a hull and a sponson heavy bolter are two heavy bolters on one line.
 */
export function modelKindLines(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  unitHeld: ReadonlySet<string>,
): { name: string; models: number; wargear: { name: string; count: number }[] }[] {
  const lines = sameCarriers(carriers)
  const kinds = lines.length === 1 ? bearersApart(lines[0]!, carriers, wargear, unitHeld, false) : lines
  // A "w/" name can outlive the swap of the piece it names, so a mark adds only a piece no model carries as a weapon
  // (a vox-caster), and never more of it than the unit's wargear holds beyond what the lines already carry.
  const carried = new Set(
    carriers.flatMap((carrier) => carrier.weapons.filter((weapon) => weapon.count > 0).map((weapon) => wargearKey(weapon.name))),
  )
  const remaining = new Map<string, number>()
  for (const piece of wargear) remaining.set(wargearKey(piece.name), (remaining.get(wargearKey(piece.name)) ?? 0) + piece.count)
  for (const piece of kinds.flatMap((line) => line.wargear)) {
    const left = remaining.get(wargearKey(piece.name))
    if (left !== undefined) remaining.set(wargearKey(piece.name), left - piece.count)
  }
  return kinds.map((line) => {
    const mark = markOf(line)
    const listed =
      mark && !line.wargear.some((piece) => wargearKey(piece.name) === wargearKey(mark)) ? markedPiece(mark, wargear) : undefined
    const key = listed && !carried.has(wargearKey(listed.name)) ? wargearKey(listed.name) : undefined
    const count = key ? Math.min(line.models, remaining.get(key) ?? 0) : 0
    if (key && count > 0) remaining.set(key, remaining.get(key)! - count)
    const held = listed && count > 0 ? [...line.wargear, { name: listed.name, count }] : line.wargear
    return {
      name: line.name,
      models: line.models,
      wargear: [...groupBy(held, (piece) => wargearKey(piece.name)).values()].map((same) => ({
        name: same[0]!.name,
        count: same.reduce((total, piece) => total + piece.count, 0),
      })),
    }
  })
}

/** Carriers with the same name and the same wargear each, as one line. */
function sameCarriers(carriers: readonly CombatCarrier[]): ModelLineDraft[] {
  const drafts: (ModelLineDraft & { key: string })[] = []
  carriers.forEach((carrier, at) => {
    if (carrier.unitWide || carrier.models <= 0) return
    const key = `${carrier.name}\0${perModel(carrier)}`
    const same = drafts.find((draft) => draft.key === key)
    const pieces = carrier.weapons.filter((weapon) => weapon.count > 0)
    if (!same) {
      drafts.push({
        key,
        name: carrier.name,
        models: carrier.models,
        wargear: pieces.map(({ name, count }) => ({ name, count })),
        carriers: [at],
      })
      return
    }
    same.models += carrier.models
    same.carriers.push(at)
    for (const piece of pieces) {
      const held = same.wargear.find((candidate) => wargearKey(candidate.name) === wargearKey(piece.name))
      if (held) held.count += piece.count
    }
  })
  return drafts.map(({ key: _key, ...draft }) => draft)
}

/**
 * The wargear a card says the unit has, as "this unit can have 1 Plasmacyte", rather than a model it equips: no model is
 * its bearer, unlike "1 model can be equipped with 1 Chaos icon".
 */
export function unitHeldWargearIn(words: string): string[] {
  return [...words.matchAll(/\bthis unit can have (?:\d+|an?|one) ([^.,;]+?)\s*(?:[.,;]|$)/gi)].map((match) => match[1]!.trim())
}

/**
 * The wargear VS Data's option lines (`vsOptionLines`) give the unit rather than a model: an option with no carrier is
 * said of the unit, as "For every 3 models, the unit can take Plasmacyte" or "The unit can take up to 2 of Tome-skull".
 */
export function unitTakenWargearIn(
  line: string,
  /** The wargear the unit holds, whose names tell a single choice from several where the words alone can't. */
  held: readonly string[] = [],
): string[] {
  const taken = /\bthe unit (?:can take|takes) (up to \d+ of )?(.+?)(?:\.(?:\s|$)|$)/i.exec(line)
  // A swap's piece goes to the model that gives up the other, as one model's would, so the unit holds none of it.
  if (!taken || / in place of /i.test(taken[2]!)) return []
  // A single choice needs no semicolon, so "up to 2 of Holy fire and Plasma gun" reads as two choices unless the unit
  // holds a piece by the whole name.
  const whole = taken[2]!.replace(/^\d+×\s*/, '').trim()
  if (held.some((name) => wargearKey(name) === wargearKey(whole))) return [whole]
  // `optionTakenBy` lists choices as "A, B or C", or "up to 2 of A, B and C" where the unit takes several; semicolons set
  // them apart where a choice holds an "and" of its own, as "Holy fire and Plasma gun". A choice's own commas sit in
  // brackets, as "Drakolithe (Once per battle, per token)".
  const last = taken[1] ? 'and' : 'or'
  const apart = taken[2]!.includes(';') ? `;\\s*(?:${last}\\s+)?` : `,\\s*|\\s+${last}\\s+`
  return taken[2]!
    .split(new RegExp(`(?:${apart})(?![^(]*\\))`))
    .map((choice) => choice.replace(/^\d+×\s*/, '').trim())
    .filter(Boolean)
}

function bearersApart(
  only: ModelLineDraft,
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  unitHeld: ReadonlySet<string>,
  /** Name the bearers' line for the piece they hold, as a battle tells them apart; else for their kind alone. */
  marked: boolean,
) {
  const carried = new Set(carriers.flatMap((carrier) => carrier.weapons.map((weapon) => wargearKey(weapon.name))))
  const extras = wargear.filter(
    (piece) =>
      !carried.has(wargearKey(piece.name)) && !unitHeld.has(wargearKey(piece.name)) && piece.count > 0 && piece.count < only.models,
  )
  if (extras.length !== 1 || only.wargear.some((piece) => piece.count % only.models !== 0)) return [only]
  const [extra] = extras as [{ name: string; count: number }]
  const share = (models: number) => only.wargear.map((piece) => ({ name: piece.name, count: (piece.count / only.models) * models }))
  return [
    {
      name: marked ? `${only.name} w/ ${extra.name}` : only.name,
      models: extra.count,
      wargear: [...share(extra.count), { ...extra }],
      carriers: only.carriers,
    },
    { name: only.name, models: only.models - extra.count, wargear: share(only.models - extra.count), carriers: only.carriers },
  ]
}

const kindOf = (line: ModelLineDraft) => line.name.split(' w/ ')[0]!
const markOf = (line: ModelLineDraft) => line.name.split(' w/ ')[1]

/** The unit's piece a data's "w/" mark names, which can shorten it: "w/ data-tether" for an Enhanced data-tether. */
function markedPiece(mark: string, wargear: readonly { name: string; count: number }[]) {
  const shortened = wargear.filter((piece) => wargearKey(piece.name).endsWith(`-${wargearKey(mark)}`))
  return wargear.find((piece) => wargearKey(piece.name) === wargearKey(mark)) ?? (shortened.length === 1 ? shortened[0] : undefined)
}

/**
 * A line is named by its kind of model, and where the unit holds other lines of that kind, by what it carries
 * that they don't: "Plasma gun" beside "Shock Trooper", as a player says which one fell. The data's own
 * "Shock Trooper w/ Plasma Gun" names that piece; lines it doesn't tell apart name the wargear only they hold.
 */
function named(lines: ModelLineDraft[], wargear: readonly { name: string; count: number }[]): ModelLineDraft[] {
  return lines.map((line) => {
    const kin = lines.filter((other) => kindOf(other) === kindOf(line))
    const mark = markOf(line)
    const unmarked = kin.filter((other) => !markOf(other))
    if (kin.length === 1 || (!mark && unmarked.length === 1)) return { ...line, name: kindOf(line) }
    if (mark && kin.filter((other) => markOf(other) && wargearKey(markOf(other)!) === wargearKey(mark)).length === 1) {
      const held = line.wargear.find((piece) => wargearKey(piece.name) === wargearKey(mark))
      if (held) return { ...line, name: shown(held.name) }
      const listed = markedPiece(mark, wargear)
      // A piece the weapons leave out, such as a vox-caster, is still what this model carries.
      return listed
        ? { ...line, name: shown(listed.name), wargear: [...line.wargear, { name: listed.name, count: line.models }] }
        : { ...line, name: shown(mark) }
    }
    const holders = (piece: { name: string }) =>
      kin.filter((other) => other.wargear.some((held) => wargearKey(held.name) === wargearKey(piece.name))).length
    const alone = line.wargear.filter((piece) => holders(piece) === 1)
    const own = alone.length ? alone : line.wargear.filter((piece) => holders(piece) < kin.length)
    return { ...line, name: own.length ? shown(own.map((piece) => piece.name).join(', ')) : kindOf(line) }
  })
}

/** A name to read as a row's heading: no source marker, and a capital however the data writes it. */
const shown = (name: string) => {
  const unmarked = name.trim().replace(/^[^\p{L}\p{N}]+/u, '')
  return unmarked.charAt(0).toUpperCase() + unmarked.slice(1)
}
