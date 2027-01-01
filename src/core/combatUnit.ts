import type { CombatInput, CombatPhase } from './combat'
import { combatSchema, rerollRank } from './combat'
import type { CombatAttacker } from './combatScenario'
import { combatTarget, feelNoPainRoll } from './combatProfiles'
import { carrierModelProfiles, defendingCarrier, type CombatCarrier } from './combatLoadout'
import {
  combatRuleDefences,
  combatRuleProjected,
  effectModels,
  withBearerEffects,
  type ActiveCombatRule,
  type AppliedDefenceSource,
  type CombatRuleEffect,
} from './combatRules'
import { datasheetCharacteristicKind, datasheetProfilesByKind, defendingSheet } from './datasheetStructure'
import { vsSaveProfile } from './vsSaveProfile'

/** A save that only the models defending on one VS Data profile hold. */
export type ProfileSaveEffect = CombatRuleEffect & { saveProfile?: string }

export type CombatMember = Omit<CombatAttacker, 'companions'> & {
  startingModels?: number
  damage?: number
  allocationRequired?: boolean
  bodyguard?: boolean
  /** The members whose shared defences the roster already counts in this member's characteristics. */
  appliedDefenceSources?: readonly AppliedDefenceSource[]
  companions?: readonly CombatMember[]
}

export function combatUnitSequenceError(unit: CombatMember, groups?: CombatInput['target']['groups']) {
  const members = [unit, ...(unit.companions ?? [])]
  if (members.length < 2) return undefined
  const named = (source: string) => members.filter((member) => member.sheet.name === source).length
  const last = (groups ?? combatUnitTarget(unit).target?.groups)?.at(-1)
  const protectsLast = (source: AppliedDefenceSource) => {
    if (typeof source !== 'string' && last?.actor !== undefined) return source.actor === last.actor
    const name = typeof source === 'string' ? source : source.unit
    return name === last?.unit && named(name) === 1
  }
  if (members.some((member) => member.appliedDefenceSources?.some((source) => !protectsLast(source))))
    return 'Combined attacks cannot yet remove a shared defensive ability already counted in a characteristic when its source is destroyed. Use the phase estimates.'
  if (
    members.some((member) =>
      member.rules?.some(
        (rule) =>
          rule.source !== undefined &&
          rule.source !== member.sheet.name &&
          named(rule.source) > 1 &&
          rule.effects.some((effect) => effect.role === 'defender'),
      ),
    )
  )
    return 'Combined attacks cannot tell which of two units with the same name shares a defensive ability. Use the phase estimates.'
  return undefined
}

/** Leaves out grants limited to models with a keyword the group lacks. */
type DefenceGrant = { unit: string; value: number; models?: string; actor?: number; record?: string }
function grantedFeelNoPain(grants: readonly DefenceGrant[], keywords: readonly string[]) {
  const reaching = grants.filter((grant) => !grant.models || keywords.includes(grant.models))
  return reaching.length ? { feelNoPainSources: reaching.map(({ models: _models, ...source }) => source) } : {}
}

export function combatUnitKeywords(unit: CombatAttacker) {
  return [...new Set([unit, ...(unit.companions ?? [])].flatMap((member) => member.sheet.keywords))]
}

