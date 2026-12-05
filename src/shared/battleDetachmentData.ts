import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from './catalogueIndex'
import { rulesReferencedIn } from './catalogueRules'
import { rulesFaction, type LoadedRules } from './rules'
import { selectedDetachmentRules } from './selectedDetachmentRules'
import type { Stratagem } from '../core/battle'
import { vsDetachmentRecord } from './detachmentRecords'
import { detachmentNamed } from './factionReferences'
import { boughtDetachmentIds } from './rosterDetachments'

/** A Stratagem a Detachment's VS Data record lists: the pool's Stratagem, and its type and text for the written card. */
type RecordedStratagem = { id: string; stratagem?: Stratagem; type: string | null; description: string | null }

export type BattleDetachmentData = {
  index: Pick<LoadedCatalogue['index'], 'rules'>
  /**
   * The Stratagems of each Detachment the book offers, by the option's name slug, as its VS Data record lists them;
   * a Detachment VS Data has no record for is absent and keeps the cards' reading.
   */
  recorded: Record<string, RecordedStratagem[]>
  /** The name slugs of the Detachments the book holds but a list of it doesn't buy, which bring a battle nothing. */
  unbought: string[]
  live: NonNullable<ReturnType<LoadedRules['byDetachment']['get']>>
  details: NonNullable<ReturnType<LoadedRules['detachmentDetails']['get']>>
  core: LoadedRules['core']
  coreDetails: LoadedRules['coreDetails']
  dataslate: string | null
}

export function battleDetachmentData(loaded: LoadedCatalogue, rules: LoadedRules, catalogueId: string): BattleDetachmentData | null {
  const book = loaded.index.catalogues.get(catalogueId)
  if (!book) return null
  const rulesId = rulesFaction(rules, routeSlug(book.name))
  const texts = stratagemTexts(rules)
  // A battle reads each Detachment it fields by the book's option of that name, wherever the book borrows it from, and
  // only those its list buys, as pricing buys them (`boughtDetachmentIds`).
  const options = loaded.detachments.get(catalogueId)?.options ?? []
  const bought = new Set(
    boughtDetachmentIds(
      loaded,
      catalogueId,
      options.map((option) => option.id),
    ),
  )
  const recorded = Object.fromEntries(
    options.flatMap((option) => {
      if (!bought.has(option.id)) return []
      const record = vsDetachmentRecord(loaded, rules, option.id)
      if (!record) return []
      const stratagems = record.stratagems.map(({ id, stratagem, type }) => ({
        id,
        ...(stratagem ? { stratagem } : {}),
        // A download's cards type and word it, as one saved before the rules carried any typing does.
        type: texts.get(id)?.type ?? type ?? null,
        description: texts.get(id)?.description ?? null,
      }))
      return [[routeSlug(option.name), stratagems] as const]
    }),
  )
  return {
    index: { rules: loaded.index.rules },
    recorded,
    unbought: options.flatMap((option) => (bought.has(option.id) ? [] : [routeSlug(option.name)])),
    live: rules.byDetachment.get(rulesId) ?? new Map(),
    details: rules.detachmentDetails.get(rulesId) ?? new Map(),
    core: rules.core,
    coreDetails: rules.coreDetails,
    dataslate: rules.dataslate,
  }
}

export function selectedBattleDetachmentData(data: BattleDetachmentData, names: readonly string[]) {
  // Each Detachment's Stratagems are its VS Data record's, typed as the release types them; one VS Data has no record
  // for keeps the cards' reading.
  const recordedByName = new Map(Object.entries(data.recorded))
  const unbought = new Map(data.unbought.map((slug) => [slug, true]))
  const records = names
    .filter((name) => !detachmentNamed(unbought, name))
    .map((name) => [name, detachmentNamed(recordedByName, name)] as const)
  const carded = selectedDetachmentRules(
    records.flatMap(([name, record]) => (record ? [] : [name])),
    data.live,
    data.details,
  )
  const recorded = records.flatMap(([, stratagems]) => stratagems ?? [])
  const selected = {
    live: [...recorded.flatMap((ref) => ref.stratagem ?? []), ...carded.live],
    written: [...recorded.map(({ id, type, description }) => ({ id, type, description })), ...carded.written],
  }
  const written = [...selected.written, ...data.coreDetails]
  return {
    dataslate: data.dataslate,
    stratagems: selected.live,
    core: data.core,
    written: written.map(({ id, type, description }) => ({ key: id, type, description })),
    keywordRules: rulesReferencedIn(
      data,
      written.map((stratagem) => stratagem.description),
    ),
  }
}

/**
 * Every Stratagem card's type and text by id, whichever faction's Detachment prints it, as a book that borrows a Detachment
 * (a Titan Legion fielding Blood Legion) reads that Detachment's cards from its own faction.
 */
const textsByRules = new WeakMap<object, Map<string, { type: string | null; description: string | null }>>()
function stratagemTexts(rules: Pick<LoadedRules, 'detachmentDetails'>) {
  let texts = textsByRules.get(rules.detachmentDetails)
  if (texts) return texts
  texts = new Map()
  for (const detachments of rules.detachmentDetails.values())
    for (const detail of detachments.values())
      for (const card of detail.stratagems)
        if (!texts.get(card.id)?.description) texts.set(card.id, { type: card.type, description: card.description })
  textsByRules.set(rules.detachmentDetails, texts)
  return texts
}
