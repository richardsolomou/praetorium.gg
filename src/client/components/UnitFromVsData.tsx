import { useQueries, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext } from 'react'
import type { RuleSummary, RuleSummaryBlock } from '../../contracts/rules'
import { catalogueEditionId } from '../../core/catalogueEdition'
import { isPatrolRule } from '../../core/combatPatrol'
import { remember } from '../../core/collections'
import { canonicalDetachmentName } from '../../core/detachmentName'
import { routeSlug } from '../../core/slug'
import type { VsDataInvulnerableSave, VsDataUnit, VsDataUnits } from '../../shared/vsData'
import { VS_DATA_INDEX, vsDataPart, type VsDataUnitIndex, vsDataPartOf } from '../../shared/vsDataParts'
import { ruleUnitsPartQuery, ruleUnitsQuery } from '../queries/references'
import { useAbilitySummaries, useSentRules } from '../ruleSummaries'
import { abilityParts, abilitySummaryIn, datasheetAbilitySummary, unitsInBook } from '../../shared/vsDataAbilities'
import { type Line, sharedLimitLines, transportLines, unitOption } from '../../shared/vsDataUnitLines'
import { isVsOnlyEntry, VS_ONLY_ENTRY } from '../../shared/vsDataPoints'

type PartAsked = { edition: string | null; part: string }
/** One part of a rules version's units: undefined while asked for, null where it could not be read, which `failed` says. */
type PartRead = { units: VsDataUnits | VsDataUnitIndex | null | undefined; failed: boolean }

const partKey = ({ edition, part }: PartAsked) => `${edition ?? ''}/${part}`

/** Reads the parts asked for (`vsDataPart`), so a page loads the factions it shows rather than every faction. */
function useUnitParts(asked: readonly PartAsked[]) {
  const client = useQueryClient()
  const parts = [...new Map(asked.map((each) => [partKey(each), each]))]
  const reads = useQueries({
    queries: parts.map(([, { edition, part }]) => {
      const query = ruleUnitsPartQuery(edition, part)
      // The whole holds no Combat Patrol's own rules, so their part never starts from it.
      if (isPatrolRule(part)) return query
      // Where the page holds the whole, as a roster's print pack reads it, a part starts from it, as fresh as it is.
      const whole = client.getQueryState<VsDataUnits>(ruleUnitsQuery(edition).queryKey)
      const units = whole?.data
      return units ? { ...query, initialData: () => vsDataPart(units, part), initialDataUpdatedAt: whole.dataUpdatedAt } : query
    }),
    combine: (answers): Record<string, PartRead> =>
      Object.fromEntries(
        answers.map(({ data, isPending, isError }, at) => [
          parts[at]![0],
          { units: data ?? (isPending ? undefined : null), failed: !data && isError },
        ]),
      ),
  })
  return useCallback((each: PartAsked): PartRead => reads[partKey(each)] ?? { units: undefined, failed: false }, [reads])
}

/**
 * What VS Data's roster and transport data say of one datasheet's unit: undefined while asked for, null where it has none.
 * Read by its entry in the book, then by the VS Data unit the sheet names (`Datasheet.vsUnitId`) where it gives one.
 */
export function useVsDataUnit(catalogueId: string, entryId: string, enabled = true, vsUnitId?: string): VsDataUnit | null | undefined {
  const { lookup } = useVsDataUnitLookup(catalogueId, enabled ? [{ book: catalogueId, entryId, vsUnitId }] : [])
  return enabled ? lookup(catalogueId, entryId, vsUnitId) : null
}

/**
 * `useVsDataUnit` for each of `picks`, read in the one rules version `catalogueId` is of: the unit an entry of a book, the
 * list's own or an ally's, names. `failed` says the read failed, which is not an answer that VS Data holds nothing.
 */
