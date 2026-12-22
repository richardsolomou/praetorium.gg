/**
 * PROTOTYPE, throwaway (branch prototype/unit-cheat-sheet): what each surviving unit can do in the current phase.
 *
 * Question: should the battle side panel list units' abilities filtered to the phase, as it lists stratagems? Three
 * variants render this one model (`UnitCheatSheet.prototype.tsx`); this file reads real data only:
 * - the surviving units and the request for their sheets, as `ArmyThreats` reads them (`survivingUnits`);
 * - each ability's phase from the reminder timings the server recorded from its VS Data facts or text (`ability.reminder`);
 * - each combat buff's phase and role from its compiled rule (`CombatRule` effects), with an effect line written from the
 *   structured effect, never from rule text.
 */
import type { Phase } from '../../../core/battlePhases'
import type { TurnScope } from '../../../core/battle'
import { combatRuleChoices, type CombatRule, type CombatRuleEffect } from '../../../core/combatRules'
import type { Datasheet } from '../../../core/datasheet'
import type { ReminderTiming } from '../../../core/reminders'
import { routeSlug } from '../../../core/slug'

export type Window = { phase: Phase; turn: TurnScope }
type Member = { selected: Datasheet; rules?: readonly CombatRule[] }
export type Projection = (Member & { companions: readonly Member[]; vsOnly?: boolean }) | null | undefined

export type CheatAbility = {
  key: string
  name: string
  kind: string
  /** Empty: always on, no phase found. */
  windows: Window[]
  /** Where the phase came from, for the report. */
  tagged: 'reminder' | 'combat' | 'both' | 'none'
  /** Written from the compiled effect, by role; `penalty` where it worsens the unit's own rolls or characteristics. */
  effects: { role: CombatRuleEffect['role'] | 'penalty'; text: string }[]
  /** For its VS Data summary. */
  summary: { owner: string; abilityId?: string; vsDataId?: string; name: string }
}

export type CheatUnit = {
  key: string
  name: string
  /** The unit whose datasheet a press opens; null for the army's rules. */
  unitKey: string | null
  abilities: CheatAbility[]
  /** How many identical units this row stands for. */
  count?: number
}

const SHORT: Partial<Record<string, string>> = {
  attacks: 'Attacks',
  strength: 'Strength',
  'armour-penetration': 'AP',
  damage: 'Damage',
  'ballistic-skill': 'BS',
  'weapon-skill': 'WS',
  range: 'Range',
  movement: 'Move',
  toughness: 'Toughness',
  save: 'Save',
  wounds: 'Wounds',
  leadership: 'Leadership',
  'objective-control': 'OC',
}

const signed = (value: number) => (value > 0 ? `+${value}` : `−${Math.abs(value)}`)
const dice = (value: unknown) =>
  typeof value === 'number' ? String(value) : value && typeof value === 'object' && 'sides' in value ? diceText(value as never) : '?'
const diceText = ({ dice: count, sides, bonus }: { dice: number; sides: number; bonus: number }) =>
  `${count > 1 ? count : ''}D${sides}${bonus ? `+${bonus}` : ''}`

