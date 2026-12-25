import fs from 'node:fs'
import path from 'node:path'
import { RecentlyUsed, remember } from '../core/collections'
import { isPatrolRule } from '../core/combatPatrol'
import { routeSlug } from '../core/slug'
import { KEYWORD_RECORD_KINDS, keywordRecordKey } from '../core/datasheet'
import {
  MISSION_SUMMARIES,
  RULE_SUMMARIES,
  type RuleDocument,
  type RuleSummaries,
  type RuleSummary,
  type RuleSummaryInline,
  type RuleSummaryLink,
  type RuleSummaryParts,
} from '../contracts/rules'
import { spannedParagraph, type SummaryBlock, type SummaryInline, summaryBlocks } from '../core/summaryMarkdown'
import type { Steps } from '../shared/steps'
import { idsIn, VS_ONLY_ENTRY } from '../shared/vsDataPoints'
import {
  type BsdataRecords,
  vsDataIndex,
  vsDataKey,
  type VsDataAttribution,
  type VsDataSummariesFile,
  type VsDataUnits,
  vsDataSummariesSchema,
} from '../shared/vsData'
import { bsdataRecordsIn } from './bsdataRecords'
import { readCatalogueComposition } from './catalogueComposition'
import { legacyUnitIds } from './vsDataPoints'

/** An alias naming a VS Data id, rather than another source's, such as `bsdata.` or `gdc.`. */
const isVsDataId = (alias: string) => !/^(bsdata|gdc)\./.test(alias)

export const NO_RULE_SUMMARIES: RuleSummaries = { records: {}, texts: {}, entries: {} }

/**
 * Keyed by profile id, or `<datasheet>/<id>` where the profile is another ability on each datasheet; an empty value
 * marks a datasheet whose own record is no ability or is frozen as having none, never falling back to the id's.
 */
export function abilityAliases(records: BsdataRecords, summarized: (key: string) => boolean): Record<string, string> {
  const ability = (key: string) => (key.startsWith('ability:') && summarized(key) ? key.slice('ability:'.length) : undefined)
  return {
    ...Object.fromEntries(Object.entries(records.byId).flatMap(([id, key]) => (ability(key) ? [[id, ability(key)!] as const] : []))),
    ...Object.fromEntries(
      Object.entries(records.bySheet).flatMap(([sheet, key]) =>
        key === null ? [[sheet, ''] as const] : summarized(key) ? [[sheet, ability(key) ?? ''] as const] : [],
      ),
    ),
  }
}

export type VsDataSummaries = {
  /** The base first. */
  editions: string[]
  /** Only `MISSION_SUMMARIES` and `RULE_SUMMARIES` read anything, both from the current rules version, by `kind:id`. */
  summariesIn: (file: string) => RuleSummaries
  forget: (edition: string) => void
  /**
   * A key for a caller's own weak cache, held until the version is forgotten; null for a version no release summarizes.
   */
  holderOf: (edition: string | null) => object | null
  editionOfFile: (file: string) => string | null
  /** The current rules version's, by `kind:id`, which a keyword's tooltip and a summary naming the ability show. */
  abilities: () => Record<string, RuleSummary>
  /**
   * By `kind:id`, whole rules only, which a granted ability's chip, such as Benefit of Cover, may name where no ability
   * summary does.
   */
  coreRules: () => Record<string, RuleSummary>
  /** Once each, for the Sources page to credit. */
  attributions: () => VsDataAttribution[]
  /** The current rules version where null; null for a key without a summary. */
  summariesByKey: (edition: string | null, keys: readonly string[]) => Record<string, RuleSummary | null>
  /** The current rules version where null; none for one without a release. */
  unitsIn: (edition: string | null) => VsDataUnits
  /** By `patrolRuleId`, which `unitsIn` leaves out as no other list reads one. */
  patrolRulesIn: (edition: string | null) => Record<string, RuleSummary>
  /** `unitsIn` with each ability as its record's `kind:id`. */
  recordsIn: (edition: string | null) => VsDataRecords | null
}

type Version = {
  edition: string
  summaries: Map<string, RuleSummary>
  /** The record each retired key reads as. */
  redirects: Readonly<Record<string, string>>
  units: VsDataUnits
  records: VsDataRecords
}

export type VsDataRecords = Omit<VsDataUnits, 'abilities'> & { abilities: Record<string, string> }

