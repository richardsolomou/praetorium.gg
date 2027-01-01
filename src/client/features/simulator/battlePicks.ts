import { combatChoiceRule, uniqueChoiceRules } from '../../../core/choiceRule'
import { useQueries } from '@tanstack/react-query'
import { recordsArmyUses } from '../../../core/armyChoiceUses'
import { type BattleChoice, battleChoices, type StratagemChoicePick } from '../../../core/battleChoices'
import type { BattleView } from '../../../core/battleView'
import type { CombatRule, RecordedCombatPick } from '../../../core/combatRules'
import { readUnitPick, recordsUnitUses, unitOptionAt, unitPickClock } from '../../../core/unitChoicePicks'
import { combatantDatasheetQuery } from '../../queries'
import { armyCombatantsQuery, armyPickSources, fieldedPlacement } from '../battle/armyPickSources'

type Player = BattleView['players'][number]
type Combatants = Parameters<typeof armyPickSources>[2]
type RuledCombatant = (Combatants[number] & { rules: readonly CombatRule[] }) | null

/** The options each battle unit has now of the army-wide rules whose picks the battle records, by its key, then by rule. */
export type BattleUnitPicks = Record<string, RecordedCombatPick[]>

/**
 * Read as the unit's datasheet reads them (`readUnitPick`); a rule a unit has no option of is left out, so
 * it starts as it does outside a battle.
 */
export function battleUnitPicks(
  view: Pick<BattleView, 'status' | 'round' | 'phase' | 'activePlayerId' | 'firstPlayerId' | 'resumePlayerId' | 'players'>,
  player: Player,
  combatants: readonly RuledCombatant[],
  stratagems: readonly StratagemChoicePick[],
): BattleUnitPicks {
  const uses = player.choiceUses ?? []
  const built = player.roster?.built
  const placed = fieldedPlacement(player.units, built?.picks ?? [])
  const { lines, givers } = armyPickSources(player.units, placed, combatants)
  const army = { lines, givers, stratagems }
  const clock = unitPickClock(view, player.id)
  return Object.fromEntries(
    lines.flatMap((line) => {
      const choices = uniqueChoiceRules(
        line.keys.flatMap((key) => {
          const combatant = combatants[placed[player.units.findIndex((unit) => unit.key === key)]?.key ?? -1]
          return combatant
            ? battleChoices(combatant.rules)
                .map(pickedAlone)
                .filter((choice) => recordsArmyUses(choice) || recordsUnitUses(choice))
            : []
        }),
        (choice) => combatChoiceRule(choice.rule),
      )
      const source = { ...line, key: line.keys[0]!, army, limits: built?.choiceLimits, clock, round: view.round }
      const picks = choices.flatMap((choice) => {
        const rule = combatChoiceRule(choice.rule)
        if (recordsUnitUses(choice)) {
          const optionId = clock && unitOptionAt(uses, rule.ruleRecord, line.keys, clock.now)?.unitOptionId
          if (!optionId) return []
          const selections = choice.options.flatMap(({ label, optionId: id, ruleRecord }) =>
            optionId === id ? [{ label, optionId, ruleRecord }] : [],
          )
          return selections.length ? [{ ...rule, options: selections.map(({ label }) => label), selections }] : []
        }
        const active = readUnitPick(choice, uses, source).active
        return active.length ? [{ ...rule, options: eachOption(choice, active) }] : []
      })
      return picks.length ? line.keys.map((key) => [key, picks] as const) : []
    }),
  )
}

/**
 * Leaves out the options another rule keeps active, as this read is of the list as fielded, where a fallen
 * leader's rules still count, and the simulator adds the standing ones itself (`activeCombatRules`).
 */
const pickedAlone = ({ together: _together, ...choice }: BattleChoice): BattleChoice => choice

/**
 * An older use recorded several options together, as "Both · Transcendent Cogitation", which is each of
 * them.
 */
function eachOption({ options }: BattleChoice, active: readonly string[]) {
  const named = active.flatMap((label) => {
    const joined = options.find((option) => option.combines && option.label === label)
    return joined
      ? options.flatMap((option) =>
          !option.combines && option.effects.every((effect) => joined.effects.includes(effect)) ? [option.label] : [],
        )
      : [label]
  })
  return [...new Set(named)]
}

/**
 * An army that recorded none asks for nothing, unless its list holds options active with nothing recorded,
 * as Harbingers of Dread's Deathly Terror; one still loading, or whose read failed, has none yet.
 */
export function useBattleUnitPicks(view: BattleView): Record<string, BattleUnitPicks> {
  const armies = view.players.filter(
    (player) =>
      (player.choiceUses?.length ||
        player.roster?.built?.choiceLimits?.some((limit) => limit.allActive || limit.selection?.starts?.length)) &&
      player.roster?.built?.picks?.length,
  )
  const combatants = useQueries({
    queries: armies.map((player) =>
      armyCombatantsQuery({ roster: player.roster, playerId: player.id, rosterSeq: player.rosterSeq }, view.token),
    ),
  })
  // Only a unit's datasheet read carries its army's Stratagems' picks, the same for every unit, so one
  // unit's serves.
  const stratagems = useQueries({
    queries: armies.map(({ roster, choiceUses }) => {
      const { catalogueId, detachmentIds, picks } = roster!.built!
      return {
        ...combatantDatasheetQuery(catalogueId, picks![0]!.entryId, detachmentIds ?? [], picks!, 0, [], { at: roster!.fieldedAt }),
        enabled: (choiceUses ?? []).some((use) => use.unitKey !== undefined),
      }
    }),
  })
  return Object.fromEntries(
    armies.flatMap((player, at) => {
      const units = combatants[at]!.data
      // A Stratagem's pick reads as the unit's own while its Stratagem is unknown, so a failed read still leaves the picks.
      return units && !stratagems[at]!.isLoading
        ? [[player.id, battleUnitPicks(view, player, units, stratagems[at]!.data?.stratagemChoicePicks ?? [])]]
        : []
    }),
  )
}
