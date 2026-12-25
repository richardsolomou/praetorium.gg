import type { TurnScope } from './battle'
import { effectName } from './battleChoices'
import { PHASES, type Phase } from './battlePhases'
import { groupBy, uniqueBy } from './collections'
import { ACTIVATED_CONDITION, LEADING_CONDITION, UNSTATED_CONDITION } from './combatRuleCompiler'
import {
  type CombatRule,
  type CombatRuleChoice,
  type CombatRuleEffect,
  shownRuleChoices,
  STEALTH,
  woundsRemainingRange,
} from './combatRules'
import type { Datasheet } from './datasheet'
import { isWrittenInvulnerableSave } from './datasheetStructure'
import { type EnemyEffect, enemyEffectSlots, enemyEffectWords } from './enemyEffects'
import type { ReminderTiming } from './reminders'
import { routeSlug } from './slug'

/**
 * What a player should remember of each unit in the phase a battle is in. A phase comes from what VS Data records of an
 * ability, its alert timings and its combat effects; an effect is worded from its typed fields alone. An effect those
 * words can't hold whole shows as its ability's name, so a reminder never states half a rule, and an ability no phase is
 * recorded for is left to its datasheet.
 */
type Member = { selected: Datasheet; rules?: readonly CombatRule[] }
export type PhaseProjection = (Member & { companions: readonly Member[] }) | null | undefined
/** A unit as its army lists it. `pickIndex` is null for one whose datasheet can't be read. */
export type PhaseUnitRow = {
  key: string
  name: string
  pickIndex: number | null
  /** What a split unit's half has none of (`lostToOtherHalf`), by name. */
  lost?: readonly string[]
}

/** The rule a line opens: the datasheet that holds it, by which its summary is found, and the pick its unit is listed by. */
export type PhaseAbility = {
  name: string
  sheetId: string
  pickIndex: number
  abilityId?: string
  vsDataId?: string
  /** It is the army's own rule, as Waaagh! is, rather than a unit's or a Detachment's. */
  armyRule?: true
  /** What a player wrote of their custom unit's own ability, which no record summarises. */
  words?: string
}
/** `attack` and `defence` are what the unit gains, `penalty` what holds its own attacks back, and `ability` a name alone. */
export type PhaseLine = {
  role: 'attack' | 'defence' | 'penalty' | 'ability'
  text: string
  /** When it holds, where a few words say so. */
  condition?: string
  /** It holds only under a condition its rule's summary gives. */
  conditional?: true
  /** The one model of an Attached unit that gains it. */
  bearer?: string
  /** What the ability does to enemy units, put into words for its reader (`remindersOf`). */
  onEnemy?: readonly EnemyEffect[]
  /** It holds by itself in this phase, so it is nothing the player uses then. */
  holds?: true
  ability: PhaseAbility
}
/** `round` keeps it to the turn that opens the battle round, or the one that closes it. */
export type Slot = { phase: Phase | 'any'; turn: TurnScope; round?: true; firstRoundOnly?: true }
export type Placed = { slot: Slot; line: PhaseLine }
/**
 * Everything a unit does, by phase. `key` is null for the army's own rules, which come first. `untimed` are the abilities
 * no phase is recorded for, which a battle leaves to the datasheet and a whole list's phase sheet names (`phaseSheet`).
 */
export type PhaseUnit = { key: string | null; name: string; placed: readonly Placed[]; untimed: readonly PhaseAbility[] }

const FIGHT: Slot = { phase: 'fight', turn: 'either' }
const THEIR_SHOOTING: Slot = { phase: 'shooting', turn: 'opponent-turn' }
const EACH_COMMAND: Slot = { phase: 'command', turn: 'either' }

/** When a core ability acts. The core rules fix it, so VS Data records no timing for one. All but Fights First need every model in the unit to have it. */
const CORE_SLOTS: Record<string, { slot: Slot; role: PhaseLine['role'] }> = {
  'deep-strike': { slot: { phase: 'movement', turn: 'your-turn' }, role: 'ability' },
  'fights-first': { slot: FIGHT, role: 'ability' },
  // Both protect the unit by themselves, so neither is a reaction to remember.
  'lone-operative': { slot: THEIR_SHOOTING, role: 'defence' },
  stealth: { slot: THEIR_SHOOTING, role: 'defence' },
}

