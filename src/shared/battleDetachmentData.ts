import { canonicalDetachmentName } from '../core/detachmentName'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { routeSlug } from '../core/slug'
import { joinKey } from '../core/text'
import type { LoadedCatalogue } from './catalogueIndex'
import { rulesReferencedIn } from './catalogueRules'
import { vsDetachmentPlayedStratagems } from './detachmentRecords'
import { rulesFaction, type LoadedRules } from './rules'
import { selectedDetachmentRules } from './selectedDetachmentRules'

type Recorded = NonNullable<ReturnType<typeof vsDetachmentPlayedStratagems>>

export type BattleDetachmentData = {
  index: Pick<LoadedCatalogue['index'], 'rules'>
  /**
   * Each Detachment option the book holds that VS Data records, by option ID: the catalogue's name for it and its
   * record's Stratagems as a battle plays them (`vsDetachmentPlayedStratagems`), wherever the rules file it.
   */
  records: Record<string, Recorded & { name: string }>
  live: NonNullable<ReturnType<LoadedRules['byDetachment']['get']>>
  details: NonNullable<ReturnType<LoadedRules['detachmentDetails']['get']>>
  core: LoadedRules['core']
  coreDetails: LoadedRules['coreDetails']
  dataslate: string | null
}

export function battleDetachmentData(
  loaded: Pick<LoadedCatalogue, 'index' | 'detachments' | 'vsRoster'>,
  rules: LoadedRules,
  catalogueId: string,
): BattleDetachmentData | null {
  const book = loaded.index.catalogues.get(catalogueId)
  if (!book) return null
  const rulesId = rulesFaction(rules, routeSlug(book.name))
  return {
    index: { rules: loaded.index.rules },
    records: Object.fromEntries(
      (loaded.detachments.get(catalogueId)?.options ?? []).flatMap((option) => {
        const recorded = vsDetachmentPlayedStratagems(loaded, rules, option.id)
        return recorded ? [[option.id, { name: option.name, ...recorded }] as const] : []
      }),
    ),
    live: rules.byDetachment.get(rulesId) ?? new Map(),
    details: rules.detachmentDetails.get(rulesId) ?? new Map(),
    core: rules.core,
    coreDetails: rules.coreDetails,
    dataslate: rules.dataslate,
  }
}

/**
 * The Stratagems an army plays from the Detachments it bought, named as its list was fielded with them
 * (`built.detachments`, the purchase authority), with the list's stored selections (`built.detachmentIds`) where the
 * request carries them. Each bought Detachment reads its VS Data record (`boughtOptionIds`), then any card the book's own
 * rules pool under its name that the record doesn't list, as a card a release prints but doesn't publish, so nothing the
 * cards offered is lost; one with no record reads the cards by name, as every army did before.
 */
export function selectedBattleDetachmentData(data: BattleDetachmentData, names: readonly string[], detachmentIds?: readonly string[]) {
  const options = boughtOptionIds(data, names, detachmentIds)
  const selected = names.map((name, at) => {
    const carded = selectedDetachmentRules([name], data.live, data.details)
    const record = recordOf(data, options[at])
    if (!record) return carded
    const played = new Set(record.stratagems.map((stratagem) => currentStratagemId(stratagem.key)))
    const written = new Set(record.written.map((card) => card.id))
    return {
      live: [...record.stratagems, ...carded.live.filter((stratagem) => !played.has(currentStratagemId(stratagem.key)))],
      written: [...record.written, ...carded.written.filter((card) => !written.has(currentStratagemId(card.id)))],
    }
  })
  const written = [...selected.flatMap((detachment) => detachment.written), ...data.coreDetails]
  return {
    dataslate: data.dataslate,
    stratagems: selected.flatMap((detachment) => detachment.live),
    core: data.core,
    written: written.map(({ id, type, description }) => ({ key: id, type, description })),
    keywordRules: rulesReferencedIn(
      data,
      written.map((stratagem) => stratagem.description),
    ),
  }
}

/** An option's record, never a name every object answers to, as a stored selection could be. */
const recordOf = (data: BattleDetachmentData, id: string | undefined) =>
  id !== undefined && Object.hasOwn(data.records, id) ? data.records[id] : undefined

const sameName = (one: string, other: string) =>
  routeSlug(one) === routeSlug(other) || joinKey(canonicalDetachmentName(one)) === joinKey(canonicalDetachmentName(other))

/**
 * The recorded option each bought Detachment is, by its name: among the list's stored selections the one of that name,
 * since a list can store one it doesn't buy; else the one in its place where the list bought every one it stored, as
 * after a rename; else, as for an older log or a request that names Detachments alone, the book's option of that name.
 * Undefined where none is, which reads the cards by name. A stored selection the names don't account for is never read.
 */
function boughtOptionIds(data: BattleDetachmentData, names: readonly string[], detachmentIds: readonly string[] = []) {
  const taken = new Set<string>()
  const claim = (id: string | undefined) => {
    if (id !== undefined) taken.add(id)
    return id
  }
  const named = (candidates: readonly string[], name: string) =>
    claim(
      candidates.find((id) => {
        const record = recordOf(data, id)
        return !taken.has(id) && record !== undefined && sameName(record.name, name)
      }),
    )
  const stored = names.map((name) => named(detachmentIds, name))
  const placed =
    detachmentIds.length === names.length
      ? stored.map((id, at) => {
          const candidate = detachmentIds[at]!
          return id ?? (recordOf(data, candidate) && !taken.has(candidate) ? claim(candidate) : undefined)
        })
      : stored
  const book = Object.keys(data.records)
  return placed.map((id, at) => id ?? named(book, names[at]!))
}