/** One effect as a short line, from its structured fields alone. */
export function effectText(effect: CombatRuleEffect): string | null {
  const parts: string[] = []
  const defending = effect.role === 'defender'
  const roll = (kind: string) => (defending ? `${kind} rolls against it` : `${kind} rolls`)
  const options = effect.options ?? {}
  if (options.hitReroll === 'ones') parts.push(`Re-roll ${roll('Hit')} of 1`)
  if (options.hitReroll === 'failed') parts.push(`Re-roll ${roll('Hit')}`)
  if (options.woundReroll === 'ones') parts.push(`Re-roll ${roll('Wound')} of 1`)
  if (options.woundReroll === 'failed') parts.push(`Re-roll ${roll('Wound')}`)
  if (options.hitModifier) parts.push(`${signed(options.hitModifier)} to ${roll('Hit')}`)
  if (options.woundModifier) parts.push(`${signed(options.woundModifier)} to ${roll('Wound')}`)
  if (options.cover) parts.push('Benefit of Cover')
  if (effect.keyword) parts.push(effect.lostKeyword ? `${effect.keyword} in place of ${effect.lostKeyword}` : `[${effect.keyword}]`)
  if (effect.characteristic) {
    const { kind, add, set, multiply, divide } = effect.characteristic
    const label = SHORT[kind] ?? kind
    if (set !== undefined) parts.push(`${label} ${dice(set)}`)
    if (multiply) parts.push(`${label} ×${multiply}`)
    if (divide) parts.push(`Halve ${label}`)
    if (typeof add === 'number' && add)
      parts.push(kind === 'armour-penetration' ? `AP ${add < 0 ? 'improved' : 'worsened'} by ${Math.abs(add)}` : `${signed(add)} ${label}`)
    else if (add && typeof add === 'object') parts.push(`+${dice(add)} ${label}`)
  }
  if (effect.criticalHit) parts.push(`Critical Hits on ${effect.criticalHit}+`)
  if (effect.criticalWound) parts.push(`Critical Wounds on ${effect.criticalWound}+`)
  if (effect.allHitsCritical) parts.push('Every hit is a Critical Hit')
  if (effect.unmodifiedSix) parts.push(`One failed ${effect.unmodifiedSix === 'hit' ? 'Hit' : 'Wound'} roll becomes a 6`)
  if (effect.ignoreHitModifiers) parts.push('Ignore Hit modifiers')
  if (effect.ignoreWoundModifiers) parts.push('Ignore Wound modifiers')
  if (effect.invulnerable) parts.push(`${effect.invulnerable}+ invulnerable save`)
  if (effect.save) parts.push(`${effect.save}+ Save`)
  if (effect.improveSave) parts.push(`${signed(effect.improveSave.by)} to Save (best ${effect.improveSave.best}+)`)
  if (effect.saveReroll === 'ones') parts.push('Re-roll saving throws of 1')
  if (effect.saveReroll === 'failed') parts.push('Re-roll saving throws')
  if (effect.toughness) parts.push(`${signed(effect.toughness)} Toughness`)
  if (effect.wounds) parts.push(`${signed(effect.wounds)} Wounds`)
  if (effect.feelNoPain) parts.push(`Feel No Pain ${effect.feelNoPain}+`)
  if (effect.psychicFeelNoPain) parts.push(`Feel No Pain ${effect.psychicFeelNoPain}+ vs Psychic`)
  if (effect.mortalFeelNoPain) parts.push(`Feel No Pain ${effect.mortalFeelNoPain}+ vs mortal wounds`)
  if (effect.damageReduction) parts.push(`−${effect.damageReduction} Damage against it`)
  if (effect.damageDivisor) parts.push('Halve Damage against it')
  if (effect.damageReroll === 'ones') parts.push('Re-roll Damage rolls of 1')
  if (effect.damageReroll === 'any') parts.push('Re-roll Damage rolls')
  if (effect.targetSaveModifier) parts.push(`${signed(effect.targetSaveModifier)} to the target's saves`)
  // A bare "Mortal wounds" says nothing useful: leave it out so the ability's name stands instead.
  if (effect.unitStat) {
    const label = SHORT[effect.unitStat.kind] ?? effect.unitStat.kind
    if (effect.unitStat.set !== undefined) parts.push(`${label} ${effect.unitStat.set}`)
    if (effect.unitStat.add) parts.push(`${signed(effect.unitStat.add)}${effect.unitStat.kind === 'movement' ? '"' : ''} ${label}`)
  }
  if (effect.ability) parts.push(effect.ability)
  if (!parts.length) return null
  const scope = [
    effect.weapon ? `${effect.weapon}` : null,
    effect.requiresWeaponKeyword ? `[${effect.requiresWeaponKeyword}] weapons` : null,
  ].filter(Boolean)
  const against = effect.targetKeywords?.length ? ` vs ${effect.targetKeywords.join('/')}` : ''
  const by = effect.attackerKeywords?.length ? ` vs ${effect.attackerKeywords.join('/')} attacks` : ''
  return `${scope.length ? `${scope.join(', ')}: ` : ''}${parts.join(', ')}${against}${by}`
}