/** Each release is read only once a rule of its version is asked for, as a server mostly serves the current one. */
export function* vsDataSummariesSteps(
  directory: string,
  documents: readonly RuleDocument[],
  touched?: (edition: string) => void,
): Steps<VsDataSummaries | null> {
  const folder = path.join(directory, 'summaries')
  const order = (readCatalogueComposition(directory)?.editions ?? []).toSorted(
    (left, right) => Number(right.base ?? false) - Number(left.base ?? false),
  )
  // A snapshot published before each file was named for its rules version holds other files here, which name none.
  const releaseOf = (entry: (typeof order)[number]) => entry.summaries ?? entry.edition.id
  const held = order.filter((entry) => fs.existsSync(path.join(folder, `${releaseOf(entry)}.json`)))
  const baseOf = (edition: string) => held.find((candidate) => candidate.edition.id === edition)?.base
  if (!held.length) return null
  const release = (edition: string) => {
    const entry = held.find((candidate) => candidate.edition.id === edition)
    const parsed = entry && vsDataSummariesSchema.safeParse(readJson(path.join(folder, `${releaseOf(entry)}.json`)))
    return parsed && parsed.success ? parsed.data : null
  }
  const links = ruleLinks(documents)
  yield
  // Read ahead, as the first read of nearly anything asks for the current release.
  let first: { edition: string; file: ReturnType<typeof release> } | undefined = {
    edition: held[0]!.edition.id,
    file: release(held[0]!.edition.id),
  }
  const versions = new Map<string, Version | null>()
  const versionOf = (edition: string) => {
    touched?.(edition)
    return remember(versions, edition, () => {
      const file = first?.edition === edition ? first.file : release(edition)
      first = undefined
      if (!file) return null
      const index = vsDataIndex(file.entries)
      // A weapon or core ability has no rules entry of its own, so it links to the core rule that prints it.
      const link = (target: { kind: string; id: string }) =>
        target.kind === 'core-rule' || ABILITY_KINDS.includes(target.kind) ? links.get(target.id) : undefined
      const abilities = new Set(file.records.flatMap((record) => (ABILITY_KINDS.includes(record.kind) ? [vsDataKey(record)] : [])))
      const summaries = new Map(file.records.map((record) => [vsDataKey(record), summaryOf(record, link, abilities)]))
      const abilitySummaries = [...summaries].filter(([key]) => key.startsWith('ability:'))
      const bsdata = bsdataRecordsIn(file, baseOf(edition) ? null : edition)
      // By VS Data id, and by each former id an ability is aliased under, as Cogbound Alliance is by the Mechanicus
      // Allies the detachment prints.
      const abilitiesBy = <T>(value: (ability: (typeof abilitySummaries)[number]) => T) =>
        Object.fromEntries([
          ...abilitySummaries.flatMap((ability) =>
            (file.entries[ability[0]] ?? []).filter(isVsDataId).map((id) => [id, value(ability)] as const),
          ),
          // Last, so an ability's own id wins over another's former one.
          ...abilitySummaries.map((ability) => [ability[0].slice('ability:'.length), value(ability)] as const),
        ])
      const servedUnit = (id: string, unit: (typeof file.units)[string]) => ({
        ...unit,
        id,
        ...(unit.invulnerableSaves
          ? {
              invulnerableSaves: unit.invulnerableSaves.map((save) => {
                const summary = save.condition ? summaries.get(`unit-profile:${save.condition}`) : undefined
                return summary ? { ...save, summary } : save
              }),
            }
          : {}),
      })
      // BSData aliases name an entry id with dots for dashes; a datasheet one book reads as another unit, as a chaos
      // book's Library Titan, keeps that unit under `<book>/<datasheet>` (`unitsInBook`).
      const keyed = [
        ...Object.entries(file.units).flatMap(([id, unit]) =>
          index
            .aliasesOf({ kind: 'unit', id })
            .filter((alias) => alias.startsWith('bsdata.'))
            .map((alias) => [alias.slice('bsdata.'.length).replaceAll('.', '-'), servedUnit(id, unit)] as const),
        ),
        ...[...idsIn(legacyUnitIds, baseOf(edition) ? null : edition)].flatMap(([key, id]) => {
          const unit = key.includes('/') ? file.units[id] : undefined
          return unit ? [[key, servedUnit(id, unit)] as const] : []
        }),
      ]
      // One only VS Data defines is under the entry a VS pick holds it by (`vs:<id>`); the rest are found by their own
      // id through the entries above (`unitById`), so the answer holds each unit's data once.
      const keyedIds = new Set(keyed.map(([, unit]) => unit.id))
      const units = {
        units: Object.fromEntries([
          ...keyed,
          ...Object.entries(file.units).flatMap(([id, unit]) =>
            keyedIds.has(id) ? [] : [[`${VS_ONLY_ENTRY}${id}`, servedUnit(id, unit)] as const],
          ),
        ]),
        abilities: abilitiesBy(([, summary]) => summary),
        aliases: abilityAliases(bsdata, (key) => summaries.has(key)),
        // A catalogue can name a faction as VS Data does but under another id, as its Adeptus Titanicus is
        // `titan-legions`; a name that is itself an id, as Aeldari is, stays that faction's.
        factions: Object.fromEntries(
          Object.entries(file.factions).flatMap(([name, id]) =>
            routeSlug(name) === id || Object.values(file.factions).includes(routeSlug(name)) ? [] : [[routeSlug(name), id] as const],
          ),
        ),
      }
      return {
        edition,
        units,
        records: { ...units, abilities: abilitiesBy(([key]) => key) },
        summaries,
        redirects: file.redirects ?? {},
      }
    })
  }
  yield
  const answers = new RecentlyUsed<string, RuleSummaries>(16)
  return {
    editions: held.map((entry) => entry.edition.id),
    abilities: () =>
      Object.fromEntries(
        [...(versionOf(held[0]!.edition.id)?.summaries ?? [])].filter(([key]) => ABILITY_KINDS.some((kind) => key.startsWith(`${kind}:`))),
      ),
    coreRules: () =>
      Object.fromEntries(
        [...(versionOf(held[0]!.edition.id)?.summaries ?? [])].filter(([key]) => key.startsWith('core-rule:') && !key.includes('.')),
      ),
    // Read without keeping the versions, as only the Sources page asks.
    attributions: () => [
      ...new Map(
        held
          .flatMap((entry) => release(entry.edition.id)?.attributions ?? [])
          .map((credit) => [`${credit.credit} ${credit.licence}`, credit]),
      ).values(),
    ],
    summariesByKey: (edition, keys) => {
      const id = edition ?? held[0]!.edition.id
      const version = held.some((entry) => entry.edition.id === id) ? versionOf(id) : undefined
      const summaryOfKey = (key: string) => version?.summaries.get(key) ?? version?.summaries.get(version.redirects[key] ?? '') ?? null
      return Object.fromEntries(keys.map((key) => [key, summaryOfKey(key)]))
    },
    unitsIn: (edition) => {
      const id = edition ?? held[0]!.edition.id
      return (held.some((entry) => entry.edition.id === id) && versionOf(id)?.units) || { units: {}, abilities: {}, aliases: {} }
    },
    patrolRulesIn: (edition) => {
      const id = edition ?? held[0]!.edition.id
      const version = held.some((entry) => entry.edition.id === id) ? versionOf(id) : null
      return Object.fromEntries([...(version?.summaries ?? [])].filter(([key]) => isPatrolRule(key)))
    },
    recordsIn: (edition) => {
      const id = edition ?? held[0]!.edition.id
      return (held.some((entry) => entry.edition.id === id) && versionOf(id)?.records) || null
    },
    summariesIn: (id) => {
      if (id === MISSION_SUMMARIES || id === RULE_SUMMARIES) {
        const version = versionOf(held[0]!.edition.id)
        const kinds = id === MISSION_SUMMARIES ? MISSION_KINDS : ['core-rule:']
        return version ? remember(answers, id, () => summariesOfKinds(version.summaries, kinds)) : NO_RULE_SUMMARIES
      }
      return NO_RULE_SUMMARIES
    },
    forget: (edition) => {
      versions.delete(edition)
      if (edition === held[0]!.edition.id) for (const id of [MISSION_SUMMARIES, RULE_SUMMARIES]) answers.delete(id)
    },
    holderOf: (edition) => {
      const id = edition ?? held[0]!.edition.id
      return (held.some((entry) => entry.edition.id === id) && versionOf(id)) || null
    },
    editionOfFile: (file) => (file === MISSION_SUMMARIES || file === RULE_SUMMARIES ? held[0]!.edition.id : null),
  }
}