/** A timing as the phase a player looks for it in: a turn starts in its Command phase and ends in its End phase. */
export function timingSlots({ firstRoundOnly, ...timing }: ReminderTiming): Slot[] {
  return momentSlots(timing).map((slot) => (firstRoundOnly ? { ...slot, firstRoundOnly: true } : slot))
}
function momentSlots({ moment, phase, turn }: Omit<ReminderTiming, 'firstRoundOnly'>): Slot[] {
  if (moment === 'round-start') return [{ ...EACH_COMMAND, round: true }]
  if (moment === 'round-end') return [{ phase: 'end', turn: 'either', round: true }]
  if (moment === 'turn-start') return [{ phase: 'command', turn }]
  if (moment === 'turn-end') return [{ phase: 'end', turn }]
  return phase ? [{ phase, turn }] : []
}

/** Characteristics no attack reads, by the phase they count in: a Move in Movement, and Battle-shock and objectives in Command. */
const STAT_SLOTS: Partial<Record<NonNullable<CombatRuleEffect['unitStat']>['kind'], Slot>> = {
  movement: { phase: 'movement', turn: 'your-turn' },
  leadership: EACH_COMMAND,
  'objective-control': EACH_COMMAND,
}

const effectSlots = ({ role, phases, unitStat }: CombatRuleEffect): readonly Slot[] => {
  const stat = unitStat && STAT_SLOTS[unitStat.kind]
  if (stat) return [stat]
  return phases.map((phase) =>
    phase === 'melee' ? FIGHT : role === 'attacker' ? { phase: 'shooting', turn: 'your-turn' } : THEIR_SHOOTING,
  )
}

/** The attack's Strength against the target's Toughness, where an effect needs one; a line says no other such condition. */
const STRENGTH_CONDITION: Partial<Record<NonNullable<CombatRuleEffect['condition']>, string>> = {
  stronger: 'if S is above T',
  'not-stronger': 'if S is not above T',
}

const STAT_LABEL = { movement: 'Move', leadership: 'Leadership', 'objective-control': 'OC', toughness: 'T', wounds: 'W' } as const

