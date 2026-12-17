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
import { keywordRecordKey } from '../core/datasheet'
import { remember } from '../core/collections'
import { canonicalDetachmentName } from '../core/detachmentName'
import { hasTextTokens } from '../core/sourceText'
import { routeSlug } from '../core/slug'
import { abilityKeysNamed, recordsPrinting, wholeRuleTokens } from '../shared/ruleSummaries'
import { datasheetAbilitySummary, unitsInBook } from '../shared/vsDataAbilities'
import { NO_RULE_SUMMARIES, type VsDataSummaries } from './vsDataSummaries'

/** Whose rules a text prints, as the app's pages name the datasheet or detachment around it. */
export type SummaryOwner = { catalogueId: string; subject: string }

type MissionKind = 'mission-card' | 'mission-award' | 'mission-action' | 'mission-twist'
type Award = { id?: string }
type MissionCard = { key: string; awards?: readonly Award[]; actions?: readonly { id: string }[] }

/** A summary with the VS Data record it is, where a lookup found it by that record. */
export type RecordSummary = RuleSummary & { record?: VsDataRecordRef; grouped?: ServedRuleProvenance[] }

/** `summary` named as the record its key (`kind:id`) is; a summary found with no key names none. */
function ofRecord(key: string | null | undefined, summary: RuleSummary | null | undefined): RecordSummary | null {
  if (!summary) return null
  if (!key) return summary
  const at = key.indexOf(':')
  return { ...summary, record: { kind: key.slice(0, at), id: key.slice(at + 1) } }
}

/** A rules version's units with each ability's summary naming the record it is, so a lookup through them names it too. */
type UnitsWithRecords = Omit<VsDataUnits, 'abilities'> & { abilities: Record<string, RecordSummary> }
const unitsWithRecords = new WeakMap<VsDataUnits, UnitsWithRecords>()

/** `units` with each ability named as the record `recordsIn` keys it under, an aliased id's active one; kept while `units` is. */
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

/** As `detachmentRulesOwner` names a detachment page's owner: VS Data names its rules `<faction>.<detachment>.<name>`. */
export const detachmentOwner = (detachment: Pick<CanonicalDetachment, 'catalogueId' | 'factionSlug' | 'slug'>): SummaryOwner => ({
  catalogueId: detachment.catalogueId,
  subject: `@${detachment.factionSlug}.${routeSlug(canonicalDetachmentName(detachment.slug))}`,
})

/**
 * The VS Data summaries the app's pages show, found the way those pages find them: by the token a rule's text prints,
 * by its owner's record of its name, or by VS Data id for missions, the rules documents and Stratagems only the app
 * prints. Each lookup mirrors one component, named beside it, so an agent reads what a player sees.
 */
