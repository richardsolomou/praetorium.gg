import type { UnitState } from '../../../core/battle'
import { type BattleChoice, type BattleChoicePick, battleChoices } from '../../../core/battleChoices'
import type { CombatRule } from '../../../core/combatRules'
import { attachedUnitList } from '../../../core/attachedUnits'
import { uniqueBy } from '../../../core/collections'
import { combatTextKey } from '../../../core/combatRuleCompiler'

/**
 * A line the army's units get for a rule on their own, as their datasheets' facts give it: an attached unit's is one line,
 * for the member that picks. `picks` where a member picks an option for itself, as a Captain's Strategic Acumen; `always`
 * the options another of its rules keeps active, as Adept of the Codex keeps Tactical Doctrine, which it never picks.
 * `members` the units the line stands for, which no other line takes.
 */
export type ChoiceUnitLine = { key: string; members: string[]; name: string; sources: string[]; picks: boolean; always: string[] }

/** Per rule: the units' own lines, and the abilities that select one friendly unit to pick for, as Master Tactician. */
export type ChoiceUnits = { lines: ChoiceUnitLine[]; selecting: string[] }

/** What a unit's lines read of its combatant: its rules, and the picks of their options its abilities give. */
type Combatant = { rules: CombatRule[]; battleChoicePicks?: readonly BattleChoicePick[] }

/**
 * Whether a pick is a free choice of any of its rule's options, the only kind a line offers. One limited to some options,
 * giving all of them, rolled, copying another unit's, or barred from the army's own pick offers nothing until a reader of
 * those limits does, rather than options the unit may not take.
 */
const freeChoice = (pick: BattleChoicePick) => !pick.options && !pick.all && !pick.rolled && !pick.copies && !pick.notArmyPick

/**
 * Each rule's lines its units hold on their own, and the abilities that select a unit to pick for. A battle unit reads the
 * combatant of the pick priced at its place, as `standingLoadoutPicks` matches them, and none where they differ.
 */
export function choiceUnitsOf(
  choices: readonly BattleChoice[],
  units: readonly UnitState[],
  priced: readonly { key: number; entryId: string }[],
  combatants: readonly (Combatant | null)[],
): Map<string, ChoiceUnits> {
  const combatantOf = (key: string) => {
    const at = units.findIndex((unit) => unit.key === key)
    const pick = priced[at]
    return pick && pick.entryId === units[at]!.entryId ? combatants[pick.key] : undefined
  }
  const same = (left: string, right: string) => combatTextKey(left) === combatTextKey(right)
  // An attachment holds only while both units stand, as the simulator fields them (`standingAttachments`): the characters a
  // destroyed bodyguard leaves are separate units from then on (19.01.01), so each gets a line of its own.
  const stands = (key: string | undefined) => units.some((unit) => unit.key === key && !unit.destroyed)
  const standing = units.map((unit) =>
    unit.attachedTo === undefined || (stands(unit.key) && stands(unit.attachedTo)) ? unit : { ...unit, attachedTo: undefined },
  )
  return new Map(
    choices.map((choice) => {
      const rule = choice.rule.name
      const lines = attachedUnitList(standing).flatMap(({ host, joined }) => {
        // A destroyed leader's pick and kept options leave with it, as its abilities do.
        const members = [host, ...joined].filter((member) => !member.destroyed)
        if (!members.length) return []
        const read = members.map((member) => {
          const combatant = combatantOf(member.key)
          const own = (combatant?.battleChoicePicks ?? []).filter((pick) => pick.to === 'unit' && freeChoice(pick) && same(pick.rule, rule))
          const together = combatant ? battleChoices(combatant.rules).find((each) => each.rule.name === rule)?.together : undefined
          return { member, own, together }
        })
        const picker = read.find(({ own }) => own.length)
        const always = uniqueBy(
          read.flatMap(({ together }) => together?.labels ?? []),
          (label) => label,
        )
        if (!picker && !always.length) return []
        const sources = uniqueBy(
          read.flatMap(({ own, together }) => [...own.map((pick) => pick.source), ...(together ? [together.source] : [])]),
          (source) => source,
        )
        return [
          {
            key: (picker ?? read[0]!).member.key,
            members: members.map((member) => member.key),
            name: members.map(unitName).join(' + '),
            sources,
            picks: Boolean(picker),
            always,
          },
        ]
      })
      // Read from the standing units, as the lines are, so a destroyed Marneus Calgar no longer offers Master Tactician.
      const selecting = uniqueBy(
        units.flatMap((unit) =>
          (unit.destroyed ? [] : (combatantOf(unit.key)?.battleChoicePicks ?? [])).flatMap((pick) =>
            pick.to === 'selected-friendly' && freeChoice(pick) && same(pick.rule, rule) ? [pick.source] : [],
          ),
        ),
        (source) => source,
      )
      return [rule, { lines, selecting }]
    }),
  )
}

/**
 * A line as the side panel shows it: `keys` the units whose logged uses it shows, its own first, which it records under
 * (`choiceUsesAcross`); `removable` for one the player added that has no use yet.
 */
export type ShownChoiceLine = ChoiceUnitLine & { keys: string[]; removable: boolean }

/**
 * A rule's lines as the side panel shows them: each unit's own line, then those the battle (`logged`) or the player
 * (`added`) added, each unit once; and the standing units For a unit can still add.
 */
export function shownChoiceLines(
  own: readonly ChoiceUnitLine[],
  logged: readonly string[],
  added: readonly string[],
  units: readonly UnitState[],
): { lines: ShownChoiceLine[]; addable: UnitState[] } {
  const extra = [...logged, ...added]
  const member = (line: ChoiceUnitLine, keys: readonly string[]) => keys.find((each) => line.members.includes(each))
  // An attached unit keeps one line. It shows what the battle logged under any of its members, as a squad's pick made
  // while its Captain was destroyed, and a line that only keeps options fixed, as a Captain frozen before units
  // carried their picks shows, picks once the player adds one of its units, so For a unit still records his Strategic Acumen.
  const lines: ShownChoiceLine[] = own.map((line) => {
    const key = line.picks ? line.key : (member(line, logged) ?? member(line, added))
    if (!key) return { ...line, keys: [line.key], removable: false }
    const keys = [key, ...logged.filter((each) => each !== key && line.members.includes(each))]
    return { ...line, key, keys, picks: true, removable: !line.picks && !keys.some((each) => logged.includes(each)) }
  })
  for (const key of extra) {
    const unit = units.find((candidate) => candidate.key === key)
    if (unit && !lines.some((line) => line.members.includes(key)))
      lines.push({
        key,
        keys: [key],
        members: [key],
        name: unitName(unit),
        sources: [],
        picks: true,
        always: [],
        removable: !logged.includes(key),
      })
  }
  // A line that picks stands for every member of its attached unit, so none of them gets a second.
  const addable = units.filter((unit) => !unit.destroyed && !lines.some((line) => line.picks && line.members.includes(unit.key)))
  return { lines, addable }
}

/** A unit as a line names it: the player's name for it beside its datasheet's. */
export const unitName = (unit: Pick<UnitState, 'name' | 'nickname'>) => (unit.nickname ? `${unit.nickname} (${unit.name})` : unit.name)
