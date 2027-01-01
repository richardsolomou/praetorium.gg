import type { TurnScope } from './battle'
import { effectName } from './battleChoices'
import { PHASES, type Phase } from './battlePhases'
import { type ChoiceRule, combatChoiceRule, sameChoiceRule } from './choiceRule'
import { groupBy, uniqueBy } from './collections'
import { choiceConditions } from './combatRuleText'
import {
  type CombatRule,
  type CombatRuleChoice,
  type CombatRuleEffect,
  damageStateOf,
  shownRuleChoices,
  givesStealth,
  STEALTH,
  type WoundsRemaining,
} from './combatRules'
import type { Datasheet } from './datasheet'
import { isWrittenInvulnerableSave } from './datasheetStructure'
import { type EnemyEffect, enemyEffectSlots, enemyEffectWords } from './enemyEffects'
import type { ReminderTiming } from './reminders'
import { routeSlug } from './slug'

/**
 * An ability's phase comes from its VS Data timings and combat effects; an effect too long for a few words shows as its ability's name,
 * so a reminder never states half a rule, and an ability with no phase is left to its datasheet.
 */
type Member = { selected: Datasheet; rules?: readonly CombatRule[] }
export type PhaseProjection = (Member & { companions: readonly Member[] }) | null | undefined
/** `pickIndex` is null for a unit whose datasheet can't be read. */
export type PhaseUnitRow = {
  key: string
  name: string
  pickIndex: number | null
  /** What a split unit's half has none of (`lostToOtherHalf`). */
  lost?: readonly string[]
}

/** What a line opens: the datasheet its summary is found on, and the pick its unit is listed by. */
export type PhaseAbility = {
  name: string
  sheetId: string
  pickIndex: number
  abilityId?: string
  /** Scoped identity for a grant whose summary belongs to another record. */
  grantLocalId?: string
  /** Null for a known record that has no core identity, absent for an older or unlinked ability. */
  phaseCore?: string | null
  vsDataId?: string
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
  /** The wounds that `condition` holds under alone, as a Damaged ability's, which the battle's wounds decide. */
  woundsRemaining?: WoundsRemaining
  /** It holds only under a condition its rule's summary gives. */
  conditional?: true
  /** The one model of an Attached unit that gains it. */
  bearer?: string
  /** Put into words for its reader by `remindersOf`. */
  onEnemy?: readonly EnemyEffect[]
  /** It holds by itself in this phase, so it is nothing the player uses. */
  holds?: true
  ability: PhaseAbility
}
/** `round` keeps it to the turn that opens the battle round, or the one that closes it. */
export type Slot = { phase: Phase | 'any'; turn: TurnScope; round?: true; firstRoundOnly?: true }
export type Placed = { slot: Slot; line: PhaseLine }
/**
 * `key` is null for the army's own rules, which come first; `untimed` abilities have no recorded phase, so only a list's phase sheet
 * names them.
 */
export type PhaseUnit = { key: string | null; name: string; placed: readonly Placed[]; untimed: readonly PhaseAbility[] }

const FIGHT: Slot = { phase: 'fight', turn: 'either' }
const THEIR_SHOOTING: Slot = { phase: 'shooting', turn: 'opponent-turn' }
const EACH_COMMAND: Slot = { phase: 'command', turn: 'either' }

/** Fixed by the core rules, so VS Data records no timing; all but Fights First need every model in the unit to have it. */
const CORE_SLOTS: Record<string, { slot: Slot; role: PhaseLine['role'] }> = {
  'deep-strike': { slot: { phase: 'movement', turn: 'your-turn' }, role: 'ability' },
  'fights-first': { slot: FIGHT, role: 'ability' },
  // Both protect the unit by themselves, so neither is a reaction to remember.
  'lone-operative': { slot: THEIR_SHOOTING, role: 'defence' },
  stealth: { slot: THEIR_SHOOTING, role: 'defence' },
}