/** Whether an effect makes the unit's own attacks or characteristics worse, as a Damaged profile's −1 to Hit. */
function isPenalty(effect: CombatRuleEffect) {
  if (effect.role !== 'attacker') return false
  const options = effect.options ?? {}
  if ((options.hitModifier ?? 0) < 0 || (options.woundModifier ?? 0) < 0) return true
  const add = effect.characteristic?.add
  if (typeof add === 'number') return effect.characteristic!.kind === 'armour-penetration' ? add > 0 : add < 0
  return (effect.unitStat?.add ?? 0) < 0
}

/** PROTOTYPE: a compiler condition as a few words; placeholders are dropped. */
const CONDITIONS: [RegExp, string | null][] = [
  [/condition the rule states/i, null],
  [/^active$/i, null],
  [/objective marker/i, 'near objective'],
  [/closest eligible target/i, 'closest target'],
  [/remained stationary/i, 'if stationary'],
  [/charged/i, 'after charging'],
  [/below (its )?starting strength/i, 'below strength'],
  [/below half[- ]strength/i, 'below half'],
]
function shortCondition(label: string) {
  const parts = label.split(' · ').flatMap((part) => {
    const known = CONDITIONS.find(([pattern]) => pattern.test(part))
    if (known) return known[1] ? [known[1]] : []
    return [part.replace(/^(Target is (the )?|Target |While |If )/i, '').toLocaleLowerCase()]
  })
  return [...new Set(parts)].join(', ')
}

/**
 * A compiled rule's choices as lines. An effect only one choice gives carries that choice's condition (none for the
 * first); an effect several choices give, differing only by condition, carries the condition, as Bolter Discipline's
 * "+1 to Hit rolls near objective", since the bare first choice is then just the rule's default.
 */
export function ruleEffectLines(rule: CombatRule): CheatAbility['effects'] {
  const choices = combatRuleChoices(rule)
  const found = new Map<string, { role: CheatAbility['effects'][number]['role']; text: string; conditions: string[] }>()
  choices.forEach((choice, at) => {
    const byRole = new Map<CheatAbility['effects'][number]['role'], string[]>()
    for (const effect of choice.effects) {
      const text = effectText(effect)
      const role = isPenalty(effect) ? 'penalty' : effect.role
      if (text) byRole.set(role, [...(byRole.get(role) ?? []), text])
    }
    for (const [role, texts] of byRole) {
      const text = [...new Set(texts)].join(', ')
      const condition = choices.length > 1 && at > 0 ? shortCondition(choice.label) : ''
      const entry = found.get(`${role}:${text}`) ?? { role, text, conditions: [] }
      entry.conditions.push(condition)
      found.set(`${role}:${text}`, entry)
    }
  })
  return [...found.values()].map(({ role, text, conditions }) => {
    const named = [...new Set(conditions.filter(Boolean))]
    return { role, text: named.length ? `${text} ${named.join(' or ')}` : text }
  })
}

/** Combat phases, with the turns in which a unit's attacks or its being attacked happen. */
function combatWindows(rule: CombatRule): Window[] {
  const windows: Window[] = []
  for (const choice of combatRuleChoices(rule))
    for (const effect of choice.effects)
      for (const phase of effect.phases) {
        if (phase === 'ranged') windows.push({ phase: 'shooting', turn: effect.role === 'attacker' ? 'your-turn' : 'opponent-turn' })
        else windows.push({ phase: 'fight', turn: 'either' })
      }
  return windows
}

