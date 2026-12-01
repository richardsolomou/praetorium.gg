import { datasheetCharacteristicKind } from '../../src/core/datasheetStructure'
import { routeSlug } from '../../src/core/slug'
import { same } from '../../src/shared/vsDataModelNames'

export type UnitLine = { name: string; values: readonly { name: string; value: string }[] }

/** A line's characteristics by kind, in no order, as the catalogue may print a save before the base size a VS build puts it after. */
export const valuesOf = (line: UnitLine) =>
  line.values
    .map((value) => {
      const kind = datasheetCharacteristicKind(value.name)
      return `${kind === 'other' ? value.name : kind}=${value.value}`
    })
    .toSorted()
    .join('/')

/**
 * The catalogue's Unit lines, by the parity's `characteristic:` key, that a VS build reaches although the catalogue names
 * them after the wargear that changes them, as "Cadre Fireblade (Shield Drone)": the plain profile of a build carrying
 * that wargear, by the last part of its VS Data ID, has the same characteristics.
 */
export function wargearNamedLines(
  catalogueLines: readonly UnitLine[],
  builds: readonly { pieces: readonly string[]; lines: readonly UnitLine[] }[],
): Set<string> {
  const reached = new Set(
    builds.flatMap(({ pieces, lines }) => lines.flatMap((line) => pieces.map((piece) => `${same(line.name)}|${piece}|${valuesOf(line)}`))),
  )
  return new Set(
    catalogueLines.flatMap((line) => {
      const named = /^(.+) \(([^()]+)\)$/.exec(line.name)
      return named && reached.has(`${same(named[1]!)}|${routeSlug(named[2]!)}|${valuesOf(line)}`)
        ? [`characteristic:${line.name}:${line.values.map((value) => value.value).join('/')}`]
        : []
    }),
  )
}