export function ruleSummaryFinder(
  summaries: VsDataSummaries | null,
  /**
   * The current file of each string by hash, and the files the snapshot holds: a token a battle or reminder saved before
   * a data update names a file the update replaced, so its string is looked up where it lives now.
   */
  homes?: { homeOf: (hash: string) => string | null; files: Readonly<Record<string, unknown>> },
) {
  let abilities: Record<string, RuleSummary> | undefined
  let coreRules: Record<string, RuleSummary> | undefined
  // Each book's view of its rules version's units (`unitsInBook`), and each file's summaries, kept for the corpus that reads
  // every book and faction file in turn, more than the summaries keep recently used. Each is kept under the rules version
  // it was read from, so it goes once that version is forgotten.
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

  /** `useRuleSummaries`' records of a printed text. */
  const printed = (text: string) => {
    const tokens = (summaries ? wholeRuleTokens(text) : []).map((token) => {
      const home = homes && !(token.file in homes.files) ? homes.homeOf(token.hash) : null
      return home ? { ...token, file: home } : token
    })
    if (!summaries || !tokens.length) return []
    return recordsPrinting(tokens, new Map(tokens.map((token) => [token.file, summariesIn(token.file)])))
  }
  const abilitiesHeld = () => (abilities ??= summaries?.abilities() ?? {})
  /** `useKeywordSummary`: the weapon or core ability a keyword's name reads as one record, as "Anti-Infantry 4+" is Anti. */
  const keyword = (name: string) => {
    const held = abilitiesHeld()
    const key = keywordRecordKey(name, (candidate) => Boolean(held[candidate]))
    return key ? ofRecord(key, held[key]) : null
  }
  /** `useAbilitySummary` by name: the weapon or core ability, else the whole core rule of that name. */
  const named = (name: string) => {
    const held = abilitiesHeld()
    const core = (coreRules ??= summaries?.coreRules() ?? {})
    const keys = abilityKeysNamed(name)
    const ability = keys.find((key) => held[key])
    if (ability) return ofRecord(ability, held[ability])
    const coreRule = keys.find((key) => core[key])
    return coreRule ? ofRecord(coreRule, core[coreRule]) : null
  }
  /** `useSourcedRuleSummaries`: the record its id is, one its words print, or its owner's record of its name. */
  const owned = (text: string, name: string | undefined, id: string | undefined, owner: SummaryOwner | undefined): RecordSummary | null =>
    datasheetAbilitySummary(unitsOf(owner), owner?.subject ?? '', id, text ? printed(text) : [], name)

  /**
   * `useVsDataSummaries`: a rule by its VS Data id in the rules version of `catalogueId`, then in the current one. A
   * former id an active record is aliased under is that record, as on the page. With `followRetired`, a retired record's
   * id, which no active record holds, reads the one record replacing it in that version (`summariesByKey`), as a stored
   * key does: only a datasheet ability VS Data keys asks this, since a detachment card or Stratagem keeps its own name
   * and would serve its successor's rules under it. A summary found by an id names the record it is (`withRecords`); one
   * read through a retired id names none, as no lookup by key says which record replaced it.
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
    /**
     * The summary of the rule a text prints, naming the VS Data record it is where only one prints those words: where
     * several do, as one Stratagem several Detachments offer, the first one's summary describes them all
     * (`recordsPrinting`), but nothing here says which record the text is.
     */
    printed: (text: string): RecordSummary | null => {
      const found = printed(text)
      const [first] = found
      return first ? ofRecord(found.length === 1 ? first.id : null, first.summary) : null
    },
    /** The summary of the record `key` (`kind:id`), where it is among those a text prints. */
    printedAs: (text: string, key: string): RecordSummary | null => {
      const found = printed(text).find(({ id }) => id === key)
      return found ? ofRecord(found.id, found.summary) : null
    },
    /** `RuleText`: a rule printed by token, or one a name alone stands for. */
    rule(text: string | null | undefined, { name, id, owner }: { name?: string; id?: string; owner?: SummaryOwner } = {}) {
      if (text ? !hasTextTokens(text) : !name) return null
      return owned(text ?? '', name, id, owner) ?? (name ? named(name) : null)
    },
    /** `KeywordRuleSummary`. */
    keywordRule(rule: { name: string; description: string | null; vsDataId?: string }, owner?: SummaryOwner) {
      const found = keyword(rule.name)
      if (found) return found
      // Then the army or Detachment rule record the glossary names, read in the owner's rules version, as the page reads it;
      // without an owner, only for a rule with no words of its own. A version with no summary for it reads as before.
      const record = rule.vsDataId && (owner || !rule.description) ? byId(owner?.catalogueId ?? '', rule.vsDataId) : null
      if (record) return record
      return owned('', rule.description ? rule.name : undefined, undefined, owner) ?? named(rule.name)
    },
    byId,
    /** `useMissionSummary`. */
    mission: (kind: MissionKind, id: string) => ofRecord(`${kind}:${id}`, summariesIn(MISSION_SUMMARIES).records[`${kind}:${id}`]),
    /** `useRuleEntrySummaries`: a rule or clarification of the rules documents, by VS Data id. */
    coreRule: (id: string) => ofRecord(`core-rule:${id}`, summariesIn(RULE_SUMMARIES).records[`core-rule:${id}`]),
  }
}

export type RuleSummaryFinder = ReturnType<typeof ruleSummaryFinder>

/**
 * The summary of a rule a tool's answer prints by token in its `description`, as the battle and export screens find
 * it, served for `withRuleSummaries` with the VS Data record it is where only one record prints it; any other record is
 * no rule this can tell.
 */
export const printedRuleSummary = (finder: RuleSummaryFinder) => (record: Record<string, unknown>) => {
  const summary = typeof record.description === 'string' ? finder.printed(record.description) : null
  return summary && servedRuleSummary(summary)
}

/**
 * The summary an alert a battle froze shows on its battle screen (`reminderSummarySource`, `reminderRuleSummary`): a
 * Detachment rule frozen with its VS Data record by that record, else as its words, the unit it alerts for and the
 * ability's id in its key find it, or any owner's for a Detachment's card. An army or core rule's key names it by its
 * name, which is no id.
 */