export function useVsDataUnitLookup(catalogueId: string, picks: readonly { book: string; entryId: string; vsUnitId?: string }[]) {
  const edition = catalogueEditionId(catalogueId)
  const readIndex = useUnitParts(picks.length ? [{ edition, part: VS_DATA_INDEX }] : [])
  const index = readIndex({ edition, part: VS_DATA_INDEX })
  const ids = index.units ? picks.map(({ book, entryId, vsUnitId }) => unitIdIn(bookOf(index.units!, book), entryId, vsUnitId)) : []
  const asked = ids.flatMap((id) => (id ? [{ edition, part: vsDataPartOf(id) }] : []))
  const readPart = useUnitParts(asked)
  const { units } = index
  const lookup = useCallback(
    (book: string, entryId: string, vsUnitId?: string): VsDataUnit | null | undefined => {
      if (!units) return units
      const id = unitIdIn(bookOf(units, book), entryId, vsUnitId)
      if (!id) return null
      const held = readPart({ edition, part: vsDataPartOf(id) }).units
      return held ? (vsDataUnitById(held as VsDataUnits, id) ?? null) : held
    },
    [units, readPart, edition],
  )
  return { lookup, failed: index.failed || asked.some((part) => readPart(part).failed) }
}

type ServedUnit = VsDataUnits['units'][string]
// Each answer's units by their own VS Data id, as the answer keys each by the entries that name it (`vsDataSummariesSteps`).
const unitsById = new WeakMap<VsDataUnits['units'], ReadonlyMap<string, ServedUnit>>()
/** A served unit by its own VS Data id, whichever entry the answer keys it by. */
export function vsDataUnitById(units: Pick<VsDataUnits, 'units'>, id: string): ServedUnit | undefined {
  const byId = remember(unitsById, units.units, () => new Map(Object.values(units.units).map((unit) => [unit.id, unit])))
  return byId.get(id)
}

/**
 * A datasheet's unit, by its VS Data id: by its entry in the book, else its own VS Data id, which the sheet names
 * (`vsUnitId`) or a VS pick's `vs:<id>` entry is, as an aliased unit picked that way, an ally or a migrated pick, is keyed
 * by its alias alone.
 */
const unitIdIn = (index: VsDataUnitIndex, entryId: string, vsUnitId?: string) =>
  index.units[entryId]?.id ?? vsUnitId ?? (isVsOnlyEntry(entryId) ? entryId.slice(VS_ONLY_ENTRY.length) : undefined)

/**
 * Whose abilities the rules texts inside it are, so one VS Data reaches only through their owner can be found: a
 * datasheet's catalogue and entry ids as `datasheetUnit` writes them, or a detachment as `detachmentRulesOwner` does.
 */
export const DatasheetUnit = createContext<string | null>(null)
export const datasheetUnit = (catalogueId: string, entryId: string) => `${catalogueId}#${entryId}`
/**
 * A detachment as the owner of its rules, enhancements and upgrades: VS Data names them `<faction>.<detachment>.<name>`,
 * by its own id where the catalogue knows it, as BSData's "Haloscreed Battleclade" is VS Data's `haloscreed-battle-clade`.
 */
export const detachmentRulesOwner = (catalogueId: string, factionSlug: string, detachmentSlug: string, vsDataId?: string) =>
  // Else by the name the rest give a detachment BSData spells otherwise, as its unfinished "Deathwatch Support (ITS NOT READY)".
  `${catalogueId}#@${vsDataId ?? `${factionSlug}.${routeSlug(canonicalDetachmentName(detachmentSlug))}`}`
/** The catalogue a `DatasheetUnit` owner is in, whose rules version its records are read in. */
export const ownerCatalogueId = (owner: string) => owner.slice(0, owner.indexOf('#'))
/** A faction as the owner of its army rules: VS Data names them `<faction>.<name>`. */
export const factionRulesOwner = (catalogueId: string, factionSlug: string) => `${catalogueId}#@${factionSlug}`

type OwnedRule = { catalogueId: string; subject: string; id?: string }
/**
 * For each rule, its rules version's units as its book reads them, with the abilities of the factions the rule can be
 * found in (`abilityParts`). Undefined while asked for, null for no rule or where a read failed.
 */