export function combatUnitTarget(
  defender: CombatMember,
  phase?: CombatPhase,
  attackRules: readonly ActiveCombatRule[] = [],
  /** Without them, a defence against some attackers alone does not hold. */
  attackerKeywords: readonly string[] = [],
) {
  const unit = withBearerEffects(defender)
  const members = [unit, ...(unit.companions ?? [])] as readonly CombatMember[]
  if (members.some((member) => member.allocationRequired))
    return { target: null, labels: [], members: [], error: "Choose the defender's surviving models." }
  const built = members.map((member, place) => {
    let ambiguous = false
    const shared = new Set<string>()
    const grants = member.sheet.abilities.flatMap<DefenceGrant>((ability) => {
      // VS Data's typed roll where the granted row holds one, else its name's (`feelNoPainRoll`).
      const value = ability.source || ability.grantSources?.length ? feelNoPainRoll(ability) : null
      if (value === null) return []
      const actor = member.sheet.combatPickIndex
      if (actor !== undefined && ability.grantSources?.length) {
        if (ability.grantSources.some(({ pickIndex }) => pickIndex === actor)) return []
        shared.add(ability.id)
        return ability.grantSources.flatMap(({ record, pickIndex }) => {
          if (pickIndex === undefined) return []
          const owner = members.find(({ sheet }) => sheet.combatPickIndex === pickIndex)
          return owner ? [{ unit: owner.sheet.name, actor: pickIndex, record, value, models: ability.models }] : []
        })
      }
      // Old freezes retained only the name printed on the chip.
      const owners = members.filter((source) => source !== member && source.sheet.abilities.some((rule) => rule.name === ability.source))
      if (owners.length > 1 || owners.some((owner) => members.filter((candidate) => candidate.sheet.name === owner.sheet.name).length > 1))
        ambiguous = true
      if (owners.length) shared.add(ability.id)
      return owners.map((source) => ({ unit: source.sheet.name, value, models: ability.models }))
    })
    const sheet = shared.size
      ? { ...member.sheet, abilities: member.sheet.abilities.filter((ability) => !shared.has(ability.id)) }
      : member.sheet
    const limited = limitedDefences(member)
    const splitKeywords = [...grants.flatMap((grant) => (grant.models ? [grant.models] : [])), ...limited.marks.keys()]
    const printed = combatTarget(sheet, member.models, member.startingModels, limited.carriers, splitKeywords)
    const reaches = (effect: CombatRuleEffect, group: number) => {
      const mark = limited.effects.get(effect)
      return !mark || Boolean(printed.keywords[group]?.includes(mark))
    }
    return {
      ...printed,
      // A profile whose models defend apart names the rules that set them apart.
      labels: printed.labels.map((label, at) => {
        const marks = printed.keywords[at]!.flatMap((keyword) => limited.marks.get(keyword) ?? [])
        return marks.length && printed.labels.filter((other) => other === label).length > 1 ? `${label} · ${marks.join(' · ')}` : label
      }),
      error: ambiguous ? 'The source of a shared Feel No Pain ability could not be identified.' : printed.error,
      grants,
      target:
        printed.target && phase
          ? combatRuleDefences(printed.target, limited.rules, phase, attackRules, reaches, attackerKeywords, place)
          : printed.target,
    }
  })
  const error = built.find((part) => part.error)?.error
  if (error) return { target: null, labels: [], members: [], error }
  if (members.length === 1) return { ...built[0]!, members: built[0]!.labels.map(() => 0) }
  const groups = built.flatMap((part, index) =>
    part.target!.groups.map((group, at) => ({
      ...group,
      bodyguard: members[index]!.bodyguard ?? index === 0,
      character: members[index]!.sheet.keywords.some((keyword) => keyword.toLowerCase() === 'character'),
      damage: at === 0 ? (members[index]!.damage ?? 0) : 0,
      // A group's own defences, as those of the models an effect limited to some reaches, stand over its member's.
      feelNoPain: group.feelNoPain !== undefined ? group.feelNoPain : part.target!.feelNoPain,
      psychicFeelNoPain: (group.psychicFeelNoPain !== undefined ? group.psychicFeelNoPain : part.target!.psychicFeelNoPain) ?? null,
      mortalFeelNoPain: (group.mortalFeelNoPain !== undefined ? group.mortalFeelNoPain : part.target!.mortalFeelNoPain) ?? null,
      unit: members[index]!.sheet.name,
      actor: members[index]!.sheet.combatPickIndex,
      ...grantedFeelNoPain(part.grants, part.keywords[at] ?? []),
      damageReduction: group.damageReduction ?? part.target!.damageReduction ?? 0,
      damageDivisor: group.damageDivisor ?? part.target!.damageDivisor ?? 1,
    })),
  )
  // The engine re-rolls saves for the whole unit, so a member's re-roll holds only where every member has it.
  const saveRerolls = built.map((part) => part.target!.saveReroll ?? 'none')
  const saveReroll = saveRerolls.reduce((weakest, roll) => (rerollRank[roll] < rerollRank[weakest] ? roll : weakest))
  const target: CombatInput['target'] = { groups, feelNoPain: null, ...(saveReroll === 'none' ? {} : { saveReroll }) }
  const parsed = combatSchema.shape.target.safeParse(target)
  return parsed.success
    ? {
        target: parsed.data,
        labels: built.flatMap((part, index) =>
          part.labels.map((label) => (label === members[index]!.sheet.name ? label : `${members[index]!.sheet.name} · ${label}`)),
        ),
        /** The member each group's models belong to, by its place in the unit. */
        members: built.flatMap((part, index) => part.labels.map(() => index)),
        error: null,
      }
    : { target: null, labels: [], members: [], error: 'This attached unit exceeds the supported model or defence-group limit.' }
}

/** Whether both phases meet the same defences in a readout, which shows no change of an attack's Damage to 0 or defence against some weapons. */
export function sameDefences(ranged: CombatInput['target'], melee: CombatInput['target']) {
  const [left, right] = [ranged, melee].map(({ groups }) =>
    JSON.stringify(groups.map(({ zeroDamage: _zeroDamage, weaponDefences: _weaponDefences, ...group }) => group)),
  )
  return left === right
}

/**
 * Against no opponent's rules, as a readout shows them: the phases' groups and Feel No Pain where both phases agree, else the printed
 * ones.
 */