const MISSION_KINDS = ['mission-card:', 'mission-award:', 'mission-action:', 'mission-twist:']

function summariesOfKinds(summaries: ReadonlyMap<string, RuleSummary>, kinds: readonly string[]): RuleSummaries {
  const records = [...summaries].filter(([key]) => kinds.some((kind) => key.startsWith(kind)))
  return { records: Object.fromEntries(records), texts: {}, entries: {} }
}

/**
 * The base rules version's by default, or that of the rules version VS Data folded it into; null where the snapshot
 * holds none for it.
 */
export function readVsDataRelease(directory: string, edition?: string): VsDataSummariesFile | null {
  const entry = readCatalogueComposition(directory)?.editions.find((candidate) =>
    edition ? candidate.edition.id === edition : candidate.base,
  )
  const id = entry?.summaries ?? entry?.edition.id ?? edition
  const file = id ? path.join(directory, 'summaries', `${id}.json`) : null
  if (!file || !fs.existsSync(file)) return null
  const parsed = vsDataSummariesSchema.safeParse(readJson(file))
  return parsed.success ? parsed.data : null
}

const ABILITY_KINDS: readonly string[] = KEYWORD_RECORD_KINDS

function summaryOf(
  { summary, spans, questions, parts, source, citations, provisional }: VsDataSummariesFile['records'][number],
  link: (target: { kind: string; id: string }) => RuleSummaryLink | undefined,
  abilities: ReadonlySet<string>,
): RuleSummary {
  const runs = (inlines: SummaryInline[]) => inlines.flatMap((inline) => served(inline, link, abilities))
  const shown = (blocks: SummaryBlock[]) =>
    blocks.map((block) =>
      'paragraph' in block ? { paragraph: runs(block.paragraph) } : { list: block.list, items: block.items.map(runs) },
    )
  // What the summary was checked against travels with it, for whoever credits its sources.
  const checked = {
    ...(source ? { source } : {}),
    ...(citations?.length ? { citations } : {}),
    ...(provisional ? { provisional } : {}),
  }
  if (!parts) return { blocks: shown(spans.length ? [spannedParagraph(summary, spans)] : summaryBlocks(summary)), questions, ...checked }
  const shownParts: RuleSummaryParts = {
    when: shown(summaryBlocks(parts.when)),
    target: shown(summaryBlocks(parts.target)),
    effect: shown(summaryBlocks(parts.effect)),
    ...(parts.restrictions ? { restrictions: shown(summaryBlocks(parts.restrictions)) } : {}),
  }
  return { parts: shownParts, questions, ...checked }
}

