import {
  detachmentRuleSubject,
  fieldedReminders,
  reminderKey,
  reminderKeysOf,
  type AbilityReminder,
  type ReminderSubject,
} from '../core/reminders'
import type { RosterPick } from '../core/roster'
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from './catalogueIndex'
import { datasheetAbilitiesIn, datasheetIn } from './catalogue'
import { describeDatasheetAbilities, describedAbilityKind, detachmentUpgradeNames } from './datasheetDescriptions'
import { boughtDetachments } from './battleDetachmentData'
import { vsDetachmentRecord, vsRuleOfCard } from './detachmentRecords'
import { detachmentReference } from './detachmentReference'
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
function currentDescriptions(loaded: LoadedCatalogue, rules: LoadedRules | null, roster: ReminderRoster, units: readonly FieldedUnit[]) {
  const descriptions = new Map<string, string>()
  const add = (subject: ReminderSubject) => {
    // Under every key an alert of it may be saved by, as one saved under a rule's name before VS Data keyed it.
    if (subject.description) for (const key of reminderKeysOf(subject)) descriptions.set(key, subject.description)
  }
  for (const { catalogueId, entryId, context } of pickSheets(loaded, roster))
    describeDatasheetAbilities(loaded, catalogueId, datasheetIn(loaded, catalogueId, entryId, context), rules)?.abilities.forEach(add)
  for (const id of boughtIds(loaded, roster)) detachmentRuleSubjects(loaded, rules, roster.catalogueId, id).forEach(add)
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

/** The Detachments a roster buys, whose rules alone it fields (`boughtDetachments`). */
const boughtIds = (loaded: LoadedCatalogue, roster: ReminderRoster) => {
  const bought = boughtDetachments(loaded, roster.catalogueId)
  return roster.detachmentIds.filter((id) => bought.has(id))
}

/**
 * A Detachment's rules as alerts read them: those its VS Data record lists, keyed by VS Data id with the name its card
 * prints as a former key, then any its cards print that the record doesn't list; the cards' alone where VS Data has no
 * record for it.
 */
export function detachmentRuleSubjects(loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueId: string, optionId: string) {
  const option = loaded.detachments.get(catalogueId)?.options.find((candidate) => candidate.id === optionId)
  const cards = (option && rules && detachmentReference(loaded, rules, catalogueId, routeSlug(option.name))?.rules) || []
  const record = vsDetachmentRecord(loaded, rules, optionId)
  if (!record) return cards.map((card) => detachmentRuleSubject(optionId, card))
  const cardOf = new Map(
    cards.flatMap((card) => {
      const rule = vsRuleOfCard(loaded, record, card)
      return rule ? [[rule.id, card] as const] : []
    }),
  )
  const listed = new Set(cardOf.values())
  return [
    ...record.rules.map((rule) => {
      const card = cardOf.get(rule.id)
      return detachmentRuleSubject(optionId, { name: card?.name ?? rule.name, description: card?.description ?? '', vsDataId: rule.id })
    }),
    ...cards.filter((card) => !listed.has(card)).map((card) => detachmentRuleSubject(optionId, card)),
  ]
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
  const descriptions = currentDescriptions(loaded, rules, roster, units)
  const current = settings.map((setting) => ({ ...setting, description: descriptions.get(setting.key) ?? setting.description }))
  return fieldedReminders(current, { detachmentIds: boughtIds(loaded, roster), units }, datasheetReminderAbilities(loaded, rules, roster))
}
