import { groupBy } from './collections'
import { capitalised } from './text'
import { z } from 'zod'
import { menuOptionSchema } from './choiceOption'
import type { Phase, StratagemWindow, TurnScope } from './battle'
import type { ReservesMove, Stratagem } from './battleStratagems'
import type { TextFacts } from './textFacts'
// From the phases module, not the fold's, so the fold can read `reminderDue` without a cycle at load.
import { BATTLE_ROUNDS, TURN_SCOPES } from './battlePhases'
import { routeSlug } from './slug'

const REMINDER_MOMENTS = ['phase-start', 'phase-end', 'turn-start', 'turn-end', 'round-start', 'round-end'] as const
export const REMINDER_PHASES = ['command', 'movement', 'shooting', 'charge', 'fight'] as const
export const ROSTER_REMINDERS_MAX = 200
export const ABILITY_REMINDERS_MAX = 200
export const REMINDER_TIMINGS_MAX = 10
export const REMINDER_ABILITY_MAX_LENGTH = 80
const REMINDER_DESCRIPTION_MAX_LENGTH = 10_000
const UPGRADE_MARK = /\s*\(upgrade\)\s*$/i

export type ReminderMoment = (typeof REMINDER_MOMENTS)[number]
export type ReminderPhase = (typeof REMINDER_PHASES)[number] | 'any'

export const reminderTimingSchema = z
  .discriminatedUnion('moment', [
    z.object({
      moment: z.enum([REMINDER_MOMENTS[0], REMINDER_MOMENTS[1]]),
      phase: z.enum([...REMINDER_PHASES, 'any']),
      turn: z.enum(TURN_SCOPES),
    }),
    z.object({
      moment: z.enum([REMINDER_MOMENTS[2], REMINDER_MOMENTS[3]]),
      phase: z.null(),
      turn: z.enum(TURN_SCOPES),
    }),
    z.object({
      moment: z.enum([REMINDER_MOMENTS[4], REMINDER_MOMENTS[5]]),
      phase: z.null(),
      turn: z.literal('either'),
    }),
  ])
  .and(z.object({ firstRoundOnly: z.boolean().optional(), fromRound: z.int().min(1).max(BATTLE_ROUNDS).optional() }))
export type ReminderTiming = z.infer<typeof reminderTimingSchema>
export type ReminderSuggestion = { timings: ReminderTiming[]; whileDestroyed?: true }

const reserveReminder = z.object({
  timings: z.array(reminderTimingSchema).min(1).max(REMINDER_TIMINGS_MAX),
  units: z.array(z.number().int().min(0)).max(ROSTER_REMINDERS_MAX).optional(),
})

export const rosterReminderSchema = z.object({
  key: z.string().min(1).max(240),
  ability: z.string().min(1).max(REMINDER_ABILITY_MAX_LENGTH),
  description: z.string().max(REMINDER_DESCRIPTION_MAX_LENGTH),
  unit: z.object({ index: z.number().int().min(0).max(99), name: z.string().min(1).max(REMINDER_ABILITY_MAX_LENGTH) }).optional(),
  whileDestroyed: z.boolean().optional(),
  timings: z.array(reminderTimingSchema).min(1).max(REMINDER_TIMINGS_MAX),
  /**
   * The VS Data ability record whose summary a fielded alert reads (`fieldedReminders`); absent on alerts fielded before it, and dropped
   * by an older reader, both of which read the words.
   */
  vsDataId: z.string().min(1).max(240).optional(),
  requiresUnitOption: menuOptionSchema.optional(),
  unitOptionMayRepeat: z.literal(true).optional(),
  /**
   * When the rule can put units into Strategic Reserves (`reserveTimings`). `units` are the places in the list of the units it names, or
   * an army rule is printed on; without it the rule reaches its own `unit`, or where it names none, any unit its summary allows.
   */
  toReserves: reserveReminder.optional(),
  fromReserves: reserveReminder.optional(),
})
export type RosterReminder = z.infer<typeof rosterReminderSchema>

export const reminderOptionCondition = ({ requiresUnitOption }: RosterReminder) =>
  requiresUnitOption ? `If the unit picked ${requiresUnitOption.label}` : undefined

