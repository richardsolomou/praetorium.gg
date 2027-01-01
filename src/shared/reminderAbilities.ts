import {
  arrivalTimings,
  chosenReminderAbilities,
  detachmentRuleSubject,
  fieldedReminders,
  REMINDER_ABILITY_MAX_LENGTH,
  REMINDER_TIMINGS_MAX,
  reminderKey,
  reserveTimings,
  savedAbilityReminder,
  type AbilityReminder,
  type ReminderSubject,
  type RosterReminder,
} from '../core/reminders'
import { matchesKeywordSelector } from '../core/keywords'
import type { RosterPick } from '../core/roster'
import type { TextFacts } from '../core/textFacts'
import { abilitySummaryRecords } from './abilitySummaryRecords'
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from './catalogueIndex'
import { pickCpGains } from './abilityCpGains'
import { vsDetachmentRules } from './catalogue'
import { detachmentReference } from './detachmentReference'
import { boughtDetachmentIds } from './rosterDetachments'
import type { LoadedRules } from './rules'
import { vsRecordFactsOf } from './vsDataLegality'
import { rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'
import { rosterLoadoutDatasheets } from './rosterReads'

type ReminderRoster = { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] }
type FieldedUnit = {
  key: number
  name: string
  keywords?: readonly string[]
  choices: readonly {
    kind?: 'enhancement' | 'upgrade'
    chosen: string
    options?: readonly { id: string; description?: string | null; vsDataId?: string; mergedIds?: readonly string[] }[]
  }[]
  fixedEnhancements?: readonly { id: string; description?: string | null; vsDataId?: string; mergedIds?: readonly string[] }[]
}

function pickSheets(loaded: LoadedCatalogue, roster: ReminderRoster) {
  const data = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: [...roster.picks] }
  const prepared = rosterDatasheetSelections(loaded, data)
  return prepared.unitSelections.flatMap(({ pickIndex }) => {
    const context = rosterDatasheetContext(loaded, { ...data, pickIndex }, prepared)
    const pick = data.picks[pickIndex]
    return context && pick ? [{ pickIndex, catalogueId: pick.catalogueId ?? data.catalogueId, entryId: pick.entryId }] : []
  })
}

/** By pick position, kinded as the builder shows them. */
export function datasheetReminderAbilities(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
): [number, string[], number[]][] {
  return heldReminderAbilities(loaded, rules, roster).map(shownKeys)
}

type HeldAbility = { keys: string[]; name: string; record: string | undefined }
const shownKeys = ([pickIndex, held]: [number, HeldAbility[]]): [number, string[], number[]] => [
  pickIndex,
  held.flatMap(({ keys }) => keys),
  held.map(({ keys }) => keys.length),
]

/**
 * Each with the VS Data record its summary reads by (`abilitySummaryRecords`), which a fielded
 * alert freezes.
 */
function heldReminderAbilities(loaded: LoadedCatalogue, rules: LoadedRules | null, roster: ReminderRoster): [number, HeldAbility[]][] {
  const recordOf = abilitySummaryRecords(loaded, rules, roster)
  const ownRosterOf = ownRosterOnce(loaded, roster)
  return pickSheets(loaded, roster).flatMap(({ pickIndex, catalogueId, entryId }) => {
    const sheet = ownVsSheet(loaded, rules, roster, { pickIndex, catalogueId, entryId }, ownRosterOf)
    if (!sheet) return []
    return [
      [
        pickIndex,
        sheet.abilities.map((ability) => ({
          keys: alertKeysOf(ability),
          name: ability.name,
          record: recordOf(ability, { entryId, catalogueId }),
        })),
      ],
    ]
  })
}

/**
 * Built once per read of the roster, at the first pick that reads its own sheet, rather than once
 * per pick.
 */
function ownRosterOnce(loaded: LoadedCatalogue, roster: ReminderRoster) {
  let built: ReturnType<typeof rosterDatasheetSelections> | undefined
  return () =>
    (built ??= rosterDatasheetSelections(
      loaded,
      { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: [...roster.picks] },
      { picksInOwnBook: true },
    ))
}

/** Null for a pick VS Data builds nothing for. */
function ownVsSheet(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
  pick: { pickIndex: number; catalogueId: string; entryId: string },
  ownRosterOf: () => ReturnType<typeof rosterDatasheetSelections>,
) {
  const data = {
    catalogueId: pick.catalogueId,
    ...(pick.catalogueId === roster.catalogueId ? {} : { listCatalogueId: roster.catalogueId }),
    entryId: pick.entryId,
    detachmentIds: [...roster.detachmentIds],
    picks: [...roster.picks],
    pickIndex: pick.pickIndex,
  }
  return rosterLoadoutDatasheets(loaded, data, rules, ownRosterOf()).selected
}

/** Its own, and those of the copies and chips it shows for (`subjectReminder`). */
const alertKeysOf = (ability: ReminderSubject & { id: string }) => [
  reminderKey(ability),
  ...(ability.mergedIds ?? []).map((id) => reminderKey({ ...ability, id })),
  ...(ability.mergedKeys ?? []),
]

