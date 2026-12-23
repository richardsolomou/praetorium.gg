import type { TurnScope } from './battle'
import { effectName } from './battleChoices'
import type { Phase } from './battlePhases'
import { groupBy } from './collections'
import { ACTIVATED_CONDITION, LEADING_CONDITION, UNSTATED_CONDITION } from './combatRuleCompiler'
import { type CombatRule, type CombatRuleChoice, type CombatRuleEffect, shownRuleChoices } from './combatRules'
import type { Datasheet } from './datasheet'
import type { ReminderTiming } from './reminders'
import { routeSlug } from './slug'

/**
 * What each unit of an army does in each phase. A phase comes from what VS Data records of an ability, its alert timings
 * and its combat effects; an effect is worded from its typed fields alone. An effect those words can't hold whole shows
 * as its ability's name, and an ability no phase is recorded for goes under Other, so the sheet never states half a rule.
 */
type Member = { selected: Datasheet; rules?: readonly CombatRule[] }
export type CheatSheetProjection = (Member & { companions: readonly Member[] }) | null | undefined
/** A unit as its army lists it. `pickIndex` is null for one whose datasheet can't be read. */
export type CheatSheetUnitRow = { key: string; name: string; pickIndex: number | null }

/** The rule a chip opens: the datasheet that holds it, by which its summary is found, and the pick its unit is listed by. */
export type CheatSheetAbility = { name: string; sheetId: string; pickIndex: number; abilityId?: string; vsDataId?: string }
/** `attack` and `defence` are what the unit gains, `penalty` what holds its own attacks back, and `ability` a name alone. */
export type CheatSheetLine = {
  role: 'attack' | 'defence' | 'penalty' | 'ability'
  text: string
  /** When it holds, where a few words say so. */
  condition?: string
  /** It holds only under a condition its rule's summary gives. */
  conditional?: true
  /** The one model of an Attached unit that gains it. */
  bearer?: string
  ability: CheatSheetAbility
}
type SlotPhase = Phase | 'deploy' | 'any' | 'other'
type Slot = { phase: SlotPhase; turn: TurnScope }
export type CheatSheetRow = { key: string; label: string; slots: readonly Slot[]; lines: readonly CheatSheetLine[] }
/** `key` is null for the army's own rules, which head the sheet. */
export type CheatSheetUnit = { key: string | null; name: string; count: number; rows: readonly CheatSheetRow[] }

const DEPLOY: Slot = { phase: 'deploy', turn: 'either' }
const OTHER: Slot = { phase: 'other', turn: 'either' }
const FIGHT: Slot = { phase: 'fight', turn: 'either' }
const THEIR_SHOOTING: Slot = { phase: 'shooting', turn: 'opponent-turn' }

/** When a core ability acts. The core rules fix it, so VS Data records no timing for one. All but Fights First need every model in the unit to have it. */
const CORE_SLOTS: Record<string, readonly Slot[]> = {
  'deep-strike': [DEPLOY, { phase: 'movement', turn: 'your-turn' }],
  infiltrators: [DEPLOY],
  scouts: [DEPLOY],
  'fights-first': [FIGHT],
  'lone-operative': [THEIR_SHOOTING],
  stealth: [THEIR_SHOOTING],
}
/** Abilities that only matter while a list is built or are read off the unit itself. */
const LIST_ONLY = new Set(['leader', 'support', 'transport', 'supreme-commander', 'unit-composition'])

const PHASE_ORDER: readonly SlotPhase[] = ['deploy', 'any', 'command', 'movement', 'shooting', 'charge', 'fight', 'end', 'other']
const TURN_ORDER: readonly TurnScope[] = ['your-turn', 'either', 'opponent-turn']
const PHASE_LABEL: Record<SlotPhase, string> = {
  deploy: 'Deploy',
  any: 'Any phase',
  command: 'Command',
  movement: 'Move',
  shooting: 'Shoot',
  charge: 'Charge',
  fight: 'Fight',
  end: 'End',
  other: 'Other',
}

/** Rows that are nobody's turn. */
const TURNLESS = new Set<SlotPhase>(['deploy', 'other'])

/** A timing as the phase a player looks for it in: a turn starts in its Command phase and ends in its End phase. */
function timingSlot({ moment, phase, turn }: ReminderTiming): Slot {
  if (moment === 'round-start') return { phase: 'command', turn: 'either' }
  if (moment === 'round-end') return { phase: 'end', turn: 'either' }
  if (moment === 'turn-start') return { phase: 'command', turn }
  if (moment === 'turn-end') return { phase: 'end', turn }
  return { phase: phase ?? 'other', turn }
}