/** "−4 OC", '+2" Move' or "OC 0". */
function statWords(stat: CombatRuleEffect['unitStat']) {
  if (!stat) return ''
  const unit = stat.kind === 'movement' ? '"' : ''
  return [
    stat.set === undefined ? '' : `${STAT_LABEL[stat.kind]} ${stat.set}${unit}`,
    stat.add ? `${stat.add < 0 ? '−' : '+'}${Math.abs(stat.add)}${unit} ${STAT_LABEL[stat.kind]}` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** What one effect gives in a few words, with the weapons and targets it is limited to, or nothing where they can't hold all of it. */
function effectWords({ options, ...effect }: CombatRuleEffect) {
  const { weapon, requiresWeaponKeyword, targetKeywords, feelNoPain, psychicFeelNoPain, mortalFeelNoPain, ...rest } = effect
  const { damageReduction, criticalHit, criticalWound, ability, excludedTargetKeywords, condition, unitStat, ...named } = rest
  // "+1 AP" on a defending unit is the attacker's AP made worse, which so few words would say the wrong way round.
  if (named.role === 'defender' && named.characteristic) return undefined
  const strength = condition && STRENGTH_CONDITION[condition]
  if (condition && !strength) return undefined
  const { cover, ...rolls } = options ?? {}
  const base = { ...named, ...(Object.keys(rolls).length ? { options: rolls } : {}) }
  const { role: _role, phases: _phases, bearerOnly: _bearerOnly, ...changes } = base
  const words = Object.keys(changes).length ? effectName(base) : ''
  if (words === undefined) return undefined
  const gains = [
    words,
    // Stealth is cover that [Ignores Cover] leaves in place (Core Rules 24.18), so its name says more than the cover does.
    cover && !(ability && STEALTH.test(ability)) ? 'Benefit of Cover' : '',
    criticalHit ? `Critical Hits on ${criticalHit}+` : '',
    criticalWound ? `Critical Wounds on ${criticalWound}+` : '',
    feelNoPain ? `Feel No Pain ${feelNoPain}+` : '',
    psychicFeelNoPain ? `Feel No Pain ${psychicFeelNoPain}+ against Psychic Attacks` : '',
    mortalFeelNoPain ? `Feel No Pain ${mortalFeelNoPain}+ against mortal wounds` : '',
    damageReduction ? `−${damageReduction} Damage taken` : '',
    statWords(unitStat),
    ability ?? '',
  ].filter(Boolean)
  const ofWeapon = weapon ? `${weapon[0]!.toUpperCase()}${weapon.slice(1)}` : ''
  const weapons = [ofWeapon, requiresWeaponKeyword ? `${requiresWeaponKeyword} weapons` : ''].filter(Boolean).join(', ')
  const targets = [
    targetKeywords?.length ? ` against ${targetKeywords.join(' or ')}` : '',
    excludedTargetKeywords?.length ? `, not vs ${excludedTargetKeywords.join(' or ')}` : '',
    strength ? ` ${strength}` : '',
  ].join('')
  return gains.length ? { gains, weapons, targets } : undefined
}

/** Effects that act together as one line, as "+1 S, −1 AP", or nothing where one of them can't be worded. */
function lineText(effects: readonly CombatRuleEffect[]) {
  const words = effects.map(effectWords)
  if (!words.every((each) => each !== undefined)) return undefined
  const limited = groupBy(words, ({ weapons, targets }) => JSON.stringify([weapons, targets]))
  return [...limited.values()]
    .map((same) => {
      const gains = [...new Set(same.flatMap((each) => each.gains))]
      const { weapons, targets } = same[0]!
      // A full re-roll already takes the 1s.
      const kept = gains.filter((gain) => !gains.includes(gain.replace(/ 1s$/, 's')) || !gain.endsWith(' 1s'))
      return `${weapons ? `${weapons}: ` : ''}${kept.join(', ')}${targets}`
    })
    .join('; ')
}

/** Whether an effect holds the unit's own attacks back, as a damaged model's −1 to Hit does. A worse AP is a higher one. */
function worsens({ role, options, characteristic, unitStat }: CombatRuleEffect) {
  // A lower Leadership is a better one.
  if (unitStat?.add) return unitStat.kind === 'leadership' ? unitStat.add > 0 : unitStat.add < 0
  if (role !== 'attacker') return false
  if ((options?.hitModifier ?? 0) < 0 || (options?.woundModifier ?? 0) < 0) return true
  const add = characteristic?.add
  return typeof add === 'number' && (characteristic?.kind === 'armour-penetration' ? add > 0 : add < 0)
}

/** The longest effect and condition a line still reads at a glance with. */
const TEXT_LENGTH = 90
const CONDITION_LENGTH = 48
/** Labels that say the player uses the ability, or that its summary gives the condition, rather than what the condition is. */
const UNSTATED = new Set([UNSTATED_CONDITION, ACTIVATED_CONDITION])

/** When a choice holds, from its label: nothing for one that always does, or for leading a unit where the unit is Attached. */
function conditionOf(
  { label, units, carries, selected }: CombatRuleChoice,
  attached: boolean,
): Pick<PhaseLine, 'condition' | 'conditional'> {
  const stated = label.split(' · ').filter((part) => part !== 'Active')
  // Beside whom it needs leading by, that a unit is led says nothing more.
  const led = attached || stated.some((part) => part.startsWith('Led by '))
  const parts = stated.filter((part) => part !== LEADING_CONDITION || !led)
  // Only some units or models have it, which the ability's summary says.
  if (units || carries || selected) return { conditional: true }
  if (!parts.length) return {}
  const condition = parts.join(', ')
  // VS Data names some options only by their place, as "Option 1", which says nothing without the rule.
  if (parts.some((part) => UNSTATED.has(part) || /^Option \d+$/.test(part)) || condition.length > CONDITION_LENGTH)
    return { conditional: true }
  return { condition }
}

/** Stealth's own rule states only the cover it gives, where a rule granting Stealth names it. */
const namedStealth = (effect: CombatRuleEffect): CombatRuleEffect => (effect.options?.cover ? { ...effect, ability: 'Stealth' } : effect)

/** A rule with more readings than this is a menu, as Orders are, which is named rather than listed. */
const MOST_CHOICES = 3

/** What a rule does, by the phase it does it in. A `menu` is named in each phase a pick from it reaches. */
function ruleLines(
  rule: CombatRule,
  ability: PhaseAbility,
  attached: boolean,
  bearer: string | undefined,
): { lines: Placed[]; menu?: true } {
  // As a datasheet shows it, with what changes no roll, as Assault, and any save the datasheet already prints.
  const { appliedDefences: _printed, ...whole } = rule
  const choices = shownRuleChoices(whole).map((choice) =>
    STEALTH.test(rule.name) ? { ...choice, effects: choice.effects.map(namedStealth) } : choice,
  )
  const effects = choices.flatMap((choice) => choice.effects)
  const name = effects.flatMap(effectSlots).map((slot): Placed => ({ slot, line: { role: 'ability', text: ability.name, ability } }))
  if (rule.reading?.picks || choices.length > MOST_CHOICES) return { lines: name, menu: true }
  const lines: Placed[] = []
  for (const choice of choices) {
    const when = conditionOf(choice, attached)
    // Effects that act together read as one line, as "+1 S, −1 AP".
    const together = groupBy(choice.effects, (effect) =>
      JSON.stringify([effect.role, worsens(effect), effectSlots(effect), effect.bearerOnly]),
    )
    for (const group of together.values()) {
      const text = lineText(group)
      if (!text || text.length > TEXT_LENGTH) return { lines: name }
      const [first] = group
      const gains = bearer && (rule.scope === 'unit' || first!.bearerOnly) ? { bearer } : {}
      const role = worsens(first!) ? 'penalty' : first!.role === 'attacker' ? 'attack' : 'defence'
      const line: PhaseLine = {
        role,
        text,
        // An option named for what it gives, as Lethal Hits, holds only once the player picks it.
        ...(when.condition?.toLowerCase() === text.toLowerCase() ? { conditional: true as const } : when),
        ...gains,
        ability,
      }
      for (const slot of effectSlots(first!)) lines.push({ slot, line })
    }
  }
  return { lines }
}

const sameSlot = (left: Slot, right: Slot) =>
  left.phase === right.phase && (left.turn === right.turn || left.turn === 'either' || right.turn === 'either')

const WHOLE_UNIT = new Set(Object.keys(CORE_SLOTS).filter((slug) => slug !== 'fights-first'))
/** A core ability without the value it takes, as Scouts 6" does. */
const coreSlug = (name: string) => routeSlug(name.replace(/\s+\d.*$/, ''))

/**
 * When an ability holds, where a rule grants it for a time alone, as while an option is chosen. A core ability every model
 * needs holds for the unit only while it holds for each member, however another has it.
 */
function grantedWhen(ability: Datasheet['abilities'][number], members: readonly Member[]) {
  const core = ability.kind === 'core' ? coreSlug(ability.name) : ''
  if (!WHOLE_UNIT.has(core)) return ability.condition
  const needed = members.flatMap(({ selected }) => {
    const held = selected.abilities.filter((other) => coreSlug(other.name) === core).map(({ condition }) => condition)
    return held.every((condition) => condition !== undefined) ? [held.join(' or ')] : []
  })
  return [...new Set(needed)].join(' and ') || undefined
}

/** An ability's own words: what its rule does, and its name in each other phase it is used in, as one picked before it acts. */
function abilityLines(
  ability: Datasheet['abilities'][number],
  subject: PhaseAbility,
  rules: readonly ReturnType<typeof ruleLines>[],
  members: readonly Member[],
): Placed[] {
  const core = ability.kind === 'core' ? coreSlug(ability.name) : ''
  const whole = members.every(({ selected }) => selected.abilities.some((other) => coreSlug(other.name) === core))
  // One only some of an Attached unit's models have does nothing for the unit, so it is left out.
  if (WHOLE_UNIT.has(core) && !whole) return []
  const timed = (ability.reminder?.timings ?? []).flatMap(timingSlots)
  // An effect names no turn for its melee attacks, so one timed to a player's own Fight phases acts in those.
  const fights = timed.filter((slot) => slot.phase === 'fight')
  const owned = fights.length > 0 && fights.every((slot) => slot.turn !== 'either')
  // A menu is picked from at its own time, not in each phase a pick reaches.
  const effects = rules.flatMap(({ lines, menu }) => (menu && timed.length ? [] : lines))
  const condition = grantedWhen(ability, members)
  const does = effects
    .flatMap((placed) => (owned && placed.slot.phase === 'fight' ? fights.map((slot) => ({ ...placed, slot })) : [placed]))
    .map(({ slot, line }) => ({ slot, line: condition && !line.condition && !line.conditional ? { ...line, condition } : line }))
  const always = CORE_SLOTS[core]
  const used = [...(always ? [always.slot] : []), ...timed].filter((slot) => !does.some((placed) => sameSlot(placed.slot, slot)))
  const when = condition ? { condition } : {}
  const { enemyEffects = [] } = ability
  // What it does to enemy units counts in phases of theirs too, long after the player used it.
  // An effect line of its own says nothing of them, so the ability is named beside it.
  const felt = uniqueBy(enemyEffects.flatMap(enemyEffectSlots), (slot) => JSON.stringify(slot)).filter(
    (slot) => !used.some((placed) => sameSlot(placed, slot)),
  )
  // A Leadership test its words name is the whole of its condition.
  const unsaid = enemyEffects.some((effect) => effect.conditional && !('unlessTest' in effect && effect.unlessTest))
  const enemies = enemyEffects.length ? { onEnemy: enemyEffects, ...(unsaid && !condition ? { conditional: true as const } : {}) } : {}
  const named = (slot: Slot): Placed => ({
    slot,
    line: { role: always?.role ?? 'ability', text: subject.name, ...when, ...enemies, ability: subject },
  })
  return [...does, ...used.map(named), ...felt.map(named).map(({ slot, line }): Placed => ({ slot, line: { ...line, holds: true } }))]
}

const saysSame = (one: Placed, other: Placed) =>
  sameSlot(one.slot, other.slot) && one.line.role === other.line.role && one.line.text === other.line.text

/** Whether a line gives the whole unit, whatever else holds, what another line does whenever that one acts. */
const alwaysGives = ({ slot, line }: Placed, other: Placed) =>
  !line.condition &&
  !line.conditional &&
  !line.bearer &&
  !slot.round &&
  !slot.firstRoundOnly &&
  (slot.turn === 'either' || slot.turn === other.slot.turn) &&
  saysSame({ slot, line }, other)

/** A name without the use limit the datasheet prints after it, as "Finest Hour (Once per battle, per unit)". */
const shortName = (name: string) => name.replace(/\s*\(once per [^)]*\)$/i, '')
/** A granted ability's name without the star the catalogue marks a condition with, which its line gives in words. */
const unstarred = ({ name, condition }: Datasheet['abilities'][number]) => (condition ? name.replace(/\*$/, '') : name)
const RULE_SCOPES = new Set<CombatRule['scope']>(['unit', 'attached', 'detachment'])
const ofArmy = (kind: string) => kind === 'faction' || kind === 'detachment'

/** Core abilities the list itself answers, by who is attached to whom, or that `CORE_SLOTS` places for a unit whose every model has them. */
const SETTLED_CORE = new Set(['leader', 'support', ...Object.keys(CORE_SLOTS)])
/**
 * Whether an ability with no phase says nothing more to a player reading the list: one the list or the datasheet's own
 * figures already state, or a chip granted under a condition, whose granting rule is listed itself.
 */
const settledBefore = ({ kind, name, condition }: Datasheet['abilities'][number]) =>
  (kind === 'core' && (SETTLED_CORE.has(coreSlug(name)) || Boolean(condition) || name.endsWith('*'))) ||
  routeSlug(name) === 'transport' ||
  isPrintedState(name)
/** A datasheet's damaged profile or its invulnerable save written out, which are figures rather than something to do. */
export const isPrintedState = (name: string) => /\bwounds remaining\b/i.test(name) || isWrittenInvulnerableSave(name)

/**
 * Everything an army does, by phase: its own rules once, then each unit in `rows` order. `projections` answer the rows that
 * have a `pickIndex`, in order, as `combatantDatasheets` does.
 */
export function phaseUnits(rows: readonly PhaseUnitRow[], projections: readonly PhaseProjection[] = []): PhaseUnit[] {
  let read = 0
  const army: Placed[] = []
  const armyUntimed: PhaseAbility[] = []
  // An army rule can also reach a unit whose datasheet doesn't print it, as an Order does, and stays the army's there.
  const armyRules = new Set(
    projections.flatMap((projection) =>
      (projection ? [projection, ...projection.companions] : []).flatMap(({ selected }) =>
        selected.abilities.flatMap((ability) => (ofArmy(ability.kind) ? [routeSlug(ability.name)] : [])),
      ),
    ),
  )
  const units = rows.flatMap(({ key, name, pickIndex, lost = [] }): PhaseUnit[] => {
    if (pickIndex === null) return []
    const projection = projections[read++]
    if (!projection) return []
    const own: Placed[] = []
    /** Each core ability's lines, with the rules that grant it, by name. */
    const ofCore = new Map<Placed, readonly string[]>()
    const untimed: PhaseAbility[] = []
    const attached = projection.companions.length > 0
    // An Attached unit can hold one rule on several members, as a leader's: it shows once, by the first to hold it.
    const shown = new Set<string>()
    const members = [projection, ...projection.companions]
    const gone = new Set(lost.map(routeSlug))
    for (const member of members) {
      const bearer = member === projection ? undefined : member.selected.name
      const holds = (held: string) => member !== projection || !gone.has(routeSlug(held))
      const rules = (member.rules ?? []).filter((rule) => RULE_SCOPES.has(rule.scope) && holds(rule.name))
      const subject = (named: string, ids: Omit<PhaseAbility, 'name' | 'sheetId' | 'pickIndex'>): PhaseAbility => ({
        name: shortName(named),
        sheetId: member.selected.id,
        pickIndex,
        ...ids,
      })
      const matched = new Set<CombatRule>()
      for (const ability of [...member.selected.abilities, ...(member.selected.enhancements ?? [])]) {
        const slug = routeSlug(ability.name)
        if (ability.weaponRule || !holds(ability.name)) continue
        const ownRules = rules.filter((rule) => (rule.vsDataId && rule.vsDataId === ability.vsDataId) || routeSlug(rule.name) === slug)
        for (const rule of ownRules) matched.add(rule)
        // One can be granted twice, each for its own time, or for good by one rule alone. `grantedWhen` reads every copy of
        // one the whole unit needs.
        const ofItsOwn = ability.kind === 'core' && !WHOLE_UNIT.has(coreSlug(ability.name))
        const once = ofItsOwn && ability.condition ? `${slug}:${ability.condition}` : slug
        if (shown.has(once)) continue
        shown.add(once)
        const vsDataId = ability.vsDataId ?? (ability.condition ? ability.grantRecord : undefined)
        const of = subject(unstarred(ability), {
          ...(ability.kind === 'core' || ability.kind === 'faction' ? {} : { abilityId: ability.id }),
          ...(vsDataId ? { vsDataId } : {}),
          ...(ability.kind === 'faction' ? { armyRule: true as const } : {}),
        })
        const placed = abilityLines(
          ability,
          of,
          ownRules.map((rule) => ruleLines(rule, of, attached, bearer)),
          members,
        )
        ;(ofArmy(ability.kind) ? army : own).push(...placed)
        if (ability.kind === 'core') for (const each of placed) ofCore.set(each, ability.source?.split(', ') ?? [])
        if (!placed.length && !settledBefore(ability)) (ofArmy(ability.kind) ? armyUntimed : untimed).push(of)
      }
      // Rules the unit holds that none of its abilities names, as a Detachment's or its leader's.
      for (const rule of rules) {
        const slug = routeSlug(rule.name)
        if (matched.has(rule) || shown.has(slug)) continue
        const vsDataId = rule.summaryVsDataId ?? rule.vsDataId
        const of = subject(rule.name, { ...(vsDataId ? { vsDataId } : {}), ...(rule.customAbility ? { words: rule.description } : {}) })
        const { lines, menu } = ruleLines(rule, of, attached, bearer)
        // The army's own row already names a menu its units are given picks from.
        if (menu && armyRules.has(slug)) continue
        if (lines.length) shown.add(slug)
        // A player's own ability is on no datasheet, so it is named here where its grants place it in no phase.
        else if (rule.customAbility) untimed.push(of)
        ;(rule.scope === 'detachment' || armyRules.has(slug) ? army : own).push(...lines)
      }
    }
    // A core ability another of the unit's rules grants, as Braziers of Judgement does Stealth, is said by that rule alone.
    const granting = own.filter((placed) => !ofCore.has(placed))
    const said = own.filter((placed) => {
      const grantedBy = ofCore.get(placed)
      return (
        !grantedBy ||
        !granting.some((other) => alwaysGives(other, placed) || (saysSame(other, placed) && grantedBy.includes(other.line.ability.name)))
      )
    })
    return [{ key, name, placed: said, untimed }]
  })
  return [{ key: null, name: 'Army rules', placed: army, untimed: armyUntimed }, ...units]
}

/**
 * What to remember of one ability now, with each condition it holds under, none where it always does, and what it does to
 * enemy units, as its reader says it.
 */
export type Reminder = { line: PhaseLine; conditions: readonly string[]; note?: string }
export type UnitReminders = { name: string; count: number; reminders: readonly Reminder[] }
/** The round and phase a battle is in, whether the army's player has the turn, and whether the round opens or closes in it (`roundReminderMoment`). */
type Moment = { round: number; phase: Phase; ownTurn: boolean; roundEdge: boolean }

const inRound = ({ firstRoundOnly }: Slot, now: Moment) => !firstRoundOnly || now.round === 1

const actsNow = (slot: Slot, now: Moment) => {
  const { phase, turn, round } = slot
  return (
    inRound(slot, now) &&
    (!round || now.roundEdge) &&
    (phase === now.phase || phase === 'any') &&
    (turn === 'either' || (turn === 'your-turn') === now.ownTurn)
  )
}

/** Common conditions as a player says them. */
const CONDITION_WORDS: Record<string, string> = {
  'Target within range of an objective marker': 'target on an objective',
  'On an objective': 'on an objective',
  'Charged this turn': 'if it charged',
  'Target is the closest eligible target': 'closest target',
  'This unit is below starting strength': 'below starting strength',
  'Remained stationary': 'if it stood still',
  'The attacking unit is more than 12" away': 'from over 12" away',
}
/** One condition in the middle of a line. One that opens with a name, as "Devastator Doctrine", keeps its capitals. */
const partWords = (condition: string) =>
  CONDITION_WORDS[condition] ??
  (/^\S+ [A-Z]/.test(condition) || /^[A-Z]{2}/.test(condition) ? condition : `${condition[0]!.toLowerCase()}${condition.slice(1)}`)
const conditionWords = (condition: string) => condition.split(', ').map(partWords).join(', ')

const ROLE_ORDER: Record<PhaseLine['role'], number> = { attack: 0, defence: 1, penalty: 2, ability: 3 }

/** Words that limit what is around them, as "Bolt rifle: Assault, Lethal Hits" or "Re-roll Hits, Re-roll Wounds against MONSTER". */
const LIMITED = /[:;]| against |, not vs | if S is /

/** What the battle knows of a unit that decides what is worth remembering. */
export type UnitStanding = {
  /** What its one model has left. */
  woundsLeft?: number
  /** Whether it waits in Deep Strike or strategic reserves. */
  inReserve: boolean
  /** Whether another unit is embarked in it. */
  carries: boolean
}
/** The battle an army's reminders are read in. */
export type Reading = Moment & {
  /** Whether the reader plays the army, rather than facing it. */
  own: boolean
  standing: ReadonlyMap<string, UnitStanding>
  /** The abilities whose CP the battle brings up at its moment itself. */
  prompted: ReadonlySet<string>
}

/** Whether a line that only names an ability is worth the reader's attention now. An effect always is. */
function worthNaming({ slot, line }: Placed, reading: Reading, standing: UnitStanding | undefined) {
  if (line.role !== 'ability') return true
  if (reading.prompted.has(line.ability.name)) return false
  // Facing an army, a player needs all it can do in their own turn and in a fight, but of what it does in its own turn only
  // the army rule it opens with.
  if (!reading.own)
    return !reading.ownTurn || slot.phase === 'fight' || Boolean(line.ability.armyRule && slot.phase === 'command' && reading.ownTurn)
  if (/^Deep Strike$/i.test(line.text)) return standing?.inReserve === true
  if (/^Firing Deck/i.test(line.text)) return standing?.carries !== false
  return true
}

function remindersOf(unit: PhaseUnit, now: Reading): Reminder[] {
  const standing = unit.key === null ? undefined : now.standing.get(unit.key)
  return remindersIn(
    unit.placed.filter((placed) => actsNow(placed.slot, now) && worthNaming(placed, now, standing)).map(({ line }) => line),
    standing?.woundsLeft,
  ).map((reminder) => (reminder.line.onEnemy ? { ...reminder, note: enemyEffectWords(reminder.line.onEnemy, now) } : reminder))
}

/** Lines read together, each once with every condition it holds under. */
export function remindersIn(lines: readonly PhaseLine[], woundsLeft?: number): Reminder[] {
  const found = new Map<string, { line: PhaseLine; conditions: Set<string>; always: boolean }>()
  for (const line of lines) {
    const range = line.bearer ? null : woundsRemainingRange(line.condition ?? '')
    const damaged = range && woundsLeft !== undefined
    if (damaged && (woundsLeft < range.min || woundsLeft > range.max)) continue
    // Two abilities that do the same stay apart, as each has its own rule to read.
    const key = JSON.stringify([line.role, line.text, line.bearer, line.ability.name])
    const kept = found.get(key) ?? { line, conditions: new Set<string>(), always: false }
    if (damaged) kept.conditions.add('while damaged')
    else if (line.condition) kept.conditions.add(conditionWords(line.condition))
    else if (line.conditional) kept.conditions.add('check rule')
    else kept.always = true
    found.set(key, kept)
  }
  // What an ability always gives is not said again beside what it adds under a condition.
  const given = new Set(
    [...found.values()].flatMap(({ line, always }) =>
      always ? [line.text, ...line.text.split('; ')].map((text) => `${line.ability.name}:${text}`) : [],
    ),
  )
  return [...found.values()]
    .flatMap(({ line, conditions, always }): Reminder[] => {
      if (always) return [{ line, conditions: [] }]
      // A weapon or a target reaches all of the part it limits, so a line of such parts loses only whole ones.
      const joint = LIMITED.test(line.text) ? '; ' : ', '
      const added = line.text.split(joint).filter((part) => !given.has(`${line.ability.name}:${part}`))
      return added.length ? [{ line: { ...line, text: added.join(joint) }, conditions: [...conditions] }] : []
    })
    .toSorted((left, right) => ROLE_ORDER[left.line.role] - ROLE_ORDER[right.line.role])
}

/** Each unit with something to remember now, units that read the same sharing an entry. */
export function phaseReminders(units: readonly PhaseUnit[], now: Reading): UnitReminders[] {
  const entries = units.flatMap((unit) => {
    const reminders = remindersOf(unit, now)
    return reminders.length ? [{ name: unit.name, reminders }] : []
  })
  return [
    ...groupBy(entries, ({ name, reminders }) =>
      JSON.stringify([name, reminders.map(({ line, conditions }) => [line.role, line.text, line.bearer, line.ability.name, conditions])]),
    ).values(),
  ].map((same) => ({ ...same[0]!, count: same.length }))
}

export type Reaction = Reminder & { phase: Phase | 'any'; units: readonly string[] }

/** The abilities an army uses in the other player's turn, never those that hold by themselves, that are still to come: all of them as its own turn ends, and what is left within that turn. */
export function reactionsToCome(units: readonly PhaseUnit[], now: Moment): Reaction[] {
  if (now.ownTurn && now.phase !== 'end') return []
  const found = new Map<string, Reminder & { phase: Phase | 'any'; units: Set<string> }>()
  for (const { name, placed } of units) {
    const toCome = placed.filter(
      ({ slot, line }) =>
        slot.turn === 'opponent-turn' &&
        line.role === 'ability' &&
        !line.holds &&
        inRound(slot, now) &&
        (now.ownTurn || (slot.phase !== 'any' && PHASES.indexOf(slot.phase) > PHASES.indexOf(now.phase))),
    )
    for (const [phase, same] of groupBy(toCome, ({ slot }) => slot.phase))
      for (const { line, conditions } of remindersIn(same.map((each) => each.line))) {
        const key = JSON.stringify([phase, line.text, conditions])
        const kept = found.get(key) ?? { line, conditions, phase, units: new Set<string>() }
        kept.units.add(name)
        found.set(key, kept)
      }
  }
  const order = ({ phase }: { phase: Phase | 'any' }) => (phase === 'any' ? -1 : PHASES.indexOf(phase))
  return [...found.values()].map((each) => ({ ...each, units: [...each.units] })).toSorted((left, right) => order(left) - order(right))
}