/**
 * By unit and alert key, those of the Enhancements and Upgrades it takes among them, which pricing
 * files by their records.
 */
function unitReminderRecords(held: readonly [number, readonly HeldAbility[]][], units: readonly FieldedUnit[]) {
  const records = new Map<number, Map<string, string>>()
  const add = (unit: number, key: string, record: string | undefined) => {
    if (!record) return
    const ofUnit = records.get(unit) ?? new Map<string, string>()
    records.set(unit, ofUnit.set(key, ofUnit.get(key) ?? record))
  }
  for (const [pickIndex, abilities] of held) for (const { keys, record } of abilities) for (const key of keys) add(pickIndex, key, record)
  for (const { key: unit, choices, fixedEnhancements = [] } of units) {
    for (const choice of choices) {
      const record = choice.options?.find((option) => option.id === choice.chosen)?.vsDataId
      for (const key of chosenReminderAbilities([choice]).flat()) add(unit, key, record)
    }
    for (const enhancement of fixedEnhancements)
      for (const key of chosenReminderAbilities([], [enhancement]).flat()) add(unit, key, enhancement.vsDataId)
  }
  return records
}

/**
 * An alert keeps its text as tokens naming the snapshot it was set in, which stop resolving once
 * the catalogue moves on.
 */
function currentDescriptions(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
  units: readonly FieldedUnit[],
  detachments: readonly FieldedDetachment[],
) {
  const descriptions = new Map<string, string>()
  const add = (subject: ReminderSubject) => {
    if (subject.description) descriptions.set(reminderKey(subject), subject.description)
  }
  const ownRosterOf = ownRosterOnce(loaded, roster)
  for (const { pickIndex, catalogueId, entryId } of pickSheets(loaded, roster)) {
    const own = ownVsSheet(loaded, rules, roster, { pickIndex, catalogueId, entryId }, ownRosterOf)
    for (const ability of own?.abilities ?? [])
      if (ability.description) for (const key of alertKeysOf(ability)) descriptions.set(key, ability.description)
  }
  for (const { id, cards } of detachments) cards.forEach((rule) => add(detachmentRuleSubject(id, rule)))
  const describe = (keys: readonly string[], description: string | null | undefined) => {
    if (description) for (const key of keys) descriptions.set(key, description)
  }
  for (const { choices, fixedEnhancements = [] } of units) {
    for (const choice of choices)
      describe(chosenReminderAbilities([choice]).flat(), choice.options?.find((option) => option.id === choice.chosen)?.description)
    for (const enhancement of fixedEnhancements) describe(chosenReminderAbilities([], [enhancement]).flat(), enhancement.description)
  }
  return descriptions
}

/**
 * The reserve moves a rule lets its player record, including ones they have never set an alert on.
 */
function reserveSettings(
  loaded: LoadedCatalogue,
  held: readonly [number, readonly HeldAbility[]][],
  units: readonly FieldedUnit[],
  detachments: readonly FieldedDetachment[],
  settings: readonly AbilityReminder[],
): AbilityReminder[] {
  const found = new Map<string, AbilityReminder>()
  const add = (keys: readonly string[], name: string | undefined, record: string | undefined) => {
    const [key] = keys
    if (!key || !name || !record || found.has(key) || keys.some((each) => savedAbilityReminder(settings, each))) return
    const facts = vsRecordFactsOf(loaded, `ability:${record}`)
    const timings = [...reserveTimings(facts), ...arrivalTimings(facts)].slice(0, REMINDER_TIMINGS_MAX)
    if (timings.length) found.set(key, { key, ability: name.slice(0, REMINDER_ABILITY_MAX_LENGTH), description: '', timings })
  }
  const nameOf = (record: string | undefined) => (record ? loaded.vsRoster?.abilities?.names[record] : undefined)
  for (const [, abilities] of held) for (const { keys, name, record } of abilities) add(keys, name, record)
  for (const { choices, fixedEnhancements = [] } of units) {
    for (const choice of choices) {
      const record = choice.options?.find((option) => option.id === choice.chosen)?.vsDataId
      for (const keys of chosenReminderAbilities([choice])) add(keys, nameOf(record), record)
    }
    for (const enhancement of fixedEnhancements)
      for (const keys of chosenReminderAbilities([], [enhancement])) add(keys, nameOf(enhancement.vsDataId), enhancement.vsDataId)
  }
  for (const { id, cards } of detachments)
    for (const { name, vsDataId } of cards) add([reminderKey(detachmentRuleSubject(id, { name, description: null }))], name, vsDataId)
  return [...found.values()]
}

