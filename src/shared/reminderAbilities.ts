import { detachmentRuleSubject, fieldedReminders, reminderKey, type AbilityReminder, type ReminderSubject } from '../core/reminders'
import type { RosterPick } from '../core/roster'
import { routeSlug } from '../core/slug'
import { joinKey } from '../core/text'
import type { LoadedCatalogue } from './catalogueIndex'
import { pickCpGains } from './abilityCpGains'
import { datasheetAbilitiesIn, datasheetIn, vsDetachmentRules } from './catalogue'
import { sameRuleName } from './catalogueDescriptions'
import { describeDatasheetAbilities, describedAbilityKind, detachmentUpgradeNames } from './datasheetDescriptions'
import { detachmentReference } from './detachmentReference'
import { boughtDetachmentIds } from './rosterDetachments'
import type { LoadedRules } from './rules'
import { rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'

type ReminderRoster = { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] }
type FieldedUnit = {
  key: number
  name: string
  choices: readonly { kind?: 'enhancement' | 'upgrade'; chosen: string; options?: readonly { id: string; description?: string | null }[] }[]
  fixedEnhancements?: readonly { id: string; description?: string | null }[]
}

/** Each unit pick of a roster, with the datasheet it fields as: its position, catalogue, entry and context. */
function pickSheets(loaded: LoadedCatalogue, roster: ReminderRoster) {
  const data = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: [...roster.picks] }
  const prepared = rosterDatasheetSelections(loaded, data)
  return prepared.unitSelections.flatMap(({ pickIndex }) => {
    const context = rosterDatasheetContext(loaded, { ...data, pickIndex }, prepared)
    const pick = data.picks[pickIndex]
    return context && pick ? [{ pickIndex, catalogueId: pick.catalogueId ?? data.catalogueId, entryId: pick.entryId, context }] : []
  })
}

/** The alert keys of the abilities each pick's datasheet shows in this roster, by pick position, kinded as the builder shows them. */
export function datasheetReminderAbilities(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  roster: ReminderRoster,
): [number, string[]][] {
  const upgradeNames = detachmentUpgradeNames(loaded, roster.catalogueId, rules)
  return pickSheets(loaded, roster).flatMap(({ pickIndex, catalogueId, entryId, context }) => {
    const sheet = datasheetAbilitiesIn(loaded, catalogueId, entryId, context)
    if (!sheet) return []
    const keys = sheet.abilities.map((ability) => reminderKey({ ...ability, kind: describedAbilityKind(ability, upgradeNames) }))
    return [[pickIndex, [...new Set(keys)]]]
  })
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
  for (const { catalogueId, entryId, context } of pickSheets(loaded, roster))
    describeDatasheetAbilities(loaded, catalogueId, datasheetIn(loaded, catalogueId, entryId, context), rules)?.abilities.forEach(add)
  for (const { id, cards } of detachments) cards.forEach((rule) => add(detachmentRuleSubject(id, rule)))
  for (const { choices, fixedEnhancements = [] } of units) {
    for (const { kind, chosen, options: chosenFrom } of choices) {
      const option = kind && chosenFrom?.find((candidate) => candidate.id === chosen)
      if (option) add({ id: option.id, kind, name: '', description: option.description })
    }
    for (const enhancement of fixedEnhancements)
      add({ id: enhancement.id, kind: 'enhancement', name: '', description: enhancement.description })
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
  const current = settings.map((setting) => ({ ...setting, description: descriptions.get(setting.key) ?? setting.description }))
  // The army rules the list's Warlord gains CP by, which alert as that unit (`fieldedReminders`).
  const warlordRules = new Map(
    [...pickCpGains(loaded, roster)].flatMap(([pick, held]) =>
      held.warlord ? held.warlordArmyRules.map((key) => [key, pick] as const) : [],
    ),
  )
  return fieldedReminders(
    current,
    { detachmentIds: detachments.map(({ id }) => id), units },
    datasheetReminderAbilities(loaded, rules, roster),
    warlordRules,
    detachmentRuleRecords(loaded, roster.catalogueId, detachments),
  )
}

type FieldedDetachment = { id: string; cards: readonly { name: string; description: string | null; vsDataId?: string }[] }

/**
 * The Detachments a roster fields, only those it buys (`boughtDetachmentIds`), so one it only stores, as a Titan army's
 * borrowed one on a version that buys none, alerts nothing; each with the rules its reference prints.
 */
function fieldedDetachments(loaded: LoadedCatalogue, rules: LoadedRules | null, roster: ReminderRoster): FieldedDetachment[] {
  const options = loaded.detachments.get(roster.catalogueId)?.options ?? []
  return boughtDetachmentIds(loaded, roster.catalogueId, roster.detachmentIds).map((id) => {
    const option = options.find((candidate) => candidate.id === id)
    const reference = option && rules && detachmentReference(loaded, rules, roster.catalogueId, routeSlug(option.name))
    return { id, cards: reference ? reference.rules : [] }
  })
}

/**
 * The VS Data record of each fielded Detachment rule, by the alert key a player saves it under (`detachmentRuleSubject`,
 * a name's slug), from the rules VS Data gives the Detachment under the book's Army Faction (`vsDetachmentRules`). Cards
 * claim records in three passes, so no card takes a record from a later card with a better claim: first each card's
 * record by the ID it names, then by the same name, then by a near name only where a single unclaimed record is that
 * near. Each record no card claims then keys by its own name. A rule no record matches, as a card-only one, freezes none
 * and reads by its words as before.
 */
function detachmentRuleRecords(loaded: LoadedCatalogue, catalogueId: string, detachments: readonly FieldedDetachment[]) {
  const records = new Map<string, string>()
  for (const { id, cards } of detachments) {
    const recorded = vsDetachmentRules(loaded, catalogueId, id) ?? []
    const keyOf = (name: string) => reminderKey(detachmentRuleSubject(id, { name, description: null }))
    const claims = new Map<number, string>()
    const claimed = new Set<string>()
    const pass = (pick: (card: FieldedDetachment['cards'][number], open: typeof recorded) => (typeof recorded)[number] | undefined) =>
      cards.forEach((card, index) => {
        if (claims.has(index)) return
        const record = pick(
          card,
          recorded.filter((rule) => !claimed.has(rule.id)),
        )
        if (!record) return
        claims.set(index, record.id)
        claimed.add(record.id)
      })
    pass((card, open) => (card.vsDataId ? open.find((rule) => rule.id === card.vsDataId) : undefined))
    // A card that names a record never falls back to its name.
    pass((card, open) => (card.vsDataId ? undefined : open.find((rule) => joinKey(rule.name) === joinKey(card.name))))
    pass((card, open) => {
      const near = card.vsDataId ? [] : open.filter((rule) => sameRuleName(card.name, rule.name))
      return near.length === 1 ? near[0] : undefined
    })
    cards.forEach((card, index) => {
      const record = claims.get(index)
      if (record) records.set(keyOf(card.name), record)
    })
    // A record no card prints keeps a card's key of the same name for that card.
    const carded = new Set(cards.map((card) => keyOf(card.name)))
    for (const record of recorded) {
      const key = keyOf(record.name)
      if (!claimed.has(record.id) && !carded.has(key)) records.set(key, record.id)
    }
  }
  return records
}
