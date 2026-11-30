import type { CharacteristicChange } from '../../src/core/textFacts'
import { datasheetCharacteristicKind } from '../../src/core/datasheetStructure'
import { wargearKey } from '../../src/core/wargearNames'

type Line = { name: string; values: readonly { name: string; value: string; baseValue?: string }[] }

/**
 * A characteristic a carried wargear's rule always changes (`characteristics`), with the names of the carried wargear
 * that brings it, and, for a change its bearer alone gains, which models' lines can bear it.
 */
export type Raise = { change: CharacteristicChange; pieces: readonly string[]; bears?: (model: string) => boolean }

/** A characteristic's value with the change made, keeping what follows its number, as a Move's inches. */
function changed(value: string, change: CharacteristicChange) {
  const [, number, rest] = /^(\d+)(.*)$/.exec(value) ?? []
  if (number === undefined) return value
  return `${change.set ?? Number(number) + (change.add ?? 0)}${rest}`
}

/**
 * The values each of a build's Unit lines reaches, by the line's model, with the wargear whose change reaches them: each
 * change is made from the value printed before it, so a sheet already showing the change is not changed twice, and a
 * bearer's change only on a line of a model that can bear it.
 */
export function raisedLines(lines: readonly Line[], raises: readonly Raise[]): Map<string, Map<string, Set<string>>> {
  const reached = new Map<string, Map<string, Set<string>>>()
  for (const line of lines)
    for (const { change, pieces, bears } of raises) {
      if (change.bearerOnly && bears && !bears(line.name)) continue
      const values = line.values
        .map((value) =>
          datasheetCharacteristicKind(value.name) === change.kind ? changed(value.baseValue ?? value.value, change) : value.value,
        )
        .join('/')
      const byValues = reached.get(line.name) ?? new Map<string, Set<string>>()
      byValues.set(values, new Set([...(byValues.get(values) ?? []), ...pieces.map((piece) => wargearKey(piece))]))
      reached.set(line.name, byValues)
    }
  return reached
}

/**
 * Whether a catalogue Unit line is one a build's raised lines reach: the line of the same model with the same values, or
 * the one the catalogue prints apart for it under the name of the wargear whose change it is ("Terminator (Ancient's
 * Banner)"), read through `spelling` where the catalogue names that wargear otherwise.
 */
export function reachesRaised(
  raised: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>,
  line: Line,
  spelling: (key: string) => string = (key) => key,
) {
  const values = line.values.map((value) => value.value).join('/')
  if (raised.get(line.name)?.has(values)) return true
  const [, model, piece] = /^(.*) \(([^)]*)\)$/.exec(line.name) ?? []
  return Boolean(
    model &&
    piece &&
    raised
      .get(model)
      ?.get(values)
      ?.has(spelling(wargearKey(piece))),
  )
}
