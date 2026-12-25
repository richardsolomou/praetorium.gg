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
  type CombatRuleEffect,
} from './combatRules'
import { datasheetCharacteristicKind, datasheetProfilesByKind, defendingSheet } from './datasheetStructure'

export type CombatMember = Omit<CombatAttacker, 'companions'> & {
  startingModels?: number
  damage?: number
  allocationRequired?: boolean
  bodyguard?: boolean
  /** The members whose shared defences the roster already counts in this member's characteristics. */
  appliedDefenceSources?: readonly string[]
  companions?: readonly CombatMember[]
}

export function combatUnitSequenceError(unit: CombatMember, groups?: CombatInput['target']['groups']) {
  const members = [unit, ...(unit.companions ?? [])]
  if (members.length < 2) return undefined
  const named = (source: string) => members.filter((member) => member.sheet.name === source).length
  const last = (groups ?? combatUnitTarget(unit).target?.groups)?.at(-1)?.unit
  if (members.some((member) => member.appliedDefenceSources?.some((source) => source !== last || named(source) !== 1)))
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

/** The Feel No Pain other members give a group, leaving out grants limited to models with a keyword the group lacks. */
function grantedFeelNoPain(grants: readonly { unit: string; value: number; models?: string }[], keywords: readonly string[]) {
  const reaching = grants.filter((grant) => !grant.models || keywords.includes(grant.models))
  return reaching.length ? { feelNoPainSources: reaching.map(({ unit, value }) => ({ unit, value })) } : {}
}

export function combatUnitKeywords(unit: CombatAttacker) {
  return [...new Set([unit, ...(unit.companions ?? [])].flatMap((member) => member.sheet.keywords))]
}

export function combatUnitTarget(
  defender: CombatMember,
  phase?: CombatPhase,
  attackRules: readonly ActiveCombatRule[] = [],
  /** The attacking unit's keywords, without which a defence against some attackers alone does not hold. */
  attackerKeywords: readonly string[] = [],
) {
  const unit = withBearerEffects(defender)
  const members = [unit, ...(unit.companions ?? [])] as readonly CombatMember[]
  if (members.some((member) => member.allocationRequired))
    return { target: null, labels: [], members: [], error: "Choose the defender's surviving models." }
  const built = members.map((member) => {
    let ambiguous = false
    const grants = member.sheet.abilities.flatMap((ability) => {
      // VS Data's typed roll where the granted row holds one, else its name's (`feelNoPainRoll`).
      const value = ability.source ? feelNoPainRoll(ability) : null
      if (value === null) return []
      const owners = members.filter((source) => source !== member && source.sheet.abilities.some((rule) => rule.name === ability.source))
      if (owners.length > 1 || owners.some((owner) => members.filter((candidate) => candidate.sheet.name === owner.sheet.name).length > 1))
        ambiguous = true
      return owners.map((source) => ({ id: ability.id, unit: source.sheet.name, value, models: ability.models }))
    })
    const sheet = grants.length
      ? { ...member.sheet, abilities: member.sheet.abilities.filter((ability) => !grants.some((grant) => grant.id === ability.id)) }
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
          ? combatRuleDefences(printed.target, limited.rules, phase, attackRules, reaches, attackerKeywords)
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

/**
 * A unit's defences against no opponent's rules, as a readout shows them: its phase targets where both phases' groups
 * agree, so a held wargear's invulnerable save shows on its bearers, else the printed target. Its Feel No Pain is the
 * phases' common one, else the printed one, as the matchup's defender readout takes it.
 */
export function combatUnitDefences(unit: CombatMember) {
  const printed = combatUnitTarget(unit)
  const [ranged, melee] = [combatUnitTarget(unit, 'ranged'), combatUnitTarget(unit, 'melee')]
  if (!printed.target || !ranged.target || !melee.target || JSON.stringify(ranged.target.groups) !== JSON.stringify(melee.target.groups))
    return printed
  const feelNoPain = ranged.target.feelNoPain === melee.target.feelNoPain ? ranged.target.feelNoPain : printed.target.feelNoPain
  return { ...ranged, target: { ...ranged.target, feelNoPain } }
}

/** The defences an allocation group holds for itself; an effect limited to some models changing others stays the unit's. */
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
] as const satisfies readonly (keyof CombatRuleEffect)[]

/**
 * A member's defending effects that reach only some of its models, as a wargear's bearer's or some models' by keyword:
 * each marks the carriers it reaches, a carrier only some of whose models hold it splits in two, an effect reaching every
 * model is one of the unit's and one reaching none is left out.
 */
function limitedDefences(member: CombatMember) {
  const marks = new Map<string, string>()
  const effects = new Map<CombatRuleEffect, string>()
  let carriers: readonly CombatCarrier[] = member.carriers
  const fielded = member.carriers.filter((carrier) => carrier.models > 0 && !carrier.unitWide)
  const projected = withoutProjectedWounds(member)
  const rules = projected.rules.map((rule) => ({
    ...rule,
    effects: rule.effects.flatMap((effect) => {
      const limit =
        effect.role === 'defender' &&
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
      const mark = `\u0000${JSON.stringify([effect.modelKeywords, effect.excludedModelKeywords, effect.carries, bearer, ...(scope ? [scope.printed] : [])])}`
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

/** The bearers a Wounds change split from its rule reaches: those whose line counts it already, or the others. */
type WoundsScope = { printed: boolean; reaches: (carrier: CombatCarrier) => boolean }

const changesWounds = (effect: CombatRuleEffect) => effect.wounds !== undefined || effect.unitStat?.kind === 'wounds'

/**
 * A member's rules without the Wounds changes the catalogue already counts in its models' Wounds characteristic, and the
 * bearers each change split from its rule reaches (`scopes`). A change only a piece's bearers gain is counted on a bearer
 * whose own line credits the rule, or is the line the sheet records for the piece's bearers by ID (`bearerLines`), as
 * "Assault Terminator w/ Storm Shield"; where only some bearers stand on such a line, the change reaches the others
 * alone. Any other, and one for a bearer on no line the unit prints, is counted where the unit's lines credit it. A unit
 * from a battle frozen before bearers read their own line's credits counts a change any of its lines credit for every
 * bearer (`woundsCredits`), and one frozen before sheets held `bearerLines` one the freeze lists too (`frozenPrintedWounds`),
 * as that battle read it. Where another rule sets Wounds, which replaces that characteristic, an added Wounds stays as
 * `printedWounds`.
 */
function withoutProjectedWounds(member: CombatMember) {
  const lines = defendingSheet(member.sheet).profiles.flatMap((profile) =>
    profile.values.some((value) => datasheetCharacteristicKind(value.name) === 'wounds') ? [profile] : [],
  )
  const creditsIn = (profiles: typeof lines) =>
    profiles.flatMap((profile) =>
      profile.values.flatMap((value) => (datasheetCharacteristicKind(value.name) === 'wounds' ? (value.modifiers ?? []) : [])),
    )
  const modifiers = creditsIn(lines)
  const units = datasheetProfilesByKind(defendingSheet(member.sheet)).unit
  // Whether the line a bearer defends on counts the rule's change, found as its target finds it (`carrierModelProfiles`):
  // by ID, else as the datasheet kept or names its model's; for one on no line the unit prints, the unit's lines.
  const countedOn = (rule: ActiveCombatRule, carrier: CombatCarrier) => {
    if (member.sheet.woundsCredits === 'unit' && combatRuleProjected(rule, modifiers)) return true
    const at = carrierModelProfiles(member.sheet.defence ? defendingCarrier(carrier) : carrier, units)
    const own = lines.filter((line) => at.some((index) => units[index]!.id === line.id))
    if (!own.length) return combatRuleProjected(rule, modifiers)
    const recorded = rule.heldBy ? member.sheet.bearerLines?.[rule.heldBy] : undefined
    return own.some((line) => recorded?.includes(line.id)) || combatRuleProjected(rule, creditsIn(own))
  }
  const bearersOf = ({ heldBy, effects }: ActiveCombatRule) =>
    heldBy && effects.filter(changesWounds).every((effect) => effect.bearerOnly)
      ? member.carriers.filter((carrier) => carrier.models > 0 && !carrier.unitWide && carrier.abilities?.[heldBy])
      : []
  // Each rule's bearers whose line counts its change, or for a rule no fielded bearer holds, whether the unit's lines do.
  const counts = new Map(
    (member.rules ?? []).map((rule) => {
      const frozen = member.sheet.frozenPrintedWounds
      if (frozen) return [rule, combatRuleProjected(rule, modifiers) || frozen.includes(rule.name) ? 'all' : 'none'] as const
      const bearers = bearersOf(rule)
      if (!bearers.length) return [rule, combatRuleProjected(rule, modifiers) ? 'all' : 'none'] as const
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