/** Follows the ability wherever the player fields it; a battle freezes it per unit through `fieldedReminders`. */
export const abilityReminderSchema = rosterReminderSchema.omit({
  unit: true,
  vsDataId: true,
  requiresUnitOption: true,
  unitOptionMayRepeat: true,
  toReserves: true,
  fromReserves: true,
})
export type AbilityReminder = z.infer<typeof abilityReminderSchema>

export type ReminderSubject = {
  id?: string
  kind: string
  name: string
  description?: string | null
  /** What its text suggests, recorded where the text is a token. */
  reminder?: ReminderSuggestion
  /** The IDs of copies a shown sheet merged into this one, whose saved alerts stay its own (`subjectReminder`). */
  mergedIds?: readonly string[]
  /** The alert keys of granted chips a shown sheet dropped as repeats of this one, whose saved alerts stay its own too. */
  mergedKeys?: readonly string[]
}

/** Army and detachment rules apply to the whole army, so one alert covers every unit that shows them. */
export function armyReminder(ability: ReminderSubject): boolean {
  return ability.kind === 'faction' || ability.kind === 'detachment'
}

/** Core and faction rules go by name, since each datasheet links them under its own id. */
export function reminderKey(ability: ReminderSubject): string {
  const abilityKey =
    ability.kind === 'faction' || ability.kind === 'core' ? routeSlug(ability.name) : (ability.id ?? routeSlug(ability.name))
  return `${ability.kind}:${abilityKey}`
}

const reminderKind = (key: string) => key.slice(0, key.indexOf(':'))

export const armyReminderKey = (key: string) => armyReminder({ kind: reminderKind(key), name: '' })

/**
 * A unit's key, every ability's alert keys in a row, its own first, and how many each has; an answer without the counts, as an earlier
 * release's, has one key an ability.
 */
export type ShownAbilities = readonly [unit: number, keys: readonly string[], counts?: readonly number[]]

function keysByAbility([, keys, counts = keys.map(() => 1)]: ShownAbilities) {
  let from = 0
  return counts.map((count) => keys.slice(from, (from += count)))
}

type ChosenOption = {
  kind?: 'enhancement' | 'upgrade'
  chosen: string
  options?: readonly { id: string; mergedIds?: readonly string[] }[]
}
type FixedEnhancement = { id: string; mergedIds?: readonly string[] }

/**
 * One alert per unit holding each unit ability, and one per army rule fielded; one in `warlordRules` alerts as the Warlord's unit, so it
 * stops once that is destroyed. A frozen record never changes an alert's saved key, or dismissals would be lost.
 */
export function fieldedReminders(
  settings: readonly AbilityReminder[],
  roster: {
    detachmentIds: readonly string[]
    units: readonly { key: number; name: string; choices: readonly ChosenOption[]; fixedEnhancements?: readonly FixedEnhancement[] }[]
  },
  shown: readonly ShownAbilities[],
  warlordRules: ReadonlyMap<string, number> = new Map(),
  detachmentRecords: ReadonlyMap<string, string> = new Map(),
  unitRecords: ReadonlyMap<number, ReadonlyMap<string, string>> = new Map(),
): RosterReminder[] {
  const sheets = new Map(shown.map((sheet) => [sheet[0], keysByAbility(sheet)]))
  // The first saved of the keys an ability answers to, so an alert set again since the ability's ID changed fires alone.
  const units = roster.units.map((unit) => {
    const held = new Map<string, string>()
    for (const keys of [...(sheets.get(unit.key) ?? []), ...chosenReminderAbilities(unit.choices, unit.fixedEnhancements)]) {
      const shownAs = keys.find((key) => savedAbilityReminder(settings, key))
      const saved = shownAs && savedAbilityReminder(settings, shownAs)
      if (saved && !held.has(saved.key)) held.set(saved.key, shownAs)
    }
    return { ...unit, held }
  })
  const recorded = (vsDataId: string | undefined) => (vsDataId ? { vsDataId } : {})
  return remindersForDetachments(settings, roster.detachmentIds)
    .flatMap((setting): RosterReminder[] => {
      const holders = units.flatMap((unit) => {
        const shownAs = unit.held.get(setting.key)
        return shownAs ? [{ ...unit, record: unitRecords.get(unit.key)?.get(shownAs) }] : []
      })
      const kind = reminderKind(setting.key)
      const warlord = kind === 'faction' ? holders.find((unit) => unit.key === warlordRules.get(setting.key)) : undefined
      if (warlord)
        return [
          {
            ...setting,
            key: `${setting.key}:${warlord.key}`,
            unit: { index: warlord.key, name: warlord.name },
            ...recorded(warlord.record),
          },
        ]
      if (kind === 'detachment') return [{ ...setting, key: `${setting.key}:army`, ...recorded(detachmentRecords.get(setting.key)) }]
      if (kind === 'faction' && holders.length)
        return [{ ...setting, key: `${setting.key}:army`, ...recorded(holders.find((unit) => unit.record)?.record) }]
      if (kind === 'faction') return []
      return holders.map((unit) => ({
        ...setting,
        key: `${setting.key}:${unit.key}`,
        unit: { index: unit.key, name: unit.name },
        ...recorded(unit.record),
      }))
    })
    .slice(0, ROSTER_REMINDERS_MAX)
}