/** Characteristics no attack reads, by the phase a player looks for them in: a Move in Movement, and the rest at any time. */
const STAT_SLOTS: Partial<Record<NonNullable<CombatRuleEffect['unitStat']>['kind'], Slot>> = {
  movement: { phase: 'movement', turn: 'your-turn' },
  leadership: OTHER,
  'objective-control': OTHER,
}

const effectSlots = ({ role, phases, unitStat }: CombatRuleEffect): readonly Slot[] => {
  const stat = unitStat && STAT_SLOTS[unitStat.kind]
  if (stat) return [stat]
  return phases.map((phase) =>
    phase === 'melee' ? FIGHT : role === 'attacker' ? { phase: 'shooting', turn: 'your-turn' } : THEIR_SHOOTING,
  )
}

/** The attack's Strength against the target's Toughness, where an effect needs one; a chip says no other such condition. */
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

/** What one effect gives in a chip's few words, with the weapons and targets it is limited to, or nothing where they can't hold all of it. */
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
    cover ? 'Benefit of Cover' : '',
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
    excludedTargetKeywords?.length ? ` except against ${excludedTargetKeywords.join(' or ')}` : '',
    strength ? ` ${strength}` : '',
  ].join('')
  return gains.length ? { gains, weapons, targets } : undefined
}

