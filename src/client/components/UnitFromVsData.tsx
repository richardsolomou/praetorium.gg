import { useQueries, useQuery } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useMemo } from 'react'
import type { RuleSummary, RuleSummaryBlock } from '../../contracts/rules'
import { catalogueEditionId } from '../../core/catalogueEdition'
import { remember } from '../../core/collections'
import { canonicalDetachmentName } from '../../core/detachmentName'
import { routeSlug } from '../../core/slug'
import type { VsDataInvulnerableSave, VsDataUnit, VsDataUnits } from '../../shared/vsData'
import { ruleUnitsQuery } from '../queries/references'
import { useAbilitySummaries } from '../ruleSummaries'
import { abilitySummaryIn, datasheetAbilitySummary, unitsInBook } from '../../shared/vsDataAbilities'
import { bold, counted, line, type Line, listed } from '../../shared/vsDataUnitLines'
import { isVsOnlyEntry, VS_ONLY_ENTRY } from '../../shared/vsDataPoints'

/**
 * What VS Data's roster and transport data say of one datasheet's unit: undefined while asked for, null where it has none.
 * Read by its entry in the book, then by the VS Data unit the sheet names (`Datasheet.vsUnitId`) where it gives one.
 */
export function useVsDataUnit(catalogueId: string, entryId: string, enabled = true, vsUnitId?: string): VsDataUnit | null | undefined {
  return unitIn(useVsDataUnits(catalogueId, enabled), entryId, vsUnitId)
}

/**
 * `useVsDataUnit` for any pick of a list, from the one answer for its rules version: the unit an entry of a book, the
 * list's own or an ally's, names. `failed` says the read failed, which is not an answer that VS Data holds nothing.
 */
export function useVsDataUnitLookup(catalogueId: string, enabled = true) {
  const { units, failed } = useEditionAnswer(catalogueEditionId(catalogueId), enabled)
  const lookup = useCallback((book: string, entryId: string) => unitIn(units && bookOf(units, book), entryId), [units])
  return { lookup, failed }
}

/** The VS Data units of the rules version `catalogueId` is of, as its book reads them (`unitsInBook`). */
function useVsDataUnits(catalogueId: string, enabled: boolean): VsDataUnits | null | undefined {
  const units = useEditionUnits(catalogueEditionId(catalogueId), enabled)
  return useMemo(() => (units ? unitsInBook(units, catalogueId) : units), [units, catalogueId])
}

/** A rules version's VS Data units and abilities, the current one's where `edition` is null. */
function useEditionUnits(edition: string | null, enabled: boolean): VsDataUnits | null | undefined {
  return useEditionAnswer(edition, enabled).units
}