export const ABILITY_REMINDERS_FULL = `You can keep up to ${ABILITY_REMINDERS_MAX} ability alerts. Remove one first.`

/** Changing an alert the player holds never counts against the limit. */
export const abilityReminderFits = (settings: readonly { key: string }[], key: string) =>
  settings.length < ABILITY_REMINDERS_MAX || settings.some((setting) => setting.key === key)

/**
 * Without the value its name prints, as `core:feel-no-pain`, since VS Data's typed values can rename a core ability and an alert saved
 * under the old value still means that rule.
 */
const coreRuleKey = (key: string) => key.replace(/(?:-(?:\d*d\d+|\d+))+$/, '')
const sameCoreRule = (saved: string, shown: string) =>
  reminderKind(saved) === 'core' && reminderKind(shown) === 'core' && coreRuleKey(saved) === coreRuleKey(shown)

/** The one set for the key, else one for the same core rule under another value. */
export const savedAbilityReminder = <Setting extends { key: string }>(settings: readonly Setting[], key: string) =>
  settings.find((setting) => setting.key === key) ?? settings.find((setting) => sameCoreRule(setting.key, key))

/**
 * Its own (`savedAbilityReminder`), else one saved on a copy the sheet merged into it or a granted chip it dropped as a repeat, each of
 * which keeps its key and still fires.
 */
export const subjectReminder = <Setting extends { key: string }>(settings: readonly Setting[], subject: ReminderSubject) =>
  savedAbilityReminder(settings, reminderKey(subject)) ??
  [...(subject.mergedIds ?? []).map((id) => reminderKey({ ...subject, id })), ...(subject.mergedKeys ?? [])]
    .map((key) => savedAbilityReminder(settings, key))
    .find((saved) => saved !== undefined)

/** In the order the account lists them. */
export const withAbilityReminder = (settings: readonly AbilityReminder[], reminder: AbilityReminder) =>
  [...settings.filter((setting) => setting.key !== reminder.key), reminder].toSorted((left, right) => left.key.localeCompare(right.key))

/**
 * Those of the chosen options and of the Enhancements its Detachment gives, keyed as its loadout offers them, and by the IDs an alert
 * saved before VS Data names each by (`mergedIds`).
 */
export const chosenReminderAbilities = (choices: readonly ChosenOption[], fixed: readonly FixedEnhancement[] = []): string[][] => [
  ...choices.flatMap(({ kind, chosen, options }) =>
    kind && chosen ? [[chosen, ...(options?.find((option) => option.id === chosen)?.mergedIds ?? [])].map((id) => `${kind}:${id}`)] : [],
  ),
  ...fixed.map(({ id, mergedIds = [] }) => [id, ...mergedIds].map((each) => `enhancement:${each}`)),
]

/** Rekeys an alert set while a detachment upgrade printed as "X (Upgrade)" was still listed among a datasheet's wargear. */
export function currentAbilityReminder(reminder: AbilityReminder): AbilityReminder {
  if (!reminder.key.startsWith('wargear:') || !UPGRADE_MARK.test(reminder.ability)) return reminder
  return { ...reminder, key: `upgrade:${reminder.key.slice('wargear:'.length)}`, ability: reminder.ability.replace(UPGRADE_MARK, '') }
}

/** The ability a per-unit alert kept by an older build's roster is for, keyed as an account keeps it. */
export function legacyAbilityKey(reminder: Pick<RosterReminder, 'key' | 'ability'>) {
  const kind = reminderKind(reminder.key)
  return kind === 'faction' || kind === 'core'
    ? `${kind}:${routeSlug(reminder.ability)}`
    : reminder.key.slice(0, reminder.key.lastIndexOf(':'))
}

