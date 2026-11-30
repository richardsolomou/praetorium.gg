import type { CombatFacts } from '../../src/core/combatReading'
import type { CombatRuleEffect } from '../../src/core/combatRules'
import { datasheetCharacteristicKind } from '../../src/core/datasheetStructure'

type Line = { name: string; values: readonly { name: string; value: string }[] }
type Change = NonNullable<CombatRuleEffect['unitStat']>

/** The characteristic changes a rule gives its bearer in any reading: Wounds added, or a characteristic added to or set. */
function changesIn(combat: CombatFacts | null | undefined): Change[] {
  const effects = (combat?.leaves ?? []).flatMap((leaf) =>
    // A change no roll reads, as OC, is in the reading a datasheet shows.
    [...(leaf.compiled?.choices ?? []), ...(leaf.shown?.choices ?? []), ...leaf.legacy].flatMap((choice) => choice.effects),
  )
  return effects.flatMap((effect): Change[] =>
    effect.role !== 'defender'
      ? []
      : [...(effect.wounds ? [{ kind: 'wounds' as const, add: effect.wounds }] : []), ...(effect.unitStat ? [effect.unitStat] : [])],
  )
}

/** A characteristic's value with the change made, keeping what follows its number, as a Move's inches. */
function changed(value: string, change: Change) {
  const [, number, rest] = /^(\d+)(.*)$/.exec(value) ?? []
  if (number === undefined) return value
  return `${change.set ?? Number(number) + (change.add ?? 0)}${rest}`
}

/**
 * The Unit lines, by their values alone, that a build's lines reach once the characteristic changes the rules of its carried
 * wargear give their bearer are made, one change at a time: the catalogue prints such a line apart, under the model's
 * name ("Captain") or the wargear's ("Terminator (Ancient's Banner)"), where VS Data keeps the change on the rule.
 */
export function raisedLines(lines: readonly Line[], carried: readonly (CombatFacts | null | undefined)[]): Set<string> {
  const changes = carried.flatMap(changesIn)
  return new Set(
    lines.flatMap((line) =>
      changes.map((change) =>
        line.values
          .map((value) => (datasheetCharacteristicKind(value.name) === change.kind ? changed(value.value, change) : value.value))
          .join('/'),
      ),
    ),
  )
}
