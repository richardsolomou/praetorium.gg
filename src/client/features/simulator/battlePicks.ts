import { useQueries } from '@tanstack/react-query'
import { recordsArmyUses } from '../../../core/armyChoiceUses'
import { type BattleChoice, battleChoices, type StratagemChoicePick } from '../../../core/battleChoices'
import type { BattleView } from '../../../core/battleView'
import { uniqueBy } from '../../../core/collections'
import type { CombatRule } from '../../../core/combatRules'
import { readUnitPick, unitPickClock } from '../../../core/unitChoicePicks'
import { combatantDatasheetQuery } from '../../queries'
import { armyCombatantsQuery, armyPickSources, fieldedPlacement } from '../battle/armyPickSources'

type Player = BattleView['players'][number]
type Combatants = Parameters<typeof armyPickSources>[2]
type RuledCombatant = (Combatants[number] & { rules: readonly CombatRule[] }) | null

/** The options each battle unit has now of the army-wide rules whose picks the battle records, by its key, then by rule. */
export type BattleUnitPicks = Record<string, Record<string, string[]>>

/**
 * Every unit's options of its army-wide rules as the battle recorded them, read as its datasheet reads them
 * (`readUnitPick`): the army's pick, and in its place or beside it the unit's own, another unit's or a Stratagem's. A rule
 * a unit has no option of is left out, so it starts as it does outside a battle.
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
      const choices = uniqueBy(
        line.keys.flatMap((key) => {
          const combatant = combatants[placed[player.units.findIndex((unit) => unit.key === key)]?.key ?? -1]
          return combatant ? battleChoices(combatant.rules).map(pickedAlone).filter(recordsArmyUses) : []
        }),
        (choice) => choice.rule.name,
      )
      const source = { ...line, key: line.keys[0]!, army, limits: built?.choiceLimits, clock, round: view.round }
      const picks = Object.fromEntries(
        choices.flatMap((choice) => {
          const { active } = readUnitPick(choice, uses, source)
          return active.length ? [[choice.rule.name, eachOption(choice, active)]] : []
        }),
      )
      return Object.keys(picks).length ? line.keys.map((key) => [key, picks] as const) : []
    }),
  )
}

/**
 * A choice without the options another rule keeps active, as this read is of the list as fielded, where a fallen leader's
 * rules still count: the simulator reads the unit's standing rules and adds those itself (`activeCombatRules`).
 */
const pickedAlone = ({ together: _together, ...choice }: BattleChoice): BattleChoice => choice

/**
 * The options as the rule names them: one an older use recorded as several together, as "Both · Transcendent Cogitation",
 * is each of them, whose effects it holds.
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
 * Each player's units' recorded options (`battleUnitPicks`), by player. An army that recorded none asks for nothing,
 * unless its list holds options active with nothing recorded, as Harbingers of Dread's Deathly Terror, which its
 * datasheets show; one still loading, or whose read failed, has none yet. Every use is one the view already shows this
 * viewer.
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
  // Only a unit's datasheet read carries its army's Stratagems' picks, the same for every unit, so one unit's serves, and
  // only a unit's own use can be a Stratagem's.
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