export function reminderSummary(
  finder: RuleSummaryFinder,
  reminder: Pick<RosterReminder, 'key' | 'ability' | 'description' | 'unit' | 'vsDataId'>,
  built: Pick<BuiltRoster, 'catalogueId' | 'picks'> | undefined,
): RecordSummary | null {
  // A wargear ability VS Data gives no BSData id is keyed `wargear:vs:<VS Data id>:<unit>` (`vsAbilityId`).
  const [kind, first, second] = reminder.key.split(':')
  if (built && kind === 'detachment' && reminder.vsDataId)
    return finder.byId(built.catalogueId, reminder.vsDataId) ?? finder.printedAs(reminder.description, `ability:${reminder.vsDataId}`)
  const id = first === 'vs' ? second : first
  const pick = built?.picks?.[reminder.unit?.index ?? 0]
  const owner = built && pick ? { catalogueId: pick.catalogueId ?? built.catalogueId, subject: pick.entryId } : undefined
  const found = finder.rule(reminder.description, {
    name: reminder.ability,
    ...(id && kind !== 'faction' && kind !== 'core' ? { id } : {}),
    ...(owner ? { owner } : {}),
  })
  const anyOwner = kind === 'detachment' || kind === 'enhancement' || kind === 'upgrade'
  return found ?? (anyOwner ? finder.printed(reminder.description) : null)
}

/** `AwardCondition`: an award's summary by its VS Data id. */
export const awardSummary = (finder: RuleSummaryFinder, award: Award) => (award.id ? finder.mission('mission-award', award.id) : null)

/**
 * A detachment's rules, enhancements, upgrades and Stratagems, each with the summary its page shows (`CardSummary`,
 * `SummaryById`): a card by its VS Data id, or else by the rule its text prints, and a Stratagem by its id.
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
 * A datasheet's abilities and keyword rules, each with the summary its page shows: an ability VS Data keys (`vsDataId`,
 * which a reference sheet sets wherever VS Data links the ability) by that id in the sheet's rules version, a retired id
 * by the record replacing it, else by the rule its text prints or its owner's record of its name.
 */
export function datasheetSummaries(
  finder: RuleSummaryFinder,
  sheet: Pick<CanonicalDatasheet, 'catalogueId' | 'id' | 'abilities' | 'keywordRules'>,
) {
  const owner = datasheetOwner(sheet)
  return {
    abilities: sheet.abilities.map(
      (ability) =>
        (ability.vsDataId ? finder.byId(sheet.catalogueId, ability.vsDataId, { followRetired: true }) : null) ??
        (ability.description ? finder.rule(ability.description, { name: ability.name, id: ability.id, owner }) : null),
    ),
    keywordRules: sheet.keywordRules.map((keywordRule) => finder.keywordRule(keywordRule, owner)),
  }
}

/** A mission card's summary, then each award's and action's, as `MissionCardReference` shows them. */
export const missionCardSummaries = (finder: RuleSummaryFinder, card: MissionCard) => ({
  card: finder.mission('mission-card', card.key),
  awards: (card.awards ?? []).map((award) => awardSummary(finder, award)),
  actions: (card.actions ?? []).map((action) => finder.mission('mission-action', action.id)),
})

/** Each entry with the summary beside it, where it has one. */
const withEach = <T extends object>(entries: readonly T[], found: readonly (RecordSummary | null)[]) =>
  entries.map((entry, at) => withSummary(entry, found[at] ?? null))

/**
 * An entry with its summary beside it, or marked as having none where its page shows none, so `withRuleSummaries` never
 * finds it a summary by its text alone that its page refuses.
 */
export const withSummary = <T extends object>(entry: T, summary: RecordSummary | null): T => ({
  ...entry,
  ruleSummary: summary && servedRuleSummary(summary),
})

/**
 * A detachment as agents read it: each of its rules with VS Data's summary of it, and each Enhancement with who may take
 * it (`bearers`, the corpus's), which the summary's Bearer line leaves out.
 */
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

/** A rules-document section with each rule's and clarification's summary, as its page shows them. */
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

/**
 * A summary as agents get it: its Markdown, then each open question, and a Stratagem's When, Target, Effect and
 * Restrictions apart where its summary is written in those parts.
 */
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