function useOwnerUnits(rules: readonly (OwnedRule | null)[]) {
  const readIndex = useUnitParts(
    rules.flatMap((rule) => (rule ? [{ edition: catalogueEditionId(rule.catalogueId), part: VS_DATA_INDEX }] : [])),
  )
  const located = rules.map((rule) => {
    if (!rule) return { units: null, parts: [] }
    const edition = catalogueEditionId(rule.catalogueId)
    const index = readIndex({ edition, part: VS_DATA_INDEX }).units
    if (!index) return { units: index, parts: [] }
    const units = bookOf(index, rule.catalogueId)
    return { units, parts: abilityParts(units, rule.subject, rule.id).map((part) => ({ edition, part })) }
  })
  const readPart = useUnitParts(located.flatMap(({ parts }) => parts))
  return located.map(({ units, parts }) => {
    if (!units) return units
    const held = [...new Set(parts.map((part) => readPart(part).units))]
    if (held.includes(undefined)) return undefined
    if (held.includes(null)) return null
    const [first, ...others] = held.map((part) => part!.abilities)
    return { ...units, abilities: others.length ? Object.assign({}, first, ...others) : (first ?? {}) }
  })
}

/**
 * The summary of an ability of the datasheet or detachment around it, by the ability's name: how a rule whose text only
 * BSData prints reaches its VS Data record. Undefined while asked for, null where there is none or no owner around it.
 */
export function useUnitAbilitySummary(name: string | undefined, enabled: boolean, id?: string): RuleSummary | null | undefined {
  const [catalogueId = '', subject = ''] = useContext(DatasheetUnit)?.split('#') ?? []
  const [units] = useOwnerUnits([enabled && subject && name ? { catalogueId, subject, id } : null])
  if (!units) return units
  return name ? abilitySummaryIn(units, subject, name, id) : null
}

/**
 * The summary of the rule of this name the datasheet or detachment around it owns: its owner's record of the name, or
 * its faction's (`datasheetAbilitySummary`), or first the record VS Data ties its BSData `id` to, as a chapter's
 * datasheet holds the Space Marines faction abilities. Undefined while asked for, null where there is none.
 */
export function useDatasheetAbilitySummary(name: string | undefined, id?: string): RuleSummary | null | undefined {
  const [catalogueId = '', subject = ''] = useContext(DatasheetUnit)?.split('#') ?? []
  const [units] = useOwnerUnits([subject && name ? { catalogueId, subject, id } : null])
  return units ? datasheetAbilitySummary(units, subject, id, name) : units
}

// Each loaded answer's view from each book, as every rule a page draws reads the same few.
const books = new WeakMap<VsDataUnitIndex, Map<string, VsDataUnitIndex>>()
const bookOf = (units: VsDataUnitIndex, catalogueId: string) => {
  const ofBook = books.get(units) ?? new Map<string, VsDataUnitIndex>()
  books.set(units, ofBook)
  return remember(ofBook, catalogueId, () => unitsInBook(units, catalogueId))
}

/** A rule as `RuleText` reads it: its words, the `DatasheetUnit` owner around it, and its name and BSData id. */
export type SourcedRule = { text: string; owner: string | null; name?: string; abilityId?: string }

/**
 * The summary of each rule as `RuleText` shows it: its owner's record by its id or name (`datasheetAbilitySummary`), else
 * the core ability of its name. A rule with no name reads none, as its words name no record. Undefined while asked for,
 * null where there is none.
 */
export function useSourcedRuleSummaries(rules: readonly SourcedRule[]): (RuleSummary | null | undefined)[] {
  const asked = rules.map(({ owner, name, abilityId }) => {
    const [catalogueId = '', subject = ''] = owner?.split('#') ?? []
    return subject && name ? { catalogueId, subject, id: abilityId } : null
  })
  const owners = useOwnerUnits(asked)
  const owns = rules.map(({ name }, at) => {
    const units = owners[at]
    return units ? datasheetAbilitySummary(units, asked[at]!.subject, asked[at]!.id, name) : units
  })
  const unowned = rules.flatMap((rule, at) => (rule.name && owns[at] === null ? [{ name: rule.name }] : []))
  const core = useAbilitySummaries(unowned)
  return rules.map((rule, at) => {
    const own = owns[at]
    if (own === undefined) return undefined
    return own ?? (rule.name ? core({ name: rule.name }) : null)
  })
}

