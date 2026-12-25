import {
  MISSION_SUMMARIES,
  RULE_SUMMARIES,
  ruleSummaryBlocks,
  type RuleSection,
  type RuleSummaries,
  type RuleSummary,
  type RuleSummaryBlock,
  type RuleSummaryInline,
} from '../contracts/rules'
import type { CanonicalDatasheet, CanonicalDetachment } from '../contracts/catalogue'
import type { BuiltRoster } from '../core/battle'
import type { RosterReminder } from '../core/reminders'
import type { ServedRuleProvenance, ServedRuleSummary, VsDataRecordRef } from '../contracts/reference'
import type { VsDataUnits } from '../shared/vsData'
import { catalogueEditionId } from '../core/catalogueEdition'
import { abilityRecordKey, keywordRecordKey } from '../core/datasheet'
import { remember } from '../core/collections'
import { canonicalDetachmentName } from '../core/detachmentName'
import { hasTextTokens } from '../core/sourceText'
import { routeSlug } from '../core/slug'
import { abilityKeysNamed } from '../shared/ruleSummaries'
import { datasheetAbilitySummary, unitsInBook } from '../shared/vsDataAbilities'
import { NO_RULE_SUMMARIES, type VsDataSummaries } from './vsDataSummaries'

export type SummaryOwner = { catalogueId: string; subject: string }

type MissionKind = 'mission-card' | 'mission-award' | 'mission-action' | 'mission-twist'
type Award = { id?: string }
type MissionCard = { key: string; awards?: readonly Award[]; actions?: readonly { id: string }[] }

/** A summary with the VS Data record it is, where a lookup found it by that record. */
export type RecordSummary = RuleSummary & { record?: VsDataRecordRef; grouped?: ServedRuleProvenance[] }

function ofRecord(key: string | null | undefined, summary: RuleSummary | null | undefined): RecordSummary | null {
  if (!summary) return null
  if (!key) return summary
  const at = key.indexOf(':')
  return { ...summary, record: { kind: key.slice(0, at), id: key.slice(at + 1) } }
}

type UnitsWithRecords = Omit<VsDataUnits, 'abilities'> & { abilities: Record<string, RecordSummary> }
const unitsWithRecords = new WeakMap<VsDataUnits, UnitsWithRecords>()

/** Kept while `units` is. */
const withRecords = (summaries: VsDataSummaries, edition: string | null) => {
  const units = summaries.unitsIn(edition)
  return remember(unitsWithRecords, units, () => {
    const records = summaries.recordsIn(edition)?.abilities
    const abilities = Object.entries(units.abilities).map(([id, summary]) => [id, ofRecord(records?.[id], summary) ?? summary] as const)
    return { ...units, abilities: Object.fromEntries(abilities) }
  })
}

export const datasheetOwner = (sheet: Pick<CanonicalDatasheet, 'catalogueId' | 'id'>): SummaryOwner => ({
  catalogueId: sheet.catalogueId,
  subject: sheet.id,
})

/** VS Data names a detachment page's rules `<faction>.<detachment>.<name>`. */
export const detachmentOwner = (detachment: Pick<CanonicalDetachment, 'catalogueId' | 'factionSlug' | 'slug'>): SummaryOwner => ({
  catalogueId: detachment.catalogueId,
  subject: `@${detachment.factionSlug}.${routeSlug(canonicalDetachmentName(detachment.slug))}`,
})

