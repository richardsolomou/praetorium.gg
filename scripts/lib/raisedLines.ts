import type { CharacteristicChange } from '../../src/core/textFacts'
import { datasheetCharacteristicKind } from '../../src/core/datasheetStructure'

type Line = { name: string; values: readonly { name: string; value: string; baseValue?: string }[] }

/** A characteristic's value with the change made, keeping what follows its number, as a Move's inches. */
function changed(value: string, change: CharacteristicChange) {
  const [, number, rest] = /^(\d+)(.*)$/.exec(value) ?? []
  if (number === undefined) return value
  return `${change.set ?? Number(number) + (change.add ?? 0)}${rest}`
}

/**
 * The values each of a build's Unit lines reaches, by the line's model, once a characteristic a carried wargear's rule
 * always changes (`characteristics`) is changed from the value printed before it, so a sheet already showing the change
 * is not changed twice.
 */
export function raisedLines(lines: readonly Line[], changes: readonly CharacteristicChange[]): Map<string, Set<string>> {
  const reached = new Map<string, Set<string>>()
  for (const line of lines)
    for (const change of changes) {
      const values = line.values.map((value) =>
        datasheetCharacteristicKind(value.name) === change.kind ? changed(value.baseValue ?? value.value, change) : value.value,
      )
      reached.set(line.name, (reached.get(line.name) ?? new Set()).add(values.join('/')))
    }
  return reached
}

/**
 * Whether a catalogue Unit line is one a build's raised lines reach: the line of the same model, or the one the catalogue
 * prints apart for it under the wargear's name ("Terminator (Ancient's Banner)"), with the same values.
 */
export function reachesRaised(raised: ReadonlyMap<string, ReadonlySet<string>>, line: Line) {
  const values = line.values.map((value) => value.value).join('/')
  const model = line.name.replace(/ \([^)]*\)$/, '')
  return Boolean(raised.get(line.name)?.has(values) || raised.get(model)?.has(values))
}