/** From the alerts rosters once kept per unit: one per ability, timed as the most recently saved roster timed it. */
export function abilityRemindersFromRosters(
  rosters: readonly { updatedAt: number; reminders: readonly RosterReminder[] }[],
): AbilityReminder[] {
  const settings = new Map<string, AbilityReminder>()
  for (const roster of rosters.toSorted((left, right) => right.updatedAt - left.updatedAt)) {
    for (const {
      unit: _unit,
      vsDataId: _record,
      requiresUnitOption: _option,
      unitOptionMayRepeat: _repeat,
      toReserves: _departure,
      fromReserves: _arrival,
      ...reminder
    } of roster.reminders) {
      const key = legacyAbilityKey(reminder)
      if (!settings.has(key)) settings.set(key, { ...reminder, key })
    }
  }
  return [...settings.values()].slice(0, ABILITY_REMINDERS_MAX)
}

/** Stored account keys use the published slug, including two spellings that differ from the stable record suffix. */
const DETACHMENT_ALERT_ALIASES: Readonly<Record<string, string>> = {
  'imperial-knights.questor-forgepact.mechanicus-allies-2': 'mechanicus-allies',
  'leagues-of-votann.delve-assault-shift.fury-from-the-delve': 'fury-from-the-d-lve',
}

export function detachmentRuleSubject(
  detachmentId: string,
  rule: { name: string; description: string | null; vsDataId?: string; reminder?: ReminderSuggestion },
): ReminderSubject & { kind: 'detachment' } {
  const record = rule.vsDataId
  const key = record ? (DETACHMENT_ALERT_ALIASES[record] ?? record.slice(record.lastIndexOf('.') + 1)) : routeSlug(rule.name)
  return {
    id: `${detachmentId}/${key}`,
    kind: 'detachment',
    name: rule.name,
    description: rule.description,
    ...(rule.reminder ? { reminder: rule.reminder } : {}),
  }
}

export function remindersForDetachments<Reminder extends { key: string }>(
  reminders: readonly Reminder[],
  detachmentIds: readonly string[],
) {
  return reminders.filter(
    ({ key }) => reminderKind(key) !== 'detachment' || detachmentIds.some((id) => key.startsWith(`detachment:${id}/`)),
  )
}

export function reminderDue(timing: ReminderTiming, moment: ReminderTiming, round?: number): boolean {
  if (timing.firstRoundOnly && round !== 1) return false
  if (timing.fromRound !== undefined && (round === undefined || round < timing.fromRound)) return false
  if (timing.moment !== moment.moment || (timing.phase !== 'any' && timing.phase !== moment.phase)) return false
  return timing.turn === 'either' || timing.turn === moment.turn
}

type ReservesFacts = Pick<TextFacts, 'departure' | 'arrival'> | undefined

/** A departure needs recording unless the rule puts the units back in the same phase. */
export function reserveTimings(facts: ReservesFacts): ReminderTiming[] {
  const departure = facts?.departure
  if (!departure || departure.samePhase) return []
  const { timings, fromRound } = departure
  // Snapshots before the round reading couldn't distinguish Prescient Redeployment from a round-one move.
  if (fromRound === undefined) return timings.filter(({ phase, turn }) => phase !== 'movement' || turn === 'opponent-turn')
  return fromRound === null ? timings : timings.map((timing) => ({ ...timing, fromRound }))
}

/** An ability can give units a window outside their usual arrival. A conditional window needs a trigger the tracker can observe. */
export function arrivalTimings(facts: ReservesFacts): ReminderTiming[] {
  const arrival = facts?.arrival
  if (!arrival || arrival.conditional) return []
  return (arrival.timings ?? []).map((timing) => ({ ...timing, fromRound: arrival.fromRound }))
}

/** Which way a Stratagem moves units as it is used, which one bringing them back in the same phase asks nobody about. */
export function stratagemReserves(facts: ReservesFacts): ReservesMove | undefined {
  if (facts?.departure) return facts.departure.samePhase ? undefined : 'to-reserves'
  return facts?.arrival && 'from-reserves'
}

/** Whether the reminder asks, at one of these moments, which units go into Strategic Reserves. */
export const movesToReserves = ({ toReserves }: Pick<RosterReminder, 'toReserves'>, moments: readonly ReminderTiming[], round?: number) =>
  Boolean(toReserves?.timings.some((timing) => moments.some((moment) => reminderDue(timing, moment, round))))