/**
 * A summary prints a weapon ability in brackets, as the cards do, often without naming it, so a bracketed name in plain
 * text is served as one too.
 */
function served(
  { text, bold, target }: SummaryInline,
  link: (target: { kind: string; id: string }) => RuleSummaryLink | undefined,
  abilities: ReadonlySet<string>,
): RuleSummaryInline[] {
  const emphasis = bold ? { bold: true as const } : {}
  if (target) {
    const to = link(target)
    const ability = abilities.has(vsDataKey(target)) ? vsDataKey(target) : bracketedAbility(text.replace(/^\[|\]$/g, ''), abilities)
    return [{ text, ...emphasis, ...(to ? { link: to } : {}), ...(ability ? { ability } : {}) }]
  }
  const runs: RuleSummaryInline[] = []
  let read = 0
  for (const match of text.matchAll(/\[([^[\]]+)\]/g)) {
    const ability = bracketedAbility(match[1]!, abilities)
    if (!ability) continue
    if (match.index > read) runs.push({ text: text.slice(read, match.index), ...emphasis })
    const [kind, id] = ability.split(':') as [string, string]
    const to = link({ kind, id })
    runs.push({ text: match[0], ...emphasis, ...(to ? { link: to } : {}), ability })
    read = match.index + match[0].length
  }
  if (read < text.length) runs.push({ text: text.slice(read), ...emphasis })
  return runs
}

/** As `ANTI-INFANTRY 3+` or `SUSTAINED HITS D3`. */
function bracketedAbility(printed: string, abilities: ReadonlySet<string>) {
  return keywordRecordKey(printed, (key) => abilities.has(key)) ?? undefined
}

/** By VS Data id. */
function ruleLinks(documents: readonly RuleDocument[]) {
  const links = new Map<string, RuleSummaryLink>()
  for (const document of documents)
    for (const section of document.sections)
      for (const entry of section.entries)
        for (const { id, anchor } of [entry, ...entry.clarifications])
          if (!links.has(id)) links.set(id, { document: document.slug, section: section.slug, anchor })
  return links
}

const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8'))