/** Each lookup mirrors one component, named beside it, so an agent reads what a player sees. */
export function ruleSummaryFinder(summaries: VsDataSummaries | null) {
  let abilities: Record<string, RuleSummary> | undefined
  let coreRules: Record<string, RuleSummary> | undefined
  // Kept for the corpus, which reads every book in turn, more than the summaries keep recently used, and only while the
  // rules version they were read from is.
  const books = new WeakMap<object, Map<string, UnitsWithRecords>>()
  const files = new WeakMap<object, Map<string, RuleSummaries>>()
  const within = <T>(cache: WeakMap<object, Map<string, T>>, holder: object | null, key: string, compute: () => T) =>
    holder
      ? remember(
          remember(cache, holder, () => new Map<string, T>()),
          key,
          compute,
        )
      : compute()
  const unitsOf = (owner: SummaryOwner | undefined) => {
    if (!summaries || !owner) return null
    const edition = catalogueEditionId(owner.catalogueId)
    return within(books, summaries.holderOf(edition), owner.catalogueId, () =>
      unitsInBook(withRecords(summaries, edition), owner.catalogueId),
    )
  }
  const summariesIn = (file: string) =>
    summaries
      ? within(files, summaries.holderOf(summaries.editionOfFile(file)), file, () => summaries.summariesIn(file))
      : NO_RULE_SUMMARIES

  const abilitiesHeld = () => (abilities ??= summaries?.abilities() ?? {})
  /** `useKeywordSummary`: "Anti-Infantry 4+" reads the Anti record. */
  const keyword = (name: string) => {
    const held = abilitiesHeld()
    const key = keywordRecordKey(name, (candidate) => Boolean(held[candidate]))
    return key ? ofRecord(key, held[key]) : null
  }
  /** `useAbilitySummary` by name. */
  const named = (name: string) => {
    const held = abilitiesHeld()
    const core = (coreRules ??= summaries?.coreRules() ?? {})
    const keys = abilityKeysNamed(name)
    const ability = keys.find((key) => held[key])
    if (ability) return ofRecord(ability, held[ability])
    const coreRule = keys.find((key) => core[key])
    return coreRule ? ofRecord(coreRule, core[coreRule]) : null
  }
  /** `useSourcedRuleSummaries`. */
  const owned = (name: string | undefined, id: string | undefined, owner: SummaryOwner | undefined): RecordSummary | null =>
    datasheetAbilitySummary(unitsOf(owner), owner?.subject ?? '', id, name)

  /**
   * `useVsDataSummaries`: the rules version of `catalogueId`, then the current one; `followRetired` reads the record
   * replacing a retired id, which only a datasheet ability asks, since a detachment card or Stratagem keeps its own
   * name and would serve its successor's rules under it.
   */
  const byId = (catalogueId: string, id: string, { followRetired = false }: { followRetired?: boolean } = {}): RecordSummary | null => {
    const edition = catalogueEditionId(catalogueId)
    const key = `ability:${id}`
    const inVersion = (version: string | null) => {
      if (!summaries) return null
      const own = withRecords(summaries, version).abilities[id]
      if (own) return own
      return followRetired ? (summaries.summariesByKey(version, [key])[key] ?? null) : null
    }
    return inVersion(edition) ?? (edition === null ? null : inVersion(null))
  }

  return {
    /** `RuleText`: found by its id or name, never by the token itself. */
    rule(text: string | null | undefined, { name, id, owner }: { name?: string; id?: string; owner?: SummaryOwner } = {}) {
      if (text ? !hasTextTokens(text) : !name) return null
      return owned(name, id, owner) ?? (name ? named(name) : null)
    },
    /** `KeywordRuleSummary`. */
    keywordRule(rule: { name: string; description: string | null; vsDataId?: string }, owner?: SummaryOwner) {
      const found = keyword(rule.name)
      if (found) return found
      // The record the glossary names, in the owner's rules version; without an owner, only for a rule with no words of
      // its own.
      const record = rule.vsDataId && (owner || !rule.description) ? byId(owner?.catalogueId ?? '', rule.vsDataId) : null
      if (record) return record
      return owned(rule.description ? rule.name : undefined, undefined, owner) ?? named(rule.name)
    },
    byId,
    /** `useAbilitySummary` by key, read exactly. */
    record: (key: string) => ofRecord(key, abilitiesHeld()[key]),
    /** `useMissionSummary`. */
    mission: (kind: MissionKind, id: string) => ofRecord(`${kind}:${id}`, summariesIn(MISSION_SUMMARIES).records[`${kind}:${id}`]),
    /** `useRuleEntrySummaries`. */
    coreRule: (id: string) => ofRecord(`core-rule:${id}`, summariesIn(RULE_SUMMARIES).records[`core-rule:${id}`]),
  }
}

export type RuleSummaryFinder = ReturnType<typeof ruleSummaryFinder>

/**
 * As the battle screen finds it (`reminderSummarySource`, `reminderRuleSummary`): a Detachment rule by its frozen VS
 * Data record, else by its unit, key id and name; an army or core rule's key holds its name, which is no id.
 */
