import {
  chosenReminderAbilities,
  detachmentRuleSubject,
  fieldedReminders,
  reminderKey,
  type AbilityReminder,
  type ReminderSubject,
} from '../core/reminders'
import type { RosterPick } from '../core/roster'
import { abilitySummaryRecords } from './abilitySummaryRecords'
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from './catalogueIndex'
import { pickCpGains } from './abilityCpGains'
import { vsDetachmentRules } from './catalogue'
import { detachmentReference } from './detachmentReference'
import { boughtDetachmentIds } from './rosterDetachments'
import type { LoadedRules } from './rules'
import { rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'
import { rosterLoadoutDatasheets } from './rosterReads'

type ReminderRoster = { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] }
type FieldedUnit = {
  key: number
  name: string
  choices: readonly {
    kind?: 'enhancement' | 'upgrade'
    chosen: string
    options?: readonly { id: string; description?: string | null; vsDataId?: string; mergedIds?: readonly string[] }[]
  }[]
  fixedEnhancements?: readonly { id: string; description?: string | null; vsDataId?: string; mergedIds?: readonly string[] }[]
}

/** Each unit pick of a roster, with the datasheet it fields as: its position, catalogue, entry and context. */
function pickSheets(loaded: LoadedCatalogue, roster: ReminderRoster) {
  const data = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: [...roster.picks] }
  const prepared = rosterDatasheetSelections(loaded, data)
  return prepared.unitSelections.flatMap(({ pickIndex }) => {
    const context = rosterDatasheetContext(loaded, { ...data, pickIndex }, prepared)
    const pick = data.picks[pickIndex]
    return context && pick ? [{ pickIndex, catalogueId: pick.catalogueId ?? data.catalogueId, entryId: pick.entryId }] : []
  })
}

/** The alert keys of the abilities each pick's datasheet shows in this roster, by pick position, kinded as the builder shows them. */
export function datasheetReminderAbilities(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
): [number, string[], number[]][] {
  return heldReminderAbilities(loaded, rules, roster).map(shownKeys)
}

type HeldAbility = { keys: string[]; record: string | undefined }
const shownKeys = ([pickIndex, held]: [number, HeldAbility[]]): [number, string[], number[]] => [
  pickIndex,
  held.flatMap(({ keys }) => keys),
  held.map(({ keys }) => keys.length),
]

/**
 * Each pick's datasheet abilities by their alert keys, each with the VS Data record its summary reads by where it has one
 * (`abilitySummaryRecords`), the record a fielded alert freezes.
 */
function heldReminderAbilities(loaded: LoadedCatalogue, rules: LoadedRules | null, roster: ReminderRoster): [number, HeldAbility[]][] {
  const recordOf = abilitySummaryRecords(loaded, rules, roster)
  const ownRosterOf = ownRosterOnce(loaded, roster)
  return pickSheets(loaded, roster).flatMap(({ pickIndex, catalogueId, entryId }) => {
    const sheet = ownVsSheet(loaded, rules, roster, { pickIndex, catalogueId, entryId }, ownRosterOf)
    if (!sheet) return []
    return [
      [pickIndex, sheet.abilities.map((ability) => ({ keys: alertKeysOf(ability), record: recordOf(ability, { entryId, catalogueId }) }))],
    ]
  })
}

/**
 * The list's picks built in their own books (`picksInOwnBook`), which every pick that reads its own sheet reads the same:
 * built once per read of the roster, at the first such pick, rather than once per pick.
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

/** The sheet a pick shows in its loadout, whose abilities its alerts are set on; null for one VS Data builds nothing for. */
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

/** Every alert key a shown ability answers to: its own, and those of the copies and chips it shows for (`subjectReminder`). */
const alertKeysOf = (ability: ReminderSubject & { id: string }) => [
  reminderKey(ability),
  ...(ability.mergedIds ?? []).map((id) => reminderKey({ ...ability, id })),
  ...(ability.mergedKeys ?? []),
]

/**
 * The VS Data record each unit's alerts freeze, by unit and alert key: its datasheet abilities' (`heldReminderAbilities`)
 * and those of the Enhancements and Upgrades it takes, which pricing files by their records.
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
 * What each ability a roster fields prints now, by alert key. An alert keeps the text its ability printed when it was
 * set, as tokens naming that snapshot's files, which stop resolving once the catalogue moves on.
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

/** A player's alerts frozen for one roster's units, in the pick positions `rosterSnapshot` reads, with their abilities' current text. */
export function fieldingReminders(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
  units: readonly FieldedUnit[],
  settings: readonly AbilityReminder[],
) {
  if (!settings.length) return []
  const detachments = fieldedDetachments(loaded, rules, roster)
  const descriptions = currentDescriptions(loaded, rules, roster, units, detachments)
  // A Detachment's alert fields only for a rule its page still lists, where the builder offers the alert: one saved for a
  // row the page no longer shows, as a Drukhari Detachment's Corsairs and Travelling Players, has no row to turn it off.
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
  // The army rules the list's Warlord gains CP by, which alert as that unit (`fieldedReminders`).
  const warlordRules = new Map(
    [...pickCpGains(loaded, roster)].flatMap(([pick, held]) =>
      held.warlord ? held.warlordArmyRules.map((key) => [key, pick] as const) : [],
    ),
  )
  const held = heldReminderAbilities(loaded, rules, roster)
  return fieldedReminders(
    current,
    { detachmentIds: detachments.map(({ id }) => id), units },
    held.map(shownKeys),
    warlordRules,
    detachmentRuleRecords(loaded, roster.catalogueId, detachments),
    unitReminderRecords(held, units),
  )
}

type FieldedDetachment = {
  id: string
  cards: readonly { name: string; description: string | null; vsDataId?: string }[]
  /** Whether its reference was read, so `cards` are every rule its page lists. */
  read: boolean
}

/**
 * The Detachments a roster fields, only those it buys (`boughtDetachmentIds`), so one it only stores, as a Titan army's
 * borrowed one on a version that buys none, alerts nothing; each with the rules its reference prints.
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
 * The VS Data record of each fielded Detachment rule, by the alert key a player saves it under (`detachmentRuleSubject`,
 * a name's slug), from the rules VS Data gives the Detachment under the book's Army Faction (`vsDetachmentRules`). A card
 * freezes the record its reference names (`withVsDetachmentRecord` is the one join of a Detachment's cards to its record,
 * and lends every rule the record lists a card), the first card naming it where two do. Each record no card names then
 * keys by its own name, as a list read without its rules has no cards. A rule no record matches freezes none.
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
