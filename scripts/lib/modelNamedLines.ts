import { datasheetCharacteristicKind } from '../../src/core/datasheetStructure'
import { same } from '../../src/shared/vsDataModelNames'

type UnitLine = { name: string; values: readonly { name: string; value: string }[] }

/** A line's characteristics by kind, in no order, as the catalogue may print a save before the base size a VS build puts it after. */
const valuesOf = (line: UnitLine) =>
  line.values
    .map((value) => {
      const kind = datasheetCharacteristicKind(value.name)
      return `${kind === 'other' ? value.name : kind}=${value.value}`
    })
    .toSorted()
    .join('/')

/**
 * The catalogue's Unit lines, by the parity's `characteristic:` key, that a VS build reaches although the catalogue names
 * them after one of the unit's models, as "Watch Sergeant" beside the Deathwatch Veterans: every VS build prints one line
 * for all its models, a model of the unit (`modelNames`, VS Data's composition) has the line's name, and its
 * characteristics equal that one line's.
 */
export function modelNamedLines(
  catalogueLines: readonly UnitLine[],
  builds: readonly (readonly UnitLine[])[],
  modelNames: readonly string[],
): Set<string> {
  if (!builds.length || builds.some((lines) => lines.length !== 1)) return new Set()
  const reached = new Set(builds.map((lines) => valuesOf(lines[0]!)))
  const models = new Set(modelNames.map(same))
  return new Set(
    catalogueLines.flatMap((line) =>
      models.has(same(line.name)) && reached.has(valuesOf(line))
        ? [`characteristic:${line.name}:${line.values.map((value) => value.value).join('/')}`]
        : [],
    ),
  )
}