/** A reminder timing as the phase it acts in: a turn's start is its Command phase, its end the End phase. */
function timingWindows(timing: ReminderTiming): Window[] {
  if (timing.moment === 'round-start') return [{ phase: 'command', turn: 'either' }]
  if (timing.moment === 'round-end') return [{ phase: 'end', turn: 'either' }]
  if (timing.moment === 'turn-start') return [{ phase: 'command', turn: timing.turn }]
  if (timing.moment === 'turn-end') return [{ phase: 'end', turn: timing.turn }]
  if (timing.phase === 'any') return (['command', 'movement', 'shooting', 'charge', 'fight'] as const).map((phase) => ({ phase, turn: timing.turn }))
  if (!timing.phase) return []
  return [{ phase: timing.phase, turn: timing.turn }]
}

const sameWindow = (left: Window, right: Window) => left.phase === right.phase && left.turn === right.turn
function merged(windows: readonly Window[]): Window[] {
  const out: Window[] = []
  for (const window of windows) {
    if (out.some((kept) => sameWindow(kept, window))) continue
    // Either turn covers a turn of its own.
    if (window.turn !== 'either' && windows.some((other) => other.phase === window.phase && other.turn === 'either')) continue
    out.push(window)
  }
  return out
}

/** Whether a window is now, for a side whose turn it is or is not. */
export const windowNow = (window: Window, phase: Phase, ownTurn: boolean) =>
  window.phase === phase && (window.turn === 'either' || (window.turn === 'your-turn') === ownTurn)

const ARMY_KINDS = new Set(['faction', 'detachment'])

/**
 * PROTOTYPE: phases for abilities nothing structured tags yet, by name. Production would record these as reminder
 * timings from VS Data facts.
 */
const NAMED_WINDOWS: [string, Window[]][] = [
  ['deep-strike', [{ phase: 'movement', turn: 'your-turn' }]],
  ['teleport-homer', [{ phase: 'movement', turn: 'your-turn' }]],
  ['veiling-smoke', [{ phase: 'shooting', turn: 'opponent-turn' }]],
  // A choice made in the Command phase that then buffs attacks.
  ['command-protocols', [{ phase: 'command', turn: 'your-turn' }]],
]
const namedWindows = (name: string) => NAMED_WINDOWS.find(([slug]) => routeSlug(name).startsWith(slug))?.[1] ?? []

/** One entry per ability name, as an attached unit holds a leader's rule once as an ability and once as a rule. */
function add(target: Map<string, CheatAbility>, entry: CheatAbility) {
  const name = routeSlug(entry.name)
  const kept = target.get(name)
  if (!kept) return void target.set(name, entry)
  const tags = new Set([kept.tagged, entry.tagged].filter((tag) => tag !== 'none'))
  target.set(name, {
    ...kept,
    windows: merged([...kept.windows, ...entry.windows]),
    effects: [...kept.effects, ...entry.effects.filter((effect) => !kept.effects.some((other) => other.text === effect.text))],
    tagged: tags.has('both') || tags.size > 1 ? 'both' : ([...tags][0] ?? 'none'),
  })
}

/**
 * Each surviving unit's abilities with their phases. `rows` and `projections` are `survivingUnits`' rows and the
 * `combatantDatasheets` answer for their `pickIndices`, in order.
 */