export function reminderSummary(
  finder: RuleSummaryFinder,
  reminder: Pick<RosterReminder, 'key' | 'ability' | 'description' | 'unit' | 'vsDataId'>,
  built: Pick<BuiltRoster, 'catalogueId' | 'picks'> | undefined,
): RecordSummary | null {
  // A wargear ability VS Data gives no BSData id is keyed `wargear:vs:<VS Data id>:<unit>` (`vsAbilityId`).
  const [kind, first, second] = reminder.key.split(':')
  if (built && kind === 'detachment' && reminder.vsDataId) return finder.byId(built.catalogueId, reminder.vsDataId)
  const id = first === 'vs' ? second : first
  const pick = built?.picks?.[reminder.unit?.index ?? 0]
  const owner = built && pick ? { catalogueId: pick.catalogueId ?? built.catalogueId, subject: pick.entryId } : undefined
  return finder.rule(reminder.description, {
    name: reminder.ability,
    ...(id && kind !== 'faction' && kind !== 'core' ? { id } : {}),
    ...(owner ? { owner } : {}),
  })
}

/** `AwardCondition`. */
export const awardSummary = (finder: RuleSummaryFinder, award: Award) => (award.id ? finder.mission('mission-award', award.id) : null)

/**
 * `CardSummary`, `SummaryById`: a card by its VS Data id or else its owner's record of its name, and a Stratagem by its
 * id.
 */
export function detachmentSummaries(finder: RuleSummaryFinder, detachment: CanonicalDetachment) {
  const owner = detachmentOwner(detachment)
  const card = (part: { name: string; description: string | null; vsDataId?: string; bsdataId?: string }) =>
    part.vsDataId
      ? finder.byId(detachment.catalogueId, part.vsDataId)
      : part.description
        ? finder.rule(part.description, { name: part.name, id: part.bsdataId, owner })
        : null
  return {
    rules: detachment.rules.map(card),
    enhancements: detachment.enhancements.map(card),
    upgrades: detachment.upgrades.map(card),
    stratagems: detachment.stratagems.map((stratagem) => finder.byId(detachment.catalogueId, stratagem.id)),
    keywordRules: detachment.keywordRules.map((keywordRule) => finder.keywordRule(keywordRule, owner)),
  }
}

/**
 * A core ability by its own record as its chip reads it, an ability VS Data keys by that id with a retired one read as
 * its replacement, else by its owner's record of its name; a core ability another rule gives, as Belisarius Cawl's Lone
 * Operative, has no record and reads the core rule of its name without the `*` a conditional one prints.
 */
export function datasheetSummaries(
  finder: RuleSummaryFinder,
  sheet: Pick<CanonicalDatasheet, 'catalogueId' | 'id' | 'abilities' | 'keywordRules'>,
) {
  const owner = datasheetOwner(sheet)
  return {
    abilities: sheet.abilities.map((ability) => {
      const key = abilityRecordKey(ability)
      return (
        (key ? finder.record(key) : null) ??
        (ability.vsDataId ? finder.byId(sheet.catalogueId, ability.vsDataId, { followRetired: true }) : null) ??
        (ability.description ? finder.rule(ability.description, { name: ability.name, id: ability.id, owner }) : null) ??
        (ability.kind === 'core' ? finder.keywordRule({ name: ability.name.replace(/\*$/, ''), description: null }, owner) : null)
      )
    }),
    keywordRules: sheet.keywordRules.map((keywordRule) => finder.keywordRule(keywordRule, owner)),
  }
}

/** Rendered on the server, so a crawler or agent reading the page's HTML gets each summary too. */
export function abilitySummariesById(
  finder: RuleSummaryFinder,
  sheet: Pick<CanonicalDatasheet, 'catalogueId' | 'id' | 'abilities' | 'keywordRules'>,
): Record<string, RuleSummary | null> {
  const found = datasheetSummaries(finder, sheet)
  return Object.fromEntries(sheet.abilities.map((ability, at) => [ability.id, found.abilities[at] ?? null]))
}

/** Unchanged where it names no VS Data record. */
export const withRecordSummary = <T extends object>(finder: RuleSummaryFinder, catalogueId: string, entry: T, record: string | undefined) =>
  record ? withSummary(entry, finder.byId(catalogueId, record)) : entry