/** A turn starts in its Command phase and ends in its End phase. */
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

/** Characteristics no attack reads, by the phase they count in. */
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

/** A line says no other Strength or Toughness condition. */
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

/** Undefined where a few words can't hold all of it. `ruleLines` already names Stealth where `coverFrom` does. */
function effectWords({ options, coverFrom: _coverFrom, lasts: _lasts, ...effect }: CombatRuleEffect) {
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

/** Undefined where any effect can't be worded. */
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

/** A worse AP is a higher one. */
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
/** Empty for one that always holds, or for leading a unit where the unit is Attached. */
function conditionOf(choice: CombatRuleChoice, attached: boolean): Pick<PhaseLine, 'condition' | 'conditional'> {
  if (choice.units || choice.carries || choice.selected) return { conditional: true }
  const stated = choiceConditions(choice).filter((part) => part.kind !== 'active')
  // VS Data can leave the identity of a particular leader in a stated condition.
  const led = attached || stated.some((part) => part.kind === 'stated' && part.label?.startsWith('Led by '))
  const parts = stated.filter((part) => part.kind !== 'leading' || !led)
  if (!parts.length) return {}
  const condition = parts.map((part) => part.label).join(', ')
  if (
    parts.some(
      (part) =>
        !part.label || part.kind === 'activated' || ((part.kind === 'option' || !choice.conditionParts) && /^Option \d+$/.test(part.label)),
    ) ||
    condition.length > CONDITION_LENGTH
  )
    return { conditional: true }
  return { condition }
}

/** A rule with more readings than this is a menu, as Orders are, which is named rather than listed. */
const MOST_CHOICES = 3

/** A `menu` is named in each phase a pick from it reaches. */
function ruleLines(
  rule: CombatRule,
  ability: PhaseAbility,
  attached: boolean,
  bearer: string | undefined,
): { lines: Placed[]; menu?: true } {
  // As a datasheet shows it, with what changes no roll, as Assault, and any save the datasheet already prints.
  const { appliedDefences: _printed, ...whole } = rule
  // Stealth's own rule states only the cover it gives, where a rule granting Stealth names it.
  const choices = shownRuleChoices(whole).map((choice) => ({
    ...choice,
    effects: choice.effects.map((effect) => (givesStealth(effect, rule) ? { ...effect, ability: 'Stealth' } : effect)),
  }))
  const effects = choices.flatMap((choice) => choice.effects)
  const name = effects.flatMap(effectSlots).map((slot): Placed => ({ slot, line: { role: 'ability', text: ability.name, ability } }))
  if (rule.reading?.picks || choices.length > MOST_CHOICES) return { lines: name, menu: true }
  const lines: Placed[] = []
  for (const choice of choices) {
    const when = conditionOf(choice, attached)
    const damaged = when.condition ? damageStateOf(choice) : null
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
        ...(damaged ? { woundsRemaining: damaged } : {}),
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
/** Without the value it takes, as Scouts 6" does. */
const legacyCoreSlug = (name: string) => routeSlug(name.replace(/\s+\d.*$/, ''))

function typedCore({ core, id, kind, vsDataId, grantLocalId }: Datasheet['abilities'][number]): string | null | undefined {
  if (grantLocalId || core?.models) return null
  if (core) return core.ability
  if (id.startsWith('core-ability:')) return id.slice('core-ability:'.length)
  if (vsDataId?.startsWith('core.')) return vsDataId.slice('core.'.length)
  // Some releases give a unit's copy of a core rule its own record without a core link.
  return vsDataId && kind !== 'core' ? null : undefined
}

const coreOf = (ability: Datasheet['abilities'][number]) => {
  const identity = typedCore(ability)
  return identity === undefined ? legacyCoreSlug(ability.name) : (identity ?? '')
}

/** A core ability every model needs holds for the unit only while it holds for each member, however another has it. */
function grantedWhen(ability: Datasheet['abilities'][number], members: readonly Member[]) {
  const core = ability.kind === 'core' ? coreOf(ability) : ''
  if (!WHOLE_UNIT.has(core)) return ability.condition
  const needed = members.flatMap(({ selected }) => {
    const held = selected.abilities.filter((other) => coreOf(other) === core).map(({ condition }) => condition)
    return held.every((condition) => condition !== undefined) ? [held.join(' or ')] : []
  })
  return [...new Set(needed)].join(' and ') || undefined
}

/** What its rule does, and its name in each other phase it is used in, as one picked before it acts. */
function abilityLines(
  ability: Datasheet['abilities'][number],
  subject: PhaseAbility,
  rules: readonly ReturnType<typeof ruleLines>[],
  members: readonly Member[],
): Placed[] {
  const core = ability.kind === 'core' ? coreOf(ability) : ''
  const whole = members.every(({ selected }) => selected.abilities.some((other) => coreOf(other) === core))
  // One only some of an Attached unit's models have does nothing for the unit.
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
  // What it does to enemy units counts in phases of theirs too, and no effect line says so, so the ability is named beside it.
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

/** Whether a line gives the whole unit, unconditionally, what the other does whenever that one acts. */
const alwaysGives = ({ slot, line }: Placed, other: Placed) =>
  !line.condition &&
  !line.conditional &&
  !line.bearer &&
  !slot.round &&
  !slot.firstRoundOnly &&
  (slot.turn === 'either' || slot.turn === other.slot.turn) &&
  saysSame({ slot, line }, other)

/** Without the use limit the datasheet prints after it, as "Finest Hour (Once per battle, per unit)". */
const shortName = (name: string) => name.replace(/\s*\(once per [^)]*\)$/i, '')
/** Without the star the catalogue marks a condition with, which its line gives in words. */
const unstarred = ({ name, condition }: Datasheet['abilities'][number]) => (condition ? name.replace(/\*$/, '') : name)
const RULE_SCOPES = new Set<CombatRule['scope']>(['unit', 'attached', 'detachment'])
const ofArmy = (kind: string) => kind === 'faction' || kind === 'detachment'

/** Core abilities the list itself answers, by who is attached to whom, or that `CORE_SLOTS` places. */
const SETTLED_CORE = new Set(['leader', 'support', ...Object.keys(CORE_SLOTS)])
/**
 * An ability with no phase that the list or datasheet already states, or a chip granted under a condition, whose granting rule is listed
 * itself.
 */
const legacyTransportRow = (ability: Datasheet['abilities'][number]) => routeSlug(ability.name) === 'transport'

const settledBefore = (ability: Datasheet['abilities'][number], capacity: Datasheet['capacityAbility']) =>
  (ability.kind === 'core' && (SETTLED_CORE.has(coreOf(ability)) || Boolean(ability.condition) || ability.name.endsWith('*'))) ||
  (capacity ? capacity.only && ability.vsDataId === capacity.id : legacyTransportRow(ability)) ||
  typedCore(ability) === 'damaged' ||
  isPrintedState(ability.name)
/** Figures rather than something to do. */
export const isPrintedState = (name: string) => /\bwounds remaining\b/i.test(name) || isWrittenInvulnerableSave(name)

/** `projections` answer the rows that have a `pickIndex`, in order, as `combatantDatasheets` does. */
export function phaseUnits(rows: readonly PhaseUnitRow[], projections: readonly PhaseProjection[] = []): PhaseUnit[] {
  let read = 0
  const army: Placed[] = []
  const armyUntimed: PhaseAbility[] = []
  // An army rule can reach a unit whose datasheet doesn't print it, as an Order does, and stays the army's there.
  const armyRules = projections.flatMap((projection) =>
    (projection ? [projection, ...projection.companions] : []).flatMap(({ selected }) =>
      selected.abilities.flatMap((ability) => (ofArmy(ability.kind) ? [combatChoiceRule(ability)] : [])),
    ),
  )
  const units = rows.flatMap(({ key, name, pickIndex, lost = [] }): PhaseUnit[] => {
    if (pickIndex === null) return []
    const projection = projections[read++]
    if (!projection) return []
    const own: Placed[] = []
    /** Each core ability's lines, with the names of the rules that grant it. */
    const ofCore = new Map<Placed, readonly string[]>()
    const untimed: PhaseAbility[] = []
    const attached = projection.companions.length > 0
    // An Attached unit can hold one rule on several members: it shows once, by the first to hold it.
    const shown: { identity: ChoiceRule; condition?: string }[] = []
    const hasShown = (identity: ChoiceRule, condition?: string) =>
      shown.some((each) => each.condition === condition && sameChoiceRule(each.identity, identity, routeSlug))
    const members = [projection, ...projection.companions]
    const abilitiesOf = ({ selected }: Member) => [...selected.abilities, ...(selected.enhancements ?? [])]
    const hasNamesake = ({ rule, ruleRecord }: ChoiceRule) =>
      ruleRecord &&
      members.some((member) =>
        abilitiesOf(member).some((ability) => {
          const other = combatChoiceRule(ability)
          return other.ruleRecord && other.ruleRecord !== ruleRecord && routeSlug(other.rule) === routeSlug(rule)
        }),
      )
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
      for (const ability of abilitiesOf(member)) {
        if (ability.weaponRule || !holds(ability.name)) continue
        const local = ability.grantLocalId
        const identity = local ? { rule: local, ruleRecord: local } : combatChoiceRule(ability)
        const ownRules = local ? [] : rules.filter((rule) => sameChoiceRule(combatChoiceRule(rule), identity, routeSlug))
        for (const rule of ownRules) matched.add(rule)
        // One can be granted twice, each for its own time; `grantedWhen` reads every copy of one the whole unit needs.
        const ofItsOwn = ability.kind === 'core' && !WHOLE_UNIT.has(coreOf(ability))
        const condition = ofItsOwn ? ability.condition : undefined
        if (hasShown(identity, condition)) continue
        shown.push({ identity, condition })
        const vsDataId = ability.vsDataId ?? (local ? ability.grantStatedIn : ability.condition ? ability.grantRecord : undefined)
        const core = typedCore(ability)
        const of = subject(unstarred(ability), {
          ...(local ? { grantLocalId: local } : {}),
          ...(core !== undefined ? { phaseCore: core } : {}),
          ...(ability.kind === 'core' || ability.kind === 'faction' ? {} : { abilityId: ability.id }),
          ...(vsDataId ? { vsDataId } : {}),
          ...(ability.kind === 'faction' ? { armyRule: true as const } : {}),
        })
        const placed = abilityLines(
          ability,
          of,
          ownRules.map((rule) => {
            // The active combat record can give a different bracket from a unit's printed one.
            if (rule.name !== ability.name && shownRuleChoices(rule).some((choice) => damageStateOf(choice)))
              return ruleLines(rule, subject(rule.name, { vsDataId }), attached, bearer)
            // A namesake's lines belong to its own datasheet even when its effect reaches the whole attached unit.
            const shared =
              bearer &&
              hasNamesake(identity) &&
              members.some(
                (other) =>
                  other !== member &&
                  other.rules?.some((copy) => copy.scope === 'attached' && combatChoiceRule(copy).ruleRecord === identity.ruleRecord),
              )
            return ruleLines(shared ? { ...rule, scope: 'attached' } : rule, of, attached, bearer)
          }),
          members,
        )
        ;(ofArmy(ability.kind) ? army : own).push(...placed)
        if (ability.kind === 'core') for (const each of placed) ofCore.set(each, ability.source?.split(', ') ?? [])
        if (!placed.length && !settledBefore(ability, member.selected.capacityAbility))
          (ofArmy(ability.kind) ? armyUntimed : untimed).push(of)
      }
      // Rules none of its abilities names, as a Detachment's or its leader's.
      for (const rule of rules) {
        const identity = combatChoiceRule(rule)
        if (matched.has(rule) || hasShown(identity)) continue
        // A copy on a different member can read the effects, but the original can open its own datasheet.
        if (
          rule.scope === 'attached' &&
          hasNamesake(identity) &&
          members.some(
            (other) =>
              other !== member &&
              abilitiesOf(other).some((ability) => !ability.weaponRule && combatChoiceRule(ability).ruleRecord === identity.ruleRecord),
          )
        )
          continue
        const vsDataId = rule.summaryVsDataId ?? rule.vsDataId
        const of = subject(rule.name, { ...(vsDataId ? { vsDataId } : {}), ...(rule.customAbility ? { words: rule.description } : {}) })
        const { lines, menu } = ruleLines(rule, of, attached, bearer)
        // The army's own row already names a menu its units are given picks from.
        const armyRule = armyRules.some((each) => sameChoiceRule(each, identity, routeSlug))
        if (menu && armyRule) continue
        if (lines.length) shown.push({ identity })
        // A player's own ability is on no datasheet, so it is named here where its grants place it in no phase.
        else if (rule.customAbility) untimed.push(of)
        ;(rule.scope === 'detachment' || armyRule ? army : own).push(...lines)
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

/** `conditions` is empty where it always holds. */
export type Reminder = { line: PhaseLine; conditions: readonly string[]; note?: string }
export type UnitReminders = { name: string; count: number; reminders: readonly Reminder[] }
/** `roundEdge` marks a phase that opens or closes the round (`roundReminderMoment`). */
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

const CONDITION_WORDS: Record<string, string> = {
  'Target within range of an objective marker': 'target on an objective',
  'On an objective': 'on an objective',
  'Charged this turn': 'if it charged',
  'Target is the closest eligible target': 'closest target',
  'This unit is below starting strength': 'below starting strength',
  'Remained stationary': 'if it stood still',
  'The attacking unit is more than 12" away': 'from over 12" away',
}
/** One that opens with a name, as "Devastator Doctrine", keeps its capitals. */
const partWords = (condition: string) =>
  CONDITION_WORDS[condition] ??
  (/^\S+ [A-Z]/.test(condition) || /^[A-Z]{2}/.test(condition) ? condition : `${condition[0]!.toLowerCase()}${condition.slice(1)}`)
const conditionWords = (condition: string) => condition.split(', ').map(partWords).join(', ')

const ROLE_ORDER: Record<PhaseLine['role'], number> = { attack: 0, defence: 1, penalty: 2, ability: 3 }

/** Words that limit what is around them, as "Bolt rifle: Assault, Lethal Hits" or "Re-roll Hits, Re-roll Wounds against MONSTER". */
const LIMITED = /[:;]| against |, not vs | if S is /

export type UnitStanding = {
  /** Set only for a unit of one model. */
  woundsLeft?: number
  inReserve: boolean
  carries: boolean
}
export type Reading = Moment & {
  /** Rather than facing it. */
  own: boolean
  standing: ReadonlyMap<string, UnitStanding>
  /** The abilities whose CP the battle brings up at its moment itself. */
  prompted: ReadonlySet<string>
}

/** An effect is always worth it; a line that only names an ability may not be. */
function worthNaming({ slot, line }: Placed, reading: Reading, standing: UnitStanding | undefined) {
  if (line.role !== 'ability') return true
  if (reading.prompted.has(line.ability.name)) return false
  // Facing an army, a player needs all it can do in their own turn and in a fight, but of its own turn only the army rule it opens with.
  if (!reading.own)
    return !reading.ownTurn || slot.phase === 'fight' || Boolean(line.ability.armyRule && slot.phase === 'command' && reading.ownTurn)
  const core = line.ability.phaseCore
  if (core === 'deep-strike' || (core === undefined && /^Deep Strike$/i.test(line.text))) return standing?.inReserve === true
  if (core === 'firing-deck' || (core === undefined && /^Firing Deck/i.test(line.text))) return standing?.carries !== false
  return true
}

function remindersOf(unit: PhaseUnit, now: Reading): Reminder[] {
  const standing = unit.key === null ? undefined : now.standing.get(unit.key)
  return remindersIn(
    unit.placed.filter((placed) => actsNow(placed.slot, now) && worthNaming(placed, now, standing)).map(({ line }) => line),
    standing?.woundsLeft,
  ).map((reminder) => (reminder.line.onEnemy ? { ...reminder, note: enemyEffectWords(reminder.line.onEnemy, now) } : reminder))
}

/** Each line once, with every condition it holds under. */
export function remindersIn(lines: readonly PhaseLine[], woundsLeft?: number): Reminder[] {
  const found = new Map<string, { line: PhaseLine; conditions: Set<string>; always: boolean }>()
  for (const line of lines) {
    const range = line.bearer ? null : line.woundsRemaining
    const damaged = range && woundsLeft !== undefined
    if (damaged && (woundsLeft < range.min || woundsLeft > range.max)) continue
    // Two abilities that do the same stay apart, as each has its own rule to read.
    const key = JSON.stringify([line.role, line.text, line.bearer, phaseAbilityKey(line.ability)])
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
      always ? [line.text, ...line.text.split('; ')].map((text) => `${phaseAbilityKey(line.ability)}:${text}`) : [],
    ),
  )
  return [...found.values()]
    .flatMap(({ line, conditions, always }): Reminder[] => {
      if (always) return [{ line, conditions: [] }]
      // A weapon or a target reaches all of the part it limits, so a line of such parts loses only whole ones.
      const joint = LIMITED.test(line.text) ? '; ' : ', '
      const added = line.text.split(joint).filter((part) => !given.has(`${phaseAbilityKey(line.ability)}:${part}`))
      return added.length ? [{ line: { ...line, text: added.join(joint) }, conditions: [...conditions] }] : []
    })
    .toSorted((left, right) => ROLE_ORDER[left.line.role] - ROLE_ORDER[right.line.role])
}

export const phaseAbilityKey = ({ name, vsDataId, grantLocalId }: Pick<PhaseAbility, 'name' | 'vsDataId' | 'grantLocalId'>) =>
  grantLocalId ?? vsDataId ?? name

/** Units that read the same share an entry. */
export function phaseReminders(units: readonly PhaseUnit[], now: Reading): UnitReminders[] {
  const entries = units.flatMap((unit) => {
    const reminders = remindersOf(unit, now)
    return reminders.length ? [{ name: unit.name, reminders }] : []
  })
  return [
    ...groupBy(entries, ({ name, reminders }) =>
      JSON.stringify([
        name,
        reminders.map(({ line, conditions }) => [line.role, line.text, line.bearer, phaseAbilityKey(line.ability), conditions]),
      ]),
    ).values(),
  ].map((same) => ({ ...same[0]!, count: same.length }))
}

export type Reaction = Reminder & { phase: Phase | 'any'; units: readonly string[] }

/** Never those that hold by themselves: all of them as its own turn ends, then what is left within the other player's turn. */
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
        const key = JSON.stringify([phase, line.text, conditions, phaseAbilityKey(line.ability)])
        const kept = found.get(key) ?? { line, conditions, phase, units: new Set<string>() }
        kept.units.add(name)
        found.set(key, kept)
      }
  }
  const order = ({ phase }: { phase: Phase | 'any' }) => (phase === 'any' ? -1 : PHASES.indexOf(phase))
  return [...found.values()].map((each) => ({ ...each, units: [...each.units] })).toSorted((left, right) => order(left) - order(right))
}