export function combatUnitDefences(unit: CombatMember) {
  const printed = combatUnitTarget(unit)
  const [ranged, melee] = [combatUnitTarget(unit, 'ranged'), combatUnitTarget(unit, 'melee')]
  if (!printed.target || !ranged.target || !melee.target || !sameDefences(ranged.target, melee.target)) return printed
  const feelNoPain = ranged.target.feelNoPain === melee.target.feelNoPain ? ranged.target.feelNoPain : printed.target.feelNoPain
  return { ...ranged, target: { ...ranged.target, feelNoPain } }
}

/** Those an allocation group holds for itself; an effect limited to some models changing others stays the unit's. */
const GROUP_DEFENCES = [
  'invulnerable',
  'save',
  'improveSave',
  'toughness',
  'wounds',
  'printedWounds',
  'feelNoPain',
  'psychicFeelNoPain',
  'mortalFeelNoPain',
  'damageReduction',
  'damageDivisor',
  'zeroDamage',
] as const satisfies readonly (keyof CombatRuleEffect)[]

/**
 * An effect that reaches only some models marks the carriers it reaches, splitting one only some of whose models hold it; one reaching
 * every model is the unit's, and one reaching none is left out.
 */
function limitedDefences(member: CombatMember) {
  const marks = new Map<string, string>()
  const effects = new Map<CombatRuleEffect, string>()
  let carriers: readonly CombatCarrier[] = member.carriers
  const fielded = member.carriers.filter((carrier) => carrier.models > 0 && !carrier.unitWide)
  const projected = withoutProjectedWounds(member)
  const rules = projected.rules.map((rule) => ({
    ...rule,
    effects: rule.effects.flatMap((effect: ProfileSaveEffect) => {
      const { saveProfile } = effect
      const limit =
        saveProfile !== undefined
          ? (carrier: CombatCarrier) => {
              const ids = (member.sheet.defence ? defendingCarrier(carrier) : carrier).modelProfileIds
              return ids?.length === 1 && vsSaveProfile(ids[0]!) === saveProfile ? carrier.models : 0
            }
          : effect.role === 'defender' &&
              (GROUP_DEFENCES.some((field) => effect[field] !== undefined) ||
                effect.unitStat?.kind === 'toughness' ||
                effect.unitStat?.kind === 'wounds')
            ? effectModels(effect, rule, member)
            : undefined
      const scope = projected.scopes.get(effect)
      const models = limit && scope ? (carrier: CombatCarrier) => (scope.reaches(carrier) ? limit(carrier) : 0) : limit
      if (!models) return [effect]
      const reached = fielded.length ? fielded.map(models) : [models({ name: member.sheet.name, models: 1, weapons: [] }) ? 1 : 0]
      if (reached.every((count) => !count)) return []
      if (!fielded.length || reached.every((count, at) => count === fielded[at]!.models)) return [effect]
      // Effects limited alike, as a wargear's invulnerable save and Feel No Pain, mark the same models once.
      const bearer = effect.bearerOnly ? rule.heldBy : undefined
      const mark = `\u0000${JSON.stringify([effect.modelKeywords, effect.excludedModelKeywords, effect.carries, bearer, saveProfile, scope?.printed])}`
      effects.set(effect, mark)
      if (marks.has(mark)) return [effect]
      marks.set(mark, rule.name)
      carriers = carriers.flatMap((carrier) => {
        const count = carrier.models > 0 && !carrier.unitWide ? Math.min(carrier.models, models(carrier)) : 0
        const marked = { ...carrier, keywords: [...(carrier.keywords ?? []), mark] }
        if (!count) return [carrier]
        if (count === carrier.models) return [marked]
        // Which of the models hold another wargear is not known: the rest hold it first, so no model counts twice.
        const rest = carrier.models - count
        const holders = (part: number, start: number) =>
          carrier.abilities && {
            abilities: Object.fromEntries(
              Object.entries(carrier.abilities).map(([id, held]) => [
                id,
                id === bearer ? (start ? part : 0) : Math.max(0, Math.min(part, held - start)),
              ]),
            ),
          }
        return [
          { ...marked, models: count, ...holders(count, rest) },
          { ...carrier, models: rest, ...holders(rest, 0) },
        ]
      })
      return [effect]
    }),
  }))
  return { rules, carriers, marks, effects }
}

/** The bearers one half of a split Wounds change reaches: those whose line counts it already, or the others. */
type WoundsScope = { printed: boolean; reaches: (carrier: CombatCarrier) => boolean }

const changesWounds = (effect: CombatRuleEffect) => effect.wounds !== undefined || effect.unitStat?.kind === 'wounds'

