import { bareBookId } from '../core/bareBookId'
import type { ReservesMove, Stratagem } from '../core/battleStratagems'
import type { ReserveSelection } from '../core/battleReserveSelection'
import { uniqueBy } from '../core/collections'
import { patrolIdOf } from '../core/combatPatrol'
import { canonicalDetachmentName } from '../core/detachmentName'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { stratagemReserves } from '../core/reminders'
import { routeSlug } from '../core/slug'
import { joinKey } from '../core/text'
import type { LoadedCatalogue } from './catalogueIndex'
import { rulesNamed } from './catalogueRules'
import { combatPatrolsFor } from './combatPatrols'
import { vsDetachmentPlayedStratagems } from './detachmentRecords'
import { rulesFaction, type LoadedRules } from './rules'
import { selectedDetachmentRules } from './selectedDetachmentRules'
import { vsRecordFactsOf } from './vsDataLegality'

type Recorded = NonNullable<ReturnType<typeof vsDetachmentPlayedStratagems>>

export type BattleDetachmentData = {
  /** Every option the book holds, recorded or not, by option ID. */
  options: Record<string, string>
  /**
   * Each option's record's Stratagems as a battle plays them (`vsDetachmentPlayedStratagems`),
   * wherever the rules file it.
   */
  records: Record<string, Recorded>
  /** By the Detachment ID a patrol's list saves; none where VS Data gives none. */
  patrols: Record<string, Recorded>
  live: NonNullable<ReturnType<LoadedRules['byDetachment']['get']>>
  details: NonNullable<ReturnType<LoadedRules['detachmentDetails']['get']>>
  core: LoadedRules['core']
  coreDetails: LoadedRules['coreDetails']
  /** By the Stratagem's ID, as a printed list links them. */
  keywordRules: Record<string, { name: string; description: string }[]>
  /** Those that move units into or out of reserves, by the Stratagem's ID; absent from a download published before it. */
  reserves?: Record<string, ReservesMove>
  reserveTargets?: Record<string, NonNullable<Stratagem['reserveTargets']>>
  reserveSelections?: Record<string, ReserveSelection>
  targetPicks?: Record<string, NonNullable<Stratagem['targetPicks']>>
  dataslate: string | null
}

export function battleDetachmentData(
  loaded: Pick<LoadedCatalogue, 'factions' | 'detachments' | 'vsRoster' | 'keywords'>,
  rules: LoadedRules,
  catalogueId: string,
): BattleDetachmentData | null {
  // The book is the faction VS Data names for it.
  const book = loaded.factions.find((faction) => faction.id === catalogueId)
  if (!book) return null
  const faction = loaded.vsRoster?.books[bareBookId(catalogueId)]
  const rulesId = (faction && rules.factionKeysByRecord?.get(faction)) ?? rulesFaction(rules, routeSlug(book.name))
  const options = loaded.detachments.get(catalogueId)?.options ?? []
  const records: BattleDetachmentData['records'] = Object.fromEntries(
    options.flatMap((option) => {
      const recorded = vsDetachmentPlayedStratagems(loaded, rules, option.id)
      return recorded ? [[option.id, recorded] as const] : []
    }),
  )
  const details: BattleDetachmentData['details'] = rules.detachmentDetails.get(rulesId) ?? new Map()
  const ids = new Set([
    ...rules.coreDetails.map((card) => card.id),
    ...Object.values(records).flatMap((record) => record.written.map((card) => card.id)),
    ...[...details.values()].flatMap((detail) => detail.stratagems.map((card) => card.id)),
  ])
  const cards = [...ids].map((id) => ({ id, facts: vsRecordFactsOf(loaded, `ability:${currentStratagemId(id)}`) }))
  const targetPicks = cards.flatMap(({ id, facts }) => (facts?.stratagemTargetPicks ? [[id, facts.stratagemTargetPicks] as const] : []))
  const moves = cards.flatMap(({ id, facts }) => {
    const direction = stratagemReserves(facts)
    return direction ? [{ id, direction, targets: facts?.reserveTargets, selection: facts?.reserveSelection }] : []
  })
  return {
    options: Object.fromEntries(options.map((option) => [option.id, option.name])),
    records,
    patrols: Object.fromEntries(
      combatPatrolsFor(loaded, catalogueId).flatMap(({ id, stratagems }) =>
        stratagems
          ? [
              [
                id,
                {
                  stratagems: stratagems.map(({ type: _type, ...card }) => card),
                  written: stratagems.map(({ key, type }) => ({ id: key, type })),
                },
              ] as const,
            ]
          : [],
      ),
    ),
    live: rules.byDetachment.get(rulesId) ?? new Map(),
    details,
    core: rules.core,
    // A download published before Stratagems read their records also carries each core Stratagem's
    // card words; drop them.
    coreDetails: rules.coreDetails.map(({ id, type }) => ({ id, type })),
    keywordRules: Object.fromEntries(
      [...ids].map((id) => [id, rulesNamed(loaded, vsRecordFactsOf(loaded, `ability:${currentStratagemId(id)}`)?.references ?? [])]),
    ),
    reserves: Object.fromEntries(moves.map(({ id, direction }) => [id, direction])),
    reserveTargets: Object.fromEntries(moves.flatMap(({ id, targets }) => (targets === undefined ? [] : [[id, targets]]))),
    reserveSelections: Object.fromEntries(moves.flatMap(({ id, selection }) => (selection ? [[id, selection]] : []))),
    ...(targetPicks.length ? { targetPicks: Object.fromEntries(targetPicks) } : {}),
    dataslate: rules.dataslate,
  }
}