/** A reserve move comes up at its rule's moment, including when its player timed their own alert otherwise. */
function withReserves(
  loaded: LoadedCatalogue,
  reminder: RosterReminder,
  held: readonly [number, readonly HeldAbility[]][],
  fielded: readonly FieldedUnit[],
): RosterReminder {
  const facts = reminder.vsDataId ? vsRecordFactsOf(loaded, `ability:${reminder.vsDataId}`) : undefined
  const departure = reserveTimings(facts)
  const arrival = arrivalTimings(facts)
  const timings = [...departure, ...arrival]
  if (!timings.length) return reminder
  const own = reminder.timings.filter((timing) => !timings.some((each) => JSON.stringify(each) === JSON.stringify(timing)))
  const printedOn = reminder.key.startsWith('faction:') && !reminder.unit
  const holders = held.flatMap(([unit, abilities]) => (abilities.some(({ record }) => record === reminder.vsDataId) ? [unit] : []))
  const unitsReached = (reach: TextFacts['departure' | 'arrival']) =>
    reach?.to === 'friendly'
      ? fielded.flatMap(({ key, keywords = [] }) =>
          !reach.keywords || reach.keywords.some((selector) => matchesKeywordSelector(selector, keywords)) ? [key] : [],
        )
      : printedOn
        ? holders
        : undefined
  const move = (moments: RosterReminder['timings'], units: number[] | undefined) => ({
    timings: moments.slice(0, REMINDER_TIMINGS_MAX),
    ...(units ? { units } : {}),
  })
  return {
    ...reminder,
    timings: [...timings, ...own].slice(0, REMINDER_TIMINGS_MAX),
    ...(departure.length ? { toReserves: move(departure, unitsReached(facts?.departure)) } : {}),
    ...(arrival.length ? { fromReserves: move(arrival, unitsReached(facts?.arrival)) } : {}),
  }
}

/**
 * In the pick positions `rosterSnapshot` reads, with their abilities' current text: the alerts the player set, and those that ask which
 * units go into Strategic Reserves, which nobody has to set.
 */
export function fieldingReminders(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
  units: readonly FieldedUnit[],
  settings: readonly AbilityReminder[],
) {
  const detachments = fieldedDetachments(loaded, rules, roster)
  const descriptions = currentDescriptions(loaded, rules, roster, units, detachments)
  // An alert saved for a rule the Detachment's page no longer lists, as Corsairs and Travelling
  // Players, has no row to turn it off, so it does not field.
  const unlisted = (key: string) =>
    detachments.some(
      ({ id, cards, read }) =>
        read &&
        key.startsWith(`detachment:${id}/`) &&
        !cards.some((card) => reminderKey(detachmentRuleSubject(id, { name: card.name, description: null })) === key),
    )
  const current = settings
    .filter((setting) => !unlisted(setting.key))
    .map((setting) => ({ ...setting, description: descriptions.get(setting.key) ?? setting.description }))
  // These alert as the Warlord's unit (`fieldedReminders`).
  const warlordRules = new Map(
    [...pickCpGains(loaded, roster)].flatMap(([pick, held]) =>
      held.warlord ? held.warlordArmyRules.map((key) => [key, pick] as const) : [],
    ),
  )
  const held = heldReminderAbilities(loaded, rules, roster)
  return fieldedReminders(
    // First, as a list past the most alerts a battle holds loses its last.
    [...reserveSettings(loaded, held, units, detachments, current), ...current],
    { detachmentIds: detachments.map(({ id }) => id), units },
    held.map(shownKeys),
    warlordRules,
    detachmentRuleRecords(loaded, roster.catalogueId, detachments),
    unitReminderRecords(held, units),
  ).map((reminder) => withReserves(loaded, reminder, held, units))
}

type FieldedDetachment = {
  id: string
  cards: readonly { name: string; description: string | null; vsDataId?: string }[]
  /** Whether its reference was read, so `cards` are every rule its page lists. */
  read: boolean
}

/**
 * Only those it buys (`boughtDetachmentIds`), so one it only stores, as a Titan army's borrowed
 * one, alerts nothing.
 */
function fieldedDetachments(loaded: LoadedCatalogue, rules: LoadedRules | null, roster: ReminderRoster): FieldedDetachment[] {
  const options = loaded.detachments.get(roster.catalogueId)?.options ?? []
  return boughtDetachmentIds(loaded, roster.catalogueId, roster.detachmentIds).map((id) => {
    const option = options.find((candidate) => candidate.id === id)
    const reference = option && rules && detachmentReference(loaded, rules, roster.catalogueId, routeSlug(option.name))
    return { id, cards: reference ? reference.rules : [], read: Boolean(reference) }
  })
}

/**
 * By the alert key a player saves the rule under, a name's slug: a card freezes the record its
 * reference names, the first card winning, and a record no card names keys by its own name.
 */
function detachmentRuleRecords(loaded: LoadedCatalogue, catalogueId: string, detachments: readonly FieldedDetachment[]) {
  const records = new Map<string, string>()
  for (const { id, cards } of detachments) {
    const recorded = vsDetachmentRules(loaded, catalogueId, id) ?? []
    const keyOf = (name: string) => reminderKey(detachmentRuleSubject(id, { name, description: null }))
    const open = new Set(recorded.map((rule) => rule.id))
    for (const { name, vsDataId } of cards) if (vsDataId && open.delete(vsDataId)) records.set(keyOf(name), vsDataId)
    // A record no card prints keeps a card's key of the same name for that card.
    const carded = new Set(cards.map((card) => keyOf(card.name)))
    for (const record of recorded) {
      const key = keyOf(record.name)
      if (open.has(record.id) && !carded.has(key)) records.set(key, record.id)
    }
  }
  return records
}