/** Effects that act together as one chip, as "+1 S, −1 AP", or nothing where one of them can't be worded. */
function chipText(effects: readonly CombatRuleEffect[]) {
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

/** The longest effect and condition a chip still reads at a glance with. */
const TEXT_LENGTH = 90
const CONDITION_LENGTH = 48
/** Labels that say the player uses the ability, or that its summary gives the condition, rather than what the condition is. */
const UNSTATED = new Set([UNSTATED_CONDITION, ACTIVATED_CONDITION])

/** When a choice holds, from its label: nothing for one that always does, or for leading a unit where the unit is Attached. */
function conditionOf(
  { label, units, carries, selected }: CombatRuleChoice,
  attached: boolean,
): Pick<CheatSheetLine, 'condition' | 'conditional'> {
  const parts = label.split(' · ').filter((part) => part !== 'Active' && !(attached && part === LEADING_CONDITION))
  // Only some units or models have it, which the ability's summary says.
  if (units || carries || selected) return { conditional: true }
  if (!parts.length) return {}
  const condition = parts.join(', ')
  if (parts.some((part) => UNSTATED.has(part)) || condition.length > CONDITION_LENGTH) return { conditional: true }
  return { condition }
}

type Placed = { slot: Slot; line: CheatSheetLine }

/** A rule with more readings than this is a menu, as Orders are: the sheet names it when the player picks, not in each phase a pick reaches. */
const MOST_CHOICES = 3
const isMenu = (rule: CombatRule, choices = shownRuleChoices(rule)) => Boolean(rule.reading?.picks) || choices.length > MOST_CHOICES

/** What a rule does, by the phase it does it in. */
function ruleLines(rule: CombatRule, ability: CheatSheetAbility, attached: boolean, bearer: string | undefined): Placed[] {
  // As a datasheet shows it, with what changes no roll, as Assault, and any save the datasheet already prints.
  const { appliedDefences: _printed, ...whole } = rule
  const choices = shownRuleChoices(whole)
  const effects = choices.flatMap((choice) => choice.effects)
  const name = effects.flatMap(effectSlots).map((slot): Placed => ({ slot, line: { role: 'ability', text: ability.name, ability } }))
  if (isMenu(rule, choices)) return []
  const lines: Placed[] = []
  for (const choice of choices) {
    const when = conditionOf(choice, attached)
    // Effects that act together read as one chip, as "+1 S, −1 AP".
    const together = groupBy(choice.effects, (effect) =>
      JSON.stringify([effect.role, worsens(effect), effectSlots(effect), effect.bearerOnly]),
    )
    for (const group of together.values()) {
      const text = chipText(group)
      if (!text || text.length > TEXT_LENGTH) return name
      const [first] = group
      const gains = bearer && (rule.scope === 'unit' || first!.bearerOnly) ? { bearer } : {}
      const role = worsens(first!) ? 'penalty' : first!.role === 'attacker' ? 'attack' : 'defence'
      const line: CheatSheetLine = {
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
  return lines
}

const sameSlot = (left: Slot, right: Slot) =>
  left.phase === right.phase && (left.turn === right.turn || left.turn === 'either' || right.turn === 'either')

const WHOLE_UNIT = new Set(Object.keys(CORE_SLOTS).filter((slug) => slug !== 'fights-first'))
/** A core ability without the value it takes, as Scouts 6" does. */
const coreSlug = (name: string) => routeSlug(name.replace(/\s+\d.*$/, ''))

/** An ability's own words: what its rule does, and its name in each other phase it is used in, as one picked before it acts. */
function abilityLines(
  ability: Datasheet['abilities'][number],
  subject: CheatSheetAbility,
  effects: readonly Placed[],
  members: readonly Member[],
): Placed[] {
  const core = ability.kind === 'core' ? coreSlug(ability.name) : ''
  const whole = members.every(({ selected }) => selected.abilities.some((other) => coreSlug(other.name) === core))
  // One only some of an Attached unit's models have does nothing for the unit, so the sheet leaves it out.
  if (WHOLE_UNIT.has(core) && !whole) return []
  const timed = (ability.reminder?.timings ?? []).map(timingSlot)
  // An effect names no turn for its melee attacks, so one timed to a player's own Fight phases acts in those.
  const fights = timed.filter((slot) => slot.phase === 'fight')
  const owned = fights.length > 0 && fights.every((slot) => slot.turn !== 'either')
  const does = effects.flatMap((placed) =>
    owned && placed.slot.phase === 'fight' ? fights.map((slot) => ({ ...placed, slot })) : [placed],
  )
  const used = [...(CORE_SLOTS[core] ?? []), ...timed].filter((slot) => !does.some((placed) => sameSlot(placed.slot, slot)))
  const slots = used.length || does.length ? used : [OTHER]
  return [...does, ...slots.map((slot): Placed => ({ slot, line: { role: 'ability', text: subject.name, ability: subject } }))]
}

/** A name without the use limit the datasheet prints after it, as "Finest Hour (Once per battle, per unit)". */
const shortName = (name: string) => name.replace(/\s*\(once per [^)]*\)$/i, '')
const ROLE_ORDER: Record<CheatSheetLine['role'], number> = { attack: 0, defence: 1, penalty: 2, ability: 3 }
/** What tells two chips apart, for a list to key them by: two abilities that do the same keep a chip each, as each has its own summary. */
export const cheatSheetLineKey = ({ role, text, condition, conditional, bearer, ability }: CheatSheetLine) =>
  JSON.stringify([role, text, condition, conditional, bearer, ability.name])

/** "Shoot & Fight", "Their Shoot", or "Each Command" for one acting in both players' Command phases. */
function rowLabel(slots: readonly Slot[]) {
  const phases = groupBy(slots, (slot) => slot.phase)
  return [...phases]
    .map(([phase, same]) => {
      const theirs = same.some(({ turn }) => turn === 'opponent-turn')
      // An ability of one player's Fight phase says whose; most act in both, which goes without saying.
      if (phase === 'fight') {
        const [first, ...others] = same
        if (others.length || first!.turn === 'either') return PHASE_LABEL.fight
        return `${first!.turn === 'your-turn' ? 'Your' : 'Their'} ${PHASE_LABEL.fight}`
      }
      const both = !TURNLESS.has(phase) && (same.length > 1 || same[0]!.turn === 'either')
      if (phase === 'any') return both ? PHASE_LABEL.any : theirs ? 'Their turn' : 'Your turn'
      return `${both ? 'Each ' : theirs ? 'Their ' : ''}${PHASE_LABEL[phase]}`
    })
    .join(' & ')
}

/** Lines by phase in the order they are played, the player's own turn first, phases that read the same sharing a row. */
function rowsOf(placed: readonly Placed[]): CheatSheetRow[] {
  const cells = new Map<string, { slot: Slot; lines: Map<string, CheatSheetLine> }>()
  for (const { slot, line } of placed) {
    const turn = TURNLESS.has(slot.phase) ? 'either' : slot.turn
    const key = `${slot.phase}:${turn}`
    const cell = cells.get(key) ?? { slot: { phase: slot.phase, turn }, lines: new Map<string, CheatSheetLine>() }
    if (!cell.lines.has(cheatSheetLineKey(line))) cell.lines.set(cheatSheetLineKey(line), line)
    cells.set(key, cell)
  }
  const order = ({ phase, turn }: Slot) => PHASE_ORDER.indexOf(phase) * TURN_ORDER.length + TURN_ORDER.indexOf(turn)
  const ordered = [...cells.values()].toSorted((left, right) => order(left.slot) - order(right.slot))
  return [...groupBy(ordered, ({ lines }) => [...lines.keys()].toSorted().join()).values()].map((same) => {
    const slots = same.map(({ slot }) => slot)
    return {
      key: slots.map(({ phase, turn }) => `${phase}:${turn}`).join(),
      label: rowLabel(slots),
      slots,
      lines: [...same[0]!.lines.values()].toSorted((left, right) => ROLE_ORDER[left.role] - ROLE_ORDER[right.role]),
    }
  })
}

/** Whether a row acts in the phase a battle is in. `ownTurn` is whether the army's player has the turn. */
export const cheatSheetRowNow = (row: CheatSheetRow, phase: Phase, ownTurn: boolean) =>
  row.slots.some(
    (slot) => (slot.phase === phase || slot.phase === 'any') && (slot.turn === 'either' || (slot.turn === 'your-turn') === ownTurn),
  )

const RULE_SCOPES = new Set<CombatRule['scope']>(['unit', 'attached', 'detachment'])
const ofArmy = (kind: string) => kind === 'faction' || kind === 'detachment'

/**
 * The sheet of an army: its own rules once, then a card for each unit in `rows` order, identical units sharing one.
 * `projections` answer the rows that have a `pickIndex`, in order, as `combatantDatasheets` does.
 */
export function cheatSheet(rows: readonly CheatSheetUnitRow[], projections: readonly CheatSheetProjection[] = []): CheatSheetUnit[] {
  let read = 0
  const army: Placed[] = []
  // An army rule can also reach a unit whose datasheet doesn't print it, as an Order does, and stays the army's there.
  const armyRules = new Set(
    projections.flatMap((projection) =>
      (projection ? [projection, ...projection.companions] : []).flatMap(({ selected }) =>
        selected.abilities.flatMap((ability) => (ofArmy(ability.kind) ? [routeSlug(ability.name)] : [])),
      ),
    ),
  )
  const units = rows.flatMap(({ key, name, pickIndex }): CheatSheetUnit[] => {
    if (pickIndex === null) return []
    const projection = projections[read++]
    if (!projection) return []
    const own: Placed[] = []
    const attached = projection.companions.length > 0
    // An Attached unit's sheet can hold one rule on several members, as a leader's: it shows once, by the first to hold it.
    const shown = new Set<string>()
    const members = [projection, ...projection.companions]
    for (const member of members) {
      const bearer = member === projection ? undefined : member.selected.name
      const rules = (member.rules ?? []).filter((rule) => RULE_SCOPES.has(rule.scope))
      const subject = (named: string, ids: Pick<CheatSheetAbility, 'abilityId' | 'vsDataId'>): CheatSheetAbility => ({
        name: shortName(named),
        sheetId: member.selected.id,
        pickIndex,
        ...ids,
      })
      const matched = new Set<CombatRule>()
      for (const ability of [...member.selected.abilities, ...(member.selected.enhancements ?? [])]) {
        const slug = routeSlug(ability.name)
        if (ability.weaponRule || LIST_ONLY.has(slug)) continue
        const ownRules = rules.filter((rule) => (rule.vsDataId && rule.vsDataId === ability.vsDataId) || routeSlug(rule.name) === slug)
        for (const rule of ownRules) matched.add(rule)
        if (shown.has(slug)) continue
        shown.add(slug)
        const of = subject(ability.name, {
          ...(ability.kind === 'core' || ability.kind === 'faction' ? {} : { abilityId: ability.id }),
          ...(ability.vsDataId ? { vsDataId: ability.vsDataId } : {}),
        })
        const placed = abilityLines(
          ability,
          of,
          ownRules.flatMap((rule) => ruleLines(rule, of, attached, bearer)),
          members,
        )
        ;(ofArmy(ability.kind) ? army : own).push(...placed)
      }
      // Rules the unit holds that none of its abilities names, as a Detachment's or its leader's.
      for (const rule of rules) {
        const slug = routeSlug(rule.name)
        if (matched.has(rule) || shown.has(slug)) continue
        const vsDataId = rule.summaryVsDataId ?? rule.vsDataId
        const of = subject(rule.name, vsDataId ? { vsDataId } : {})
        const lines = ruleLines(rule, of, attached, bearer)
        // No ability names a Detachment's menu, so it has no timing: Other names it, unless the army's own row does.
        const unnamed = !lines.length && isMenu(rule) && !armyRules.has(slug)
        const placed: Placed[] = unnamed ? [{ slot: OTHER, line: { role: 'ability', text: of.name, ability: of } }] : lines
        if (placed.length) shown.add(slug)
        ;(rule.scope === 'detachment' || armyRules.has(slug) ? army : own).push(...placed)
      }
    }
    return own.length ? [{ key, name, count: 1, rows: rowsOf(own) }] : []
  })
  const alike = groupBy(units, (unit) => JSON.stringify([unit.name, unit.rows.map((row) => [row.key, row.lines.map(cheatSheetLineKey)])]))
  return [
    ...(army.length ? [{ key: null, name: 'Army rules', count: 1, rows: rowsOf(army) }] : []),
    ...[...alike.values()].map((same) => ({ ...same[0]!, count: same.length })),
  ]
}
