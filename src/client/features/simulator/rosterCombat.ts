import type { RosterPick } from '../../../core/roster'
import { combatDamageStateSelections, combatRuleSelections, withBattlePicks } from '../../../core/combatRules'
import type { CombatantSnapshot } from '../../../core/combatMatchup'
import type { combatantDatasheet } from '../../functions'
import { combatAtHealth, lineSurvivors } from '../../../core/combatSurvivors'
import type { CombatMember } from '../../../core/combatUnit'
import type { CombatRoster } from './useCombatant'
import type { RosterOwner } from './rosterOwners'
import type { BuiltRoster } from '../../../core/battle'
import type { BattleView } from '../../../core/battleView'
import { fieldedRoster, fieldingPlayer } from '../rosters/fieldedRoster'

// Combat reads no battle choices, so a combatant answered without their allowances serves too.
type ProjectedCombatant = Omit<NonNullable<Awaited<ReturnType<typeof combatantDatasheet>>>, 'battleChoiceAllowances'>
export type RosterCombatUnit = {
  rosterIndex: number
  /** Its place in the roster, as `CombatRoster.pickIndex` names a unit. */
  pickIndex: number
  name: string
  /** Whose list the unit comes from, when a side fields more than one. */
  owner?: RosterOwner
  snapshot: CombatantSnapshot | null
  live?: boolean
  error?: string
}

/** A player's list as their battle froze it, at full strength, named with the player who fielded it. */
export function fieldedCombatRoster(screen: { kind: string; view?: BattleView } | null | undefined, rosterOrPlayerId: string) {
  const view = screen?.kind === 'unavailable' ? undefined : screen?.view
  const player = view ? fieldingPlayer(view, rosterOrPlayerId) : undefined
  const fielded = view ? fieldedRoster(view, rosterOrPlayerId) : null
  return {
    roster: sealedCombatRoster(fielded),
    name: fielded && player ? `${fielded.name} · ${player.name}` : '',
    playerId: player?.id,
  }
}

/** A sealed list at full strength, starting from its first unit; null when it kept no loadouts. */
export function sealedCombatRoster(roster: { built?: Omit<BuiltRoster, 'units'> } | null | undefined): CombatRoster | null {
  const built = roster?.built
  if (!built?.picks?.length) return null
  return {
    catalogueId: built.catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    disposition: built.disposition,
    limit: built.limit,
    picks: built.picks,
    pickIndex: 0,
    waivedRules: built.waivedRules ?? [],
    borrowedDetachmentId: null,
    optionalRules: [],
  }
}

type LiveUnit = NonNullable<CombatRoster['battle']>['units'][number]

/**
 * A unit at the battle's health, its survivors read off the model lines the battle records them by, as the simulator
 * opened on one of its matchups reads them; else the casualties it can tell from the unit alone.
 */
function atBattleHealth<T extends CombatMember>(unit: T, live: LiveUnit) {
  return combatAtHealth(unit, live, live.lines && lineSurvivors(unit.carriers, live.wargear ?? [], live.lines))
}

export function rosterCombatSnapshot(
  projected: ProjectedCombatant,
  picks: readonly RosterPick[],
  /** The battle army and the unit's place in it, which a split unit's second half has apart from its pick. */
  live?: { units: NonNullable<CombatRoster['battle']>['units']; unitIndex: number },
): CombatantSnapshot {
  // An attached unit is one unit, so its members' copies of a rule all start on its host's recorded options.
  const recorded = live?.units[live.unitIndex]?.picks
  const data = {
    ...projected,
    rules: withBattlePicks(projected.rules, recorded),
    companions: projected.companions.map((member) => ({ ...member, rules: withBattlePicks(member.rules, recorded) })),
  }
  const selections = combatRuleSelections(
    [...data.rules, ...data.companions.flatMap((member) => member.rules)],
    live
      ? Object.assign(
          combatDamageStateSelections(data.rules, live.units[live.unitIndex]!),
          ...data.companions.map((member) =>
            combatDamageStateSelections(member.rules, live.units[member.pickIndex] ?? { models: 0, damage: 0 }),
          ),
        )
      : {},
  )
  const snapshot: CombatantSnapshot = {
    sheet: data.selected,
    models: data.models,
    startingModels: data.models,
    damage: 0,
    bodyguard: true,
    carriers: data.carriers,
    allocationRequired: Boolean(data.attachmentErrors.length),
    rules: selections.active(data.rules),
    ruleChoices: selections.choices,
    appliedDefenceSources: selections.appliedDefenceSources(data.rules),
    companions: data.companions
      .filter((member) => !live || live.units[member.pickIndex]?.available)
      .map((member) => {
        const fielded = {
          sheet: member.selected,
          models: member.models,
          startingModels: member.models,
          damage: 0,
          bodyguard: picks[member.pickIndex]?.attachedTo === undefined,
          carriers: member.carriers,
          rules: selections.active(member.rules),
          appliedDefenceSources: selections.appliedDefenceSources(member.rules),
        }
        return live ? atBattleHealth(fielded, live.units[member.pickIndex]!) : fielded
      }),
  }
  return live ? atBattleHealth(snapshot, live.units[live.unitIndex]!) : snapshot
}
