import { ROSTER_NAME_MAX_LENGTH } from './battleFormat'
import { groupBy } from './collections'
import type { CombatCarrier } from './combatLoadout'
import { clipped } from './text'
import { wargearKey } from './wargearNames'
import type { HeldWargear } from './battle'

/** Keeps the carriers whose models it holds, so the simulator can field what still stands. */
export type ModelLineDraft = {
  name: string
  models: number
  wargear: HeldWargear[]
  carriers: number[]
  model?: string
  loadout?: string
}

/** The current VS build already lists every carrier's kit. Unit-owned wargear lives on its own row. */
export function modelLineDrafts(
  carriers: readonly CombatCarrier[],
  wargear: readonly HeldWargear[],
  unitHeld?: ReadonlySet<string>,
): ModelLineDraft[] {
  const legacy = legacyModelLineDrafts(carriers, wargear, unitHeld)
  if (!hasRecordedLoadouts(carriers)) return legacy
  const labels = new Map(legacy.map((line) => [line.carriers.join(), line]))
  return namedRecorded(recordedModelLines(carriers)).map((line) => {
    const printed = labels.get(line.carriers.join())
    // Keep an existing label for the same group. The build remains the authority for which
    // carriers stand on it and what they carry.
    return printed?.models === line.models ? { ...line, name: printed.name } : line
  })
}

const hasRecordedLoadouts = (carriers: readonly CombatCarrier[]) =>
  carriers.every((carrier) => carrier.unitWide || carrier.models <= 0 || carrier.loadout !== undefined)

function recordedModelLines(carriers: readonly CombatCarrier[]): ModelLineDraft[] {
  const fielded = carriers.flatMap((carrier, index) => (carrier.models > 0 && !carrier.unitWide ? [{ carrier, index }] : []))
  return [...groupBy(fielded, ({ carrier }) => carrier.loadout!).values()].map((group) => {
    const { name: modelName, model, loadout } = group[0]!.carrier
    const counts = new Map<string, { name: string; count: number }>()
    for (const { carrier } of group)
      for (const piece of carrier.weapons) {
        const id = piece.wargear?.[0]
        if (!id || piece.count <= 0) continue
        const held = counts.get(id)
        if (held) held.count += piece.count
        else counts.set(id, { name: piece.name, count: piece.count })
      }
    const wargear = [...groupBy([...counts], ([, piece]) => piece.name).entries()].map(([name, records]) => ({
      name,
      count: records.reduce((sum, [, piece]) => sum + piece.count, 0),
      records: records.map(([id, { count }]) => ({ id, count })),
    }))
    return {
      name: modelName,
      model,
      loadout,
      models: group.reduce((sum, { carrier }) => sum + carrier.models, 0),
      wargear,
      carriers: group.map(({ index }) => index),
    }
  })
}

function namedRecorded(lines: ModelLineDraft[]) {
  const kinds = groupBy(lines, (line) => line.model)
  return lines.map((line) => {
    const peers = kinds.get(line.model)!
    if (peers.length === 1) return line
    const piecesOf = (draft: ModelLineDraft) => draft.wargear.flatMap(({ records }) => records ?? [])
    const distinct = line.wargear.filter(({ records }) =>
      records?.some(({ id, count }) =>
        peers.some((other) => (piecesOf(other).find((piece) => piece.id === id)?.count ?? 0) / other.models < count / line.models),
      ),
    )
    return distinct.length ? { ...line, name: shown(distinct.map(({ name }) => name).join(', ')) } : line
  })
}

export function modelKindLines(
  carriers: readonly CombatCarrier[],
  wargear: readonly HeldWargear[],
): { name: string; models: number; wargear: { name: string; count: number }[] }[] {
  if (!hasRecordedLoadouts(carriers)) return legacyModelKindLines(carriers, wargear)
  return recordedModelLines(carriers).map(({ name: modelName, models, wargear: kit }) => ({
    name: modelName,
    models,
    wargear: kit.map(({ name, count }) => ({ name, count })),
  }))
}

const legacyPerModel = (carrier: CombatCarrier) =>
  JSON.stringify(
    carrier.weapons
      .filter((weapon) => weapon.count > 0)
      .map((weapon) => [wargearKey(weapon.name), weapon.count / carrier.models])
      .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
  )

/**
 * Saved lines with no loadout ID group by name and wargear. The bearers of a single unit
 * piece held by only some models (a Chaos icon) split off, but two such pieces stay unsplit, as nothing says whether one
 * model carries both.
 */
export function legacyModelLineDrafts(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  /** The `wargearKey`s of what the unit has rather than a model, which split off no bearer. */
  unitHeld: ReadonlySet<string> = new Set(),
): ModelLineDraft[] {
  const lines = sameCarriers(carriers)
  const drafts = named(lines.length === 1 ? bearersApart(lines[0]!, carriers, wargear, unitHeld, true) : lines, wargear)
  // A Kill Team's models are named with every weapon they hold, past what a battle can store (`commandSchema`).
  return drafts.map((line) => ({ ...line, name: clipped(line.name, ROSTER_NAME_MAX_LENGTH) }))
}

/**
 * Lines are never named for their wargear, so a list read back finds each model by name; a "w/" bearer carries its marked
 * piece, and every piece counts, so a hull and a sponson heavy bolter are two on one line.
 */
function legacyModelKindLines(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
): { name: string; models: number; wargear: { name: string; count: number }[] }[] {
  const lines = sameCarriers(carriers)
  const kinds = lines.length === 1 ? bearersApart(lines[0]!, carriers, wargear, new Set(), false) : lines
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

function sameCarriers(carriers: readonly CombatCarrier[]): ModelLineDraft[] {
  const drafts: (ModelLineDraft & { key: string })[] = []
  carriers.forEach((carrier, at) => {
    if (carrier.unitWide || carrier.models <= 0) return
    const key = `${carrier.name}\0${legacyPerModel(carrier)}`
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

/** The mark can shorten the piece's name: "w/ data-tether" for an Enhanced data-tether. */
function markedPiece(mark: string, wargear: readonly { name: string; count: number }[]) {
  const shortened = wargear.filter((piece) => wargearKey(piece.name).endsWith(`-${wargearKey(mark)}`))
  return wargear.find((piece) => wargearKey(piece.name) === wargearKey(mark)) ?? (shortened.length === 1 ? shortened[0] : undefined)
}

/**
 * Lines of one kind are told apart by what they carry that the others don't, as "Plasma gun" beside "Shock Trooper", so a
 * player can say which one fell.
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

/** No source marker, and a capital however the data writes it. */
const shown = (name: string) => {
  const unmarked = name.trim().replace(/^[^\p{L}\p{N}]+/u, '')
  return unmarked.charAt(0).toUpperCase() + unmarked.slice(1)
}