export function cheatSheet(
  rows: readonly { key: string; name: string; pickIndex: number | null }[],
  projections: readonly Projection[] = [],
  ownerOf: (sheet: Datasheet, pickIndex: number | null) => string,
): CheatUnit[] {
  let read = 0
  const army = new Map<string, CheatAbility>()
  const units = rows.map((row): CheatUnit => {
    const projection = row.pickIndex === null ? null : projections[read++]
    if (!projection) return { key: row.key, name: row.name, unitKey: row.key, abilities: [] }
    const members = [projection, ...projection.companions]
    const abilities = new Map<string, CheatAbility>()
    for (const member of members) {
      const owner = ownerOf(member.selected, member === projection ? row.pickIndex : null)
      const rules = (member.rules ?? []).filter((rule) => rule.scope !== 'stratagem' && rule.scope !== 'nearby')
      const sheetAbilities = [...member.selected.abilities, ...(member.selected.enhancements ?? [])].filter((ability) => !ability.weaponRule)
      const usedRules = new Set<CombatRule>()
      for (const ability of sheetAbilities) {
        const rule = rules.find(
          (candidate) =>
            (candidate.vsDataId && candidate.vsDataId === ability.vsDataId) || routeSlug(candidate.name) === routeSlug(ability.name),
        )
        if (rule) usedRules.add(rule)
        const fromReminder = (ability.reminder?.timings ?? []).flatMap(timingWindows)
        const fromCombat = rule ? combatWindows(rule) : []
        const entry: CheatAbility = {
          key: `${ability.kind}:${routeSlug(ability.name)}`,
          name: ability.name,
          kind: ability.kind,
          windows: merged([...fromReminder, ...fromCombat, ...namedWindows(ability.name)]),
          tagged: fromReminder.length && fromCombat.length ? 'both' : fromReminder.length ? 'reminder' : fromCombat.length ? 'combat' : 'none',
          effects: rule ? ruleEffectLines(rule) : [],
          summary: {
            owner,
            name: ability.name,
            ...(ability.id && ability.kind !== 'faction' && ability.kind !== 'core' ? { abilityId: ability.id } : {}),
            ...(ability.vsDataId ? { vsDataId: ability.vsDataId } : {}),
          },
        }
        add(ARMY_KINDS.has(ability.kind) ? army : abilities, entry)
      }
      // Rules the unit holds that no ability it shows names, as a Detachment rule's buff.
      for (const rule of rules) {
        if (usedRules.has(rule)) continue
        const effects = ruleEffectLines(rule)
        if (!effects.length) continue
        const entry: CheatAbility = {
          key: `rule:${routeSlug(rule.name)}`,
          name: rule.name,
          kind: rule.scope === 'detachment' ? 'detachment' : 'rule',
          windows: merged([...combatWindows(rule), ...namedWindows(rule.name)]),
          tagged: 'combat',
          effects,
          summary: { owner, name: rule.name, ...((rule.summaryVsDataId ?? rule.vsDataId) ? { vsDataId: rule.summaryVsDataId ?? rule.vsDataId } : {}) },
        }
        add(rule.scope === 'detachment' ? army : abilities, entry)
      }
    }
    return { key: row.key, name: row.name, unitKey: row.key, abilities: [...abilities.values()] }
  })
  return [{ key: 'army', name: 'Army rules', unitKey: null, abilities: [...army.values()] }, ...units]
}

/** Abilities active in this phase, per unit, and those with no phase at all. */
export function nowAndAlways(units: readonly CheatUnit[], phase: Phase, ownTurn: boolean) {
  const now = units.flatMap((unit) => {
    const abilities = unit.abilities.filter((ability) => ability.windows.some((window) => windowNow(window, phase, ownTurn)))
    return abilities.length ? [{ ...unit, abilities }] : []
  })
  const always = units.flatMap((unit) => {
    const abilities = unit.abilities.filter((ability) => !ability.windows.length)
    return abilities.length ? [{ ...unit, abilities }] : []
  })
  return { now, always }
}

/** Units of one name whose rows read the same, as one row with a count: "Immortals ×2". */
export function mergeSame(units: readonly CheatUnit[]): CheatUnit[] {
  const out: CheatUnit[] = []
  const signature = (unit: CheatUnit) =>
    JSON.stringify([unit.name, unit.abilities.map((ability) => [ability.key, ability.effects.map((effect) => effect.text)])])
  const seen = new Map<string, CheatUnit>()
  for (const unit of units) {
    const kept = seen.get(signature(unit))
    if (kept && kept.unitKey) {
      kept.count = (kept.count ?? 1) + 1
      continue
    }
    const copy = { ...unit, count: 1 }
    seen.set(signature(unit), copy)
    out.push(copy)
  }
  return out
}

/** Counts for the report: abilities by where their phase came from. */
export function tagCounts(units: readonly CheatUnit[]) {
  const counts = { reminder: 0, combat: 0, both: 0, none: 0 }
  for (const unit of units) for (const ability of unit.abilities) counts[ability.tagged] += 1
  return counts
}