/** Abilities by VS Data id in one rules version: undefined while asked for, null for one it does not publish. */
function useAbilitiesById(edition: string | null, ids: readonly string[]) {
  const read = useUnitParts(ids.map((id) => ({ edition, part: vsDataPartOf(id) })))
  return (id: string): RuleSummary | null | undefined | 'failed' => {
    const { units, failed } = read({ edition, part: vsDataPartOf(id) })
    return failed ? 'failed' : units && (units.abilities[id] ?? null)
  }
}

/**
 * `useAbilitiesById` in the rules version `catalogueId` is of, then in the current one for each it does not publish or,
 * with `orUnread`, could not be read for. One the page was sent with (`sendAbilityText`) shows until it is read.
 */
function useAbilitiesThenCurrent(catalogueId: string, ids: readonly (string | undefined)[], orUnread: boolean) {
  const edition = catalogueEditionId(catalogueId)
  const wanted = ids.filter((id): id is string => Boolean(id))
  const own = useAbilitiesById(edition, wanted)
  const isUnpublished = (id: string) => edition !== null && (own(id) === null || (orUnread && own(id) === 'failed'))
  const current = useAbilitiesById(null, wanted.filter(isUnpublished))
  const sent = useSentRules(edition)
  return (id: string) => {
    if (!id) return null
    const read = isUnpublished(id) ? current(id) : own(id)
    return read === undefined || read === 'failed' ? (sent?.[id] ?? read) : read
  }
}

/**
 * The summaries of rules by VS Data id in the rules version `catalogueId` is of, then in the current one, as a rules
 * version plays a card its own release does not publish as the current release does. Each is undefined while asked for,
 * null where there is none. Only for the `ids` given, whose factions' parts it reads.
 */
export function useVsDataSummaries(catalogueId: string, ids: readonly (string | undefined)[]) {
  // A rules version that could not be read is asked of the current one too, as a battle's alert with blank words reads
  // the summary the current release gives its record (`reminderRuleSummary`).
  const read = useAbilitiesThenCurrent(catalogueId, ids, true)
  return (id: string): RuleSummary | null | undefined => {
    const summary = read(id)
    return summary === 'failed' ? null : summary
  }
}

/**
 * One rule's summary by VS Data id in the rules version `catalogueId` is of, then in the current one, as
 * `useVsDataSummaries` reads it, but `'failed'` where a rules version it needed could not be read and nothing else asked:
 * a caller falls back to another reading only where the record is known to be unpublished.
 */
export const useVsDataSummaryRead = (catalogueId: string, id: string) => useAbilitiesThenCurrent(catalogueId, [id], false)(id)

/** What an invulnerable save applies to, as "Against ranged attacks", or nothing where it applies to every attack. */
export const invulnerableSaveScope = (save: Pick<VsDataInvulnerableSave, 'against'>) =>
  save.against ? `Against ${save.against} attacks` : null

/** Each option a unit's models take, in Praetorium's words, then each limit several of them share, said once. */
export const unitOptions = (unit: VsDataUnit): RuleSummaryBlock[][] => [
  ...unit.options.map((option) => unitOption(option, unit.sharedLimits)),
  ...sharedLimitLines(unit.sharedLimits).map((limit) => [{ paragraph: [{ text: limit }] }]),
]

/**
 * What a transport can carry, as lines, its keywords in bold, naming the wargear or model that changes it as the release
 * reader named it; its Firing Deck is its core ability's.
 */
export const unitTransport = (unit: VsDataUnit): Line[] =>
  unit.transport ? transportLines(unit.transport, (piece) => piece.wargear ?? piece.model) : []