/** `useEditionUnits`, and whether its read failed with nothing cached, which is not an answer that it holds nothing. */
function useEditionAnswer(edition: string | null, enabled: boolean) {
  const { data, isPending, isError } = useQuery({ ...ruleUnitsQuery(edition), enabled })
  if (!enabled) return { units: null, failed: false }
  return { units: data ?? (isPending ? undefined : null), failed: !data && isError }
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
 * A datasheet's unit: by its entry in the book, then by its own VS Data id, which the sheet names (`vsUnitId`) or a VS
 * pick's `vs:<id>` entry is, as an aliased unit picked that way, an ally or a migrated pick, is keyed by its alias alone.
 */
function unitIn(units: VsDataUnits | null | undefined, entryId: string, vsUnitId?: string) {
  if (units === undefined) return undefined
  const id = vsUnitId ?? (isVsOnlyEntry(entryId) ? entryId.slice(VS_ONLY_ENTRY.length) : undefined)
  return units?.units[entryId] ?? (units && id ? vsDataUnitById(units, id) : undefined) ?? null
}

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

/**
 * The summary of an ability of the datasheet or detachment around it, by the ability's name: how a rule whose text only
 * BSData prints reaches its VS Data record. Undefined while asked for, null where there is none or no owner around it.
 */
export function useUnitAbilitySummary(name: string | undefined, enabled: boolean, id?: string): RuleSummary | null | undefined {
  const [catalogueId = '', subject = ''] = useContext(DatasheetUnit)?.split('#') ?? []
  const units = useVsDataUnits(catalogueId, enabled && Boolean(subject && name))
  if (units === undefined) return undefined
  return units && name ? abilitySummaryIn(units, subject, name, id) : null
}

/**
 * The summary of the rule of this name the datasheet or detachment around it owns: its owner's record of the name, or
 * its faction's (`datasheetAbilitySummary`), or first the record VS Data ties its BSData `id` to, as a chapter's
 * datasheet holds the Space Marines faction abilities. Undefined while asked for, null where there is none.
 */
export function useDatasheetAbilitySummary(name: string | undefined, id?: string): RuleSummary | null | undefined {
  const [catalogueId = '', subject = ''] = useContext(DatasheetUnit)?.split('#') ?? []
  const units = useVsDataUnits(catalogueId, Boolean(subject && name))
  if (units === undefined) return undefined
  return datasheetAbilitySummary(units, subject, id, [], name)
}

// Each loaded answer's view from each book, as every rule a page draws reads the same few.
const books = new WeakMap<VsDataUnits, Map<string, VsDataUnits>>()
const bookOf = (units: VsDataUnits, catalogueId: string) => {
  const ofBook = books.get(units) ?? new Map<string, VsDataUnits>()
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
  const read = rules.map((rule) => {
    const [catalogueId = '', subject = ''] = rule.owner?.split('#') ?? []
    return { rule, catalogueId, subject, withUnits: Boolean(subject && rule.name) }
  })
  const catalogues = [...new Set(read.flatMap(({ catalogueId, withUnits }) => (withUnits ? [catalogueId] : [])))]
  const answers = useQueries({ queries: catalogues.map((catalogueId) => ruleUnitsQuery(catalogueEditionId(catalogueId))) })
  const owns = read.map(({ rule, catalogueId, subject, withUnits }) => {
    const answer = withUnits ? answers[catalogues.indexOf(catalogueId)] : undefined
    const units = answer?.data ? bookOf(answer.data, catalogueId) : answer?.isPending ? undefined : null
    return units === undefined ? undefined : datasheetAbilitySummary(units, subject, rule.abilityId, [], rule.name)
  })
  const unowned = rules.flatMap((rule, at) => (rule.name && owns[at] === null ? [{ name: rule.name }] : []))
  const core = useAbilitySummaries(unowned)
  return rules.map((rule, at) => {
    const own = owns[at]
    if (own === undefined) return undefined
    return own ?? (rule.name ? core({ name: rule.name }) : null)
  })
}

/**
 * The summaries of rules by VS Data id in the rules version `catalogueId` is of, then in the current one, as a rules
 * version plays a card its own release does not publish as the current release does. Each is undefined while asked for,
 * null where there is none.
 */
export function useVsDataSummaries(catalogueId: string, ids: readonly (string | undefined)[]) {
  const wanted = ids.filter((id): id is string => Boolean(id))
  const edition = catalogueEditionId(catalogueId)
  const own = useEditionUnits(edition, wanted.length > 0)
  // A rules version that could not be read is asked of the current one too, as a battle's alert with blank words reads
  // the summary the current release gives its record (`reminderRuleSummary`).
  const unpublished = edition !== null && own !== undefined && wanted.some((id) => !own?.abilities[id])
  const current = useEditionUnits(null, unpublished)
  return (id: string): RuleSummary | null | undefined => {
    if (own === undefined) return undefined
    const summary = own?.abilities[id]
    if (summary || !unpublished) return summary ?? null
    return current === undefined ? undefined : (current?.abilities[id] ?? null)
  }
}

/**
 * One rule's summary by VS Data id in the rules version `catalogueId` is of, then in the current one, as
 * `useVsDataSummaries` reads it, but `'failed'` where a rules version it needed could not be read and nothing else asked:
 * a caller falls back to another reading only where the record is known to be unpublished.
 */
export const useVsDataSummaryRead = (catalogueId: string, id: string) => useVsDataSummaryReads(catalogueId, [id])(id)

function useVsDataSummaryReads(catalogueId: string, ids: readonly (string | undefined)[]) {
  const wanted = ids.filter((id): id is string => Boolean(id))
  const edition = catalogueEditionId(catalogueId)
  const own = useEditionAnswer(edition, wanted.length > 0)
  // Only an answer read is known to lack a record; a failed read sends nothing on to the current rules version.
  const ownUnits = own.units
  const unpublished = edition !== null && Boolean(ownUnits) && wanted.some((id) => !ownUnits?.abilities[id])
  const current = useEditionAnswer(null, unpublished)
  return (id: string): RuleSummary | null | undefined | 'failed' => {
    if (own.failed) return 'failed'
    if (ownUnits === undefined) return undefined
    const summary = ownUnits?.abilities[id]
    if (summary || !unpublished) return summary ?? null
    if (current.failed) return 'failed'
    return current.units === undefined ? undefined : (current.units?.abilities[id] ?? null)
  }
}

/** What an invulnerable save applies to, as "Against ranged attacks", or nothing where it applies to every attack. */
export const invulnerableSaveScope = (save: Pick<VsDataInvulnerableSave, 'against'>) =>
  save.against ? `Against ${save.against} attacks` : null

/** One option a unit's models take, in Praetorium's words: what it allows, then a short list of the limits on its choices. */
export function unitOption(option: VsDataUnit['options'][number]): RuleSummaryBlock[] {
  const who = option.carrier
    ? option.perModels
      ? `For every ${option.perModels} models, 1 ${option.carrier}`
      : `Each ${option.carrier}`
    : 'The unit'
  // Semicolons keep a choice of several pieces, as "Holy fire and Plasma gun", from reading as separate choices.
  const comma = option.choices.some((choice) => choice.includes(' and ')) ? ';' : ','
  const how =
    option.choose.max > 1
      ? [`up to ${option.choose.max} of `, ...listed(option.choices, 'and', comma)]
      : listed(option.choices, 'or', comma)
  const routes = (option.via ?? []).flatMap((via) => [
    ', or of a ',
    ...listed(via.choices),
    ' it takes in place of ',
    ...listed(counted(via.replaces), 'and'),
  ])
  const instead = option.replaces?.length ? [' in place of ', ...listed(counted(option.replaces), 'and'), ...routes] : []
  const limits = (option.caps ?? []).map((cap) =>
    line(
      `At most ${cap.max} `,
      ...listed(cap.choices),
      `${cap.perModels ? ` for every ${cap.perModels} models` : ''}${cap.shared ? ', across the unit’s options' : ''}.`,
    ),
  )
  return [
    { paragraph: line(`${who} ${option.choose.min ? 'takes' : 'can take'} `, how, instead, '.') },
    ...(limits.length ? [{ list: 'unordered' as const, items: limits }] : []),
  ]
}

/** Each option a unit's models take, in Praetorium's words. */
export const unitOptions = (unit: VsDataUnit) => unit.options.map(unitOption)

/** What a transport can carry, as lines, its keywords in bold; its Firing Deck is its core ability's. */
export function unitTransport(unit: VsDataUnit): Line[] {
  const transport = unit.transport
  if (!transport) return []
  const selectors = (names: readonly string[]) => listed(names.map(bold))
  const moreWounds = (wounds: number | undefined) =>
    wounds === undefined ? '' : ` with more than ${wounds} Wound${wounds === 1 ? '' : 's'}`
  const loads = (transport.loads ?? []).map((load) =>
    line(
      ...listed(
        load.map((pool) => {
          const each = pool.count === 'models' ? 'model' : 'unit'
          return line(`${pool.limit} `, selectors(pool.selectors), ` ${pool.limit === 1 ? each : `${each}s`}`)
        }),
        'and',
      ),
    ),
  )
  return [
    ...(loads.length ? [line('Carries ', ...listed(loads), '.')] : []),
    ...(transport.excluded ?? []).map(({ selectors: named, moreWoundsThan, except }) =>
      line(
        'Cannot carry ',
        ...(named?.length ? [...selectors(named), ' models'] : ['models']),
        moreWounds(moreWoundsThan),
        ...(except?.length ? [', except ', ...selectors(except), ' models'] : []),
        '.',
      ),
    ),
    ...(transport.space ?? []).map((space) =>
      line(
        space.selectors?.length ? [...selectors(space.selectors), ' models'] : 'Each model',
        moreWounds(space.moreWoundsThan),
        space.selectors?.length ? ' take' : ' takes',
        ` the space of ${space.size} models.`,
      ),
    ),
  ]
}