/** As `MissionCardReference` shows them. */
export const missionCardSummaries = (finder: RuleSummaryFinder, card: MissionCard) => ({
  card: finder.mission('mission-card', card.key),
  awards: (card.awards ?? []).map((award) => awardSummary(finder, award)),
  actions: (card.actions ?? []).map((action) => finder.mission('mission-action', action.id)),
})

const withEach = <T extends object>(entries: readonly T[], found: readonly (RecordSummary | null)[]) =>
  entries.map((entry, at) => withSummary(entry, found[at] ?? null))

/** Marked as having none where its page shows none. */
export const withSummary = <T extends object>(entry: T, summary: RecordSummary | null): T => ({
  ...entry,
  ruleSummary: summary && servedRuleSummary(summary),
})

/** `bearers` says who may take each Enhancement, which the summary's Bearer line leaves out. */
export function detachmentWithSummaries(
  finder: RuleSummaryFinder,
  stored: CanonicalDetachment,
  bearers?: (detachment: CanonicalDetachment) => CanonicalDetachment,
): CanonicalDetachment {
  const detachment = bearers ? bearers(stored) : stored
  const found = detachmentSummaries(finder, detachment)
  return {
    ...detachment,
    rules: withEach(detachment.rules, found.rules),
    enhancements: withEach(detachment.enhancements, found.enhancements),
    upgrades: withEach(detachment.upgrades, found.upgrades),
    stratagems: withEach(detachment.stratagems, found.stratagems),
    keywordRules: withEach(detachment.keywordRules, found.keywordRules),
  }
}

export function datasheetWithSummaries(finder: RuleSummaryFinder, sheet: CanonicalDatasheet): CanonicalDatasheet {
  const found = datasheetSummaries(finder, sheet)
  return { ...sheet, abilities: withEach(sheet.abilities, found.abilities), keywordRules: withEach(sheet.keywordRules, found.keywordRules) }
}

export function missionCardWithSummaries<T extends MissionCard>(finder: RuleSummaryFinder, card: T): T {
  const found = missionCardSummaries(finder, card)
  return withSummary(
    {
      ...card,
      ...(card.awards ? { awards: withEach(card.awards, found.awards) } : {}),
      ...(card.actions ? { actions: withEach(card.actions, found.actions) } : {}),
    },
    found.card,
  )
}

export const sectionWithSummaries = (finder: RuleSummaryFinder, section: RuleSection): RuleSection => ({
  ...section,
  entries: section.entries.map((entry) =>
    withSummary(
      {
        ...entry,
        clarifications: entry.clarifications.map((clarification) => withSummary(clarification, finder.coreRule(clarification.id))),
      },
      finder.coreRule(entry.id),
    ),
  ),
})

/** A Stratagem's When, Target, Effect and Restrictions come apart where its summary is written in those parts. */
export function servedRuleSummary(summary: RecordSummary): ServedRuleSummary {
  const questions = summary.questions.map((question) => `The official text leaves this open: ${question}`)
  const parts = Object.entries(summary.parts ?? {}).map(([part, blocks]) => [part, blocks.map(blockMarkdown).join('\n\n')])
  // What the summary was checked against travels with it, for the agent to credit as a page does.
  const { source, citations, provisional, grouped, record } = summary
  return {
    text: [...ruleSummaryBlocks(summary).map(blockMarkdown), ...questions].join('\n\n'),
    ...Object.fromEntries(parts),
    ...(source ? { source } : {}),
    ...(citations?.length ? { citations } : {}),
    ...(provisional ? { provisional } : {}),
    ...(grouped?.length ? { grouped } : {}),
    ...(record ? { record } : {}),
  }
}

const blockMarkdown = (block: RuleSummaryBlock) =>
  'paragraph' in block
    ? runsMarkdown(block.paragraph)
    : block.items.map((item, at) => `${block.list === 'ordered' ? `${at + 1}.` : '-'} ${runsMarkdown(item)}`).join('\n')

const runsMarkdown = (runs: readonly RuleSummaryInline[]) => runs.map(runMarkdown).join('')

/** Bold keeps the spaces around it outside the markers, where Markdown reads them as bold. */
function runMarkdown({ text, bold }: RuleSummaryInline) {
  const [, before = '', words = '', after = ''] = /^(\s*)(.*?)(\s*)$/s.exec(text) ?? []
  return bold && words ? `${before}**${words}**${after}` : text
}