/** Reads the bought option's records; only older requests identify purchases by name. */
export function selectedBattleDetachmentData(
  data: BattleDetachmentData,
  names: readonly string[],
  detachmentIds?: readonly string[],
  purchasedIds?: readonly string[],
) {
  const patrolId = patrolIdOf({ detachmentIds: purchasedIds ?? detachmentIds })
  const patrol = patrolId !== null && Object.hasOwn(data.patrols, patrolId) ? data.patrols[patrolId] : undefined
  const fromRecord = (record: Recorded) => ({ live: record.stratagems, written: record.written })
  const selected = patrol
    ? [fromRecord(patrol)]
    : purchasedIds === undefined
      ? legacyBattleDetachmentRulesByName(data, names, detachmentIds)
      : purchasedIds.flatMap((id) => {
          const record = recordOf(data, id)
          if (record) return [fromRecord(record)]
          const name = Object.hasOwn(data.options, id) ? data.options[id] : undefined
          return name ? [selectedDetachmentRules([name], data.live, data.details)] : []
        })
  const written = [...selected.flatMap((detachment) => detachment.written), ...data.coreDetails]
  const withTargets = (stratagem: Stratagem): Stratagem & { reserveSelection?: ReserveSelection } => {
    const id = currentStratagemId(stratagem.key)
    const targetPicks = data.targetPicks?.[id]
    const card = targetPicks ? { ...stratagem, targetPicks } : stratagem
    const reserves = data.reserves?.[id]
    const reserveSelection = data.reserveSelections?.[id]
    return reserves
      ? { ...card, reserves, reserveTargets: data.reserveTargets?.[id], ...(reserveSelection ? { reserveSelection } : {}) }
      : card
  }
  return {
    dataslate: data.dataslate,
    stratagems: selected.flatMap((detachment) => detachment.live).map(withTargets),
    core: data.core.map(withTargets),
    written: written.map(({ id, type }) => ({ key: id, type })),
    keywordRules: uniqueBy(
      written.flatMap(({ id }) => (Object.hasOwn(data.keywordRules, id) ? data.keywordRules[id]! : [])),
      (rule) => rule.name,
    ),
  }
}

/** Older logs only name what they bought. A Detachment without a record still reads its old pool. */
function legacyBattleDetachmentRulesByName(data: BattleDetachmentData, names: readonly string[], detachmentIds?: readonly string[]) {
  const options = boughtOptionIds(data, names, detachmentIds)
  return names.map((name, at) => {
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
}

/** An option's record, never a name every object answers to, as a stored selection could be. */
const recordOf = (data: BattleDetachmentData, id: string | undefined) =>
  id !== undefined && Object.hasOwn(data.records, id) ? data.records[id] : undefined

const sameName = (one: string, other: string) =>
  routeSlug(one) === routeSlug(other) || joinKey(canonicalDetachmentName(one)) === joinKey(canonicalDetachmentName(other))

const exactName = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase()

/**
 * Matches a stored selection by exact name, then by a name that reads the same, then the book's
 * option; options are told apart before any record is read, and an unmatched selection is never
 * guessed by place, so a Detachment never plays a namesake's record.
 */
function boughtOptionIds(data: BattleDetachmentData, names: readonly string[], detachmentIds: readonly string[] = []) {
  const taken = new Set<string>()
  const claim = (id: string | undefined) => {
    if (id !== undefined) taken.add(id)
    return id
  }
  const matching = (candidates: readonly string[], name: string, same = sameName) =>
    candidates.filter((id) => !taken.has(id) && Object.hasOwn(data.options, id) && same(data.options[id]!, name))
  const only = (ids: readonly string[]) => (ids.length === 1 ? ids[0] : undefined)
  // Every exact name claims its stored selection before any name reads one only alike, which could
  // be another's.
  const storedIds = [...new Set(detachmentIds)]
  const exact = names.map((name) => claim(only(matching(storedIds, name, exactName))))
  const stored = exact.map((id, at) => id ?? claim(only(matching(storedIds, names[at]!))))
  const book = Object.keys(data.options)
  return stored.map((id, at) => id ?? claim(only(matching(book, names[at]!))))
}