/**
 * Drops the Wounds changes the catalogue already counts, on the bearer's own line (`bearerLines` or a credit there) or else the unit's,
 * splitting a change only some bearers' lines count (`scopes`). A battle frozen before lines recorded their bearers reads `woundsCredits`
 * and `frozenPrintedWounds` instead, and where another rule sets Wounds an added change stays as `printedWounds`.
 */
function withoutProjectedWounds(member: CombatMember) {
  const lines = defendingSheet(member.sheet).profiles.flatMap((profile) =>
    profile.values.some((value) => datasheetCharacteristicKind(value.name) === 'wounds') ? [profile] : [],
  )
  const credited = (rule: ActiveCombatRule, profiles = lines) =>
    profiles.some((profile) =>
      profile.values.some((value) => datasheetCharacteristicKind(value.name) === 'wounds' && combatRuleProjected(rule, value)),
    )
  const units = datasheetProfilesByKind(defendingSheet(member.sheet)).unit
  // By the line the bearer defends on, found as its target finds it (`carrierModelProfiles`); for one on no line the unit prints, by the
  // unit's lines.
  const countedOn = (rule: ActiveCombatRule, carrier: CombatCarrier) => {
    if (member.sheet.woundsCredits === 'unit' && credited(rule)) return true
    const at = carrierModelProfiles(member.sheet.defence ? defendingCarrier(carrier) : carrier, units)
    const own = lines.filter((line) => at.some((index) => units[index]!.id === line.id))
    if (!own.length) return credited(rule)
    const recorded = rule.heldBy ? member.sheet.bearerLines?.[rule.heldBy] : undefined
    return own.some((line) => recorded?.includes(line.id)) || credited(rule, own)
  }
  const bearersOf = ({ heldBy, effects }: ActiveCombatRule) =>
    heldBy && effects.filter(changesWounds).every((effect) => effect.bearerOnly)
      ? member.carriers.filter((carrier) => carrier.models > 0 && !carrier.unitWide && carrier.abilities?.[heldBy])
      : []
  // For a rule no fielded bearer holds, whether the unit's lines count it.
  const counts = new Map(
    (member.rules ?? []).map((rule) => {
      const frozen = member.sheet.frozenPrintedWounds
      if (frozen) return [rule, credited(rule) || frozen.includes(rule.name) ? 'all' : 'none'] as const
      const bearers = bearersOf(rule)
      if (!bearers.length) return [rule, credited(rule) ? 'all' : 'none'] as const
      const printed = bearers.filter((carrier) => countedOn(rule, carrier)).length
      return [rule, printed === bearers.length ? 'all' : printed ? 'some' : 'none'] as const
    }),
  )
  const resets = (member.rules ?? []).some(
    (rule) =>
      counts.get(rule) !== 'all' && rule.effects.some((effect) => effect.unitStat?.kind === 'wounds' && effect.unitStat.set !== undefined),
  )
  const scopes = new Map<CombatRuleEffect, WoundsScope>()
  const meaningful = (effect: CombatRuleEffect) =>
    Object.keys(effect).some((field) => !['role', 'phases', 'bearerOnly', 'carries'].includes(field))
  const rules = (member.rules ?? []).map((rule): ActiveCombatRule => {
    const count = counts.get(rule)
    if (count === 'none') return rule
    return {
      ...rule,
      effects: rule.effects.flatMap((effect) => {
        const { wounds, unitStat, ...rest } = effect
        if (!changesWounds(effect)) return [effect]
        const kept = { ...rest, ...(unitStat && unitStat.kind !== 'wounds' ? { unitStat } : {}) }
        const printedWounds = resets && wounds !== undefined ? { printedWounds: wounds } : {}
        if (count === 'all') return meaningful({ ...kept, ...printedWounds }) ? [{ ...kept, ...printedWounds }] : []
        // Bearers on both kinds of line: the change, and any printed Wounds kept, each reach their own.
        const scope = {
          role: effect.role,
          phases: effect.phases,
          bearerOnly: true as const,
          ...(effect.modelKeywords ? { modelKeywords: effect.modelKeywords } : {}),
          ...(effect.excludedModelKeywords ? { excludedModelKeywords: effect.excludedModelKeywords } : {}),
          ...(effect.carries ? { carries: effect.carries } : {}),
        }
        const change = { ...scope, ...(wounds !== undefined ? { wounds } : {}), ...(unitStat?.kind === 'wounds' ? { unitStat } : {}) }
        scopes.set(change, { printed: false, reaches: (carrier) => !countedOn(rule, carrier) })
        const split = [...(meaningful(kept) ? [kept] : []), change]
        if (!('printedWounds' in printedWounds)) return split
        const shown = { ...scope, ...printedWounds }
        scopes.set(shown, { printed: true, reaches: (carrier) => countedOn(rule, carrier) })
        return [...split, shown]
      }),
    }
  })
  return { rules, scopes }
}