export const movesFromReserves = (
  { fromReserves }: Pick<RosterReminder, 'fromReserves'>,
  moments: readonly ReminderTiming[],
  round: number,
) => Boolean(fromReserves?.timings.some((timing) => moments.some((moment) => reminderDue(timing, moment, round))))

export function remindersDueAt(reminders: readonly RosterReminder[], moments: readonly ReminderTiming[], round?: number): RosterReminder[] {
  return reminders.filter((reminder) => reminder.timings.some((timing) => moments.some((moment) => reminderDue(timing, moment, round))))
}

/** One per ability and wording, with the units that hold it, such as `Ophydian Destroyers ×2`. */
export function groupedReminders<Reminder extends RosterReminder>(reminders: readonly Reminder[]) {
  const groups = groupBy(reminders, (reminder) => JSON.stringify([reminder.ability, reminder.description, reminder.requiresUnitOption]))
  return [...groups.values()].map((members) => {
    const counts = new Map<string, number>()
    for (const { unit } of members) if (unit) counts.set(unit.name, (counts.get(unit.name) ?? 0) + 1)
    const units = [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')
    return { reminder: members[0]!, members, units: units || null }
  })
}

export function reminderTimingCountsByUnit(reminders: readonly RosterReminder[]): Map<number, number> {
  const counts = new Map<number, number>()
  for (const reminder of reminders) {
    if (reminder.unit) counts.set(reminder.unit.index, (counts.get(reminder.unit.index) ?? 0) + reminder.timings.length)
  }
  return counts
}

/** The round opens in the first side's command phase and closes in the other side's end phase. */
export function roundReminderMoment(phase: Phase, activeSide: number, firstSide: number): ReminderTiming | null {
  if (phase === 'command' && activeSide === firstSide) return { moment: 'round-start', phase: null, turn: 'either' }
  if (phase === 'end' && activeSide !== firstSide) return { moment: 'round-end', phase: null, turn: 'either' }
  return null
}

export function reminderTimingLabel(timing: ReminderTiming): string {
  const label = reminderTimingLabelWithoutRestriction(timing)
  return timing.firstRoundOnly ? `${label} · First round only` : label
}

function reminderTimingLabelWithoutRestriction(timing: ReminderTiming): string {
  if (timing.moment === 'round-start' || timing.moment === 'round-end') {
    return `${timing.moment === 'round-start' ? 'Start' : 'End'} of round`
  }
  const owner = timing.turn === 'your-turn' ? 'your' : timing.turn === 'opponent-turn' ? "opponent's" : 'either'
  if (timing.phase === null) {
    return `${timing.moment === 'turn-start' ? 'Start' : 'End'} of ${owner} turn`
  }
  if (timing.phase === 'any') {
    const boundary = timing.moment === 'phase-start' ? 'Start' : 'End'
    return `${boundary} of any phase${timing.turn === 'either' ? '' : ` on ${owner} turn`}`
  }
  return `${timing.moment === 'phase-start' ? 'Start' : 'End'} of ${owner} ${phaseName(timing.phase)} phase`
}

export const phaseName = capitalised

export const TURN_LABELS: Record<TurnScope, string> = {
  'your-turn': 'Your turn',
  'opponent-turn': 'Opponent’s turn',
  either: 'Either turn',
}

/** As "Shooting phase, opponent’s turn or Fight phase, either turn". */
export const stratagemWindowsLabel = (windows: readonly StratagemWindow[]) =>
  windows.map(({ phase, turn }) => `${phaseName(phase)} phase, ${TURN_LABELS[turn].toLocaleLowerCase()}`).join(' or ')

/** As "Shooting, Fight phase · Your turn · Once per battle". */
export const stratagemTiming = (stratagem: Pick<Stratagem, 'phases' | 'turn' | 'limit' | 'windows'>) => [
  ...(stratagem.windows
    ? [stratagemWindowsLabel(stratagem.windows)]
    : [
        stratagem.phases?.length ? `${stratagem.phases.map(phaseName).join(', ')} phase` : 'Any phase',
        TURN_LABELS[stratagem.turn ?? 'either'],
      ]),
  stratagem.limit === 'unlimited' ? 'No use limit' : `Once per ${stratagem.limit.replace('-', ' ')}`,
]
