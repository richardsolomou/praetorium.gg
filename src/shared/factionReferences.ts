import { vsDataWithoutDetachments, vsRosterDefinitions } from './vsDataLegality'
import { battleSizesOf } from './vsDataBuild'
import type { BattleSize } from '../core/battleFormat'
import { offeredDetachments } from './vsDataOffers'
import { canonicalDetachmentName } from '../core/detachmentName'
import { datacardsFactionKeys } from './datacards'
import type { StandingFaction } from '../core/standings'
import { targetOf } from '../core/catalogue'
import { listedDatasheets } from './cataloguePicker'
import { routeSlug } from '../core/slug'
import { detachmentCatalogueDetail } from './catalogueDescriptions'
import { isReferenceDatasheet, type LoadedCatalogue } from './catalogueIndex'
import { factionContentOf, factionDisplayName, vsFactionOf } from './factionNames'
import { frozenBookNames } from './importNames'
import { type LoadedRules, rulesFaction } from './rules'
import { joinKey } from '../core/text'
import { exclusiveDetachments } from './rosterDetachments'
import { enhancementKey, mfmSlugs, mfmVersions } from './mfm'
import { catalogueEditionId } from '../core/catalogueEdition'
import { vsMfmDetachment } from './vsDataPoints'
import { vsArmyRules, vsDetachmentRecord, type VsRuleRef, vsSharedRules, withVsDetachmentRecord } from './detachmentRecords'

/**
 * A Detachment's VS Data record where the current rules version's VS Data says what the Detachment is: null where it has
 * none, and undefined on an older rules version or a snapshot without VS Data, which read the Game Datacards cards.
 */
function currentDetachmentRecord(loaded: LoadedCatalogue, optionId: string) {
  if ((loaded.edition && !loaded.edition.default) || !loaded.vsRoster) return undefined
  const vsDataId = loaded.vsRoster.detachments[optionId]
  return (vsDataId && vsRosterDefinitions(loaded.vsRoster).get('detachment', vsDataId)) || null
}

export function isReferenceDetachment(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null | undefined,
  faction: { id: string; name: string },
  detachment: { id: string; name: string },
) {
  // A Detachment's page is its VS Data record's, under the book that plays the record's faction: a chapter repeating its
  // parent's Detachment links to the parent's page.
  const record = currentDetachmentRecord(loaded, detachment.id)
  if (record !== undefined)
    return record !== null && record.data.faction === loaded.vsRoster!.books[faction.id.slice(faction.id.indexOf('~') + 1)]
  const displayName = factionDisplayName(faction.name, rules?.factionNames)
  const slugId = routeSlug(displayName)
  const content = loaded.factionContents.get(slugId)
  const rulesId = rulesFaction(rules, routeSlug(faction.name))
  if (content)
    return [...content.detachments].some(
      (name) =>
        joinKey(canonicalDetachmentName(name)) === joinKey(canonicalDetachmentName(detachment.name)) &&
        (!content.detachmentFactions?.get(name) || datacardsFactionKeys(content.detachmentFactions.get(name)!).has(slugId)),
    )

  if (!detachmentNamed(rules?.detachmentReferences.get(rulesId), detachment.name)) return false

  // Some catalogue chapters repeat the generic detachment options. When the
  // catalogue that defines and offers that option also names it in the rules
  // source, it is its canonical reference home. A chapter-only detachment stays
  // put: its physical definition can still live in an imported parent catalogue.
  const ownerId = loaded.index.catalogueOf.get(detachment.id)
  const owner = loaded.factions.find((candidate) => candidate.id === ownerId)
  if (!owner || owner.id === faction.id) return true
  if (
    !loaded.detachments
      .get(owner.id)
      ?.options.some((candidate) => joinKey(canonicalDetachmentName(candidate.name)) === joinKey(canonicalDetachmentName(detachment.name)))
  )
    return true
  const ownerRulesId = rulesFaction(rules, routeSlug(owner.name))
  return !detachmentNamed(rules?.detachmentReferences.get(ownerRulesId), detachment.name)
}

function referenceDetachmentRoute(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null | undefined,
  faction: LoadedCatalogue['factions'][number],
  detachment: { id: string; name: string },
) {
  if (isReferenceDetachment(loaded, rules, faction, detachment)) {
    return {
      catalogueId: loaded.edition ? faction.id : routeSlug(factionDisplayName(faction.name, rules?.factionNames)),
      slug: routeSlug(detachment.name),
    }
  }
  const ownerId = loaded.index.catalogueOf.get(detachment.id)
  const owner = loaded.factions.find((candidate) => candidate.id === ownerId)
  const definition = loaded.index.definitions.get(detachment.id)
  const targetId = definition ? targetOf(definition, loaded.index.definitions).id : detachment.id
  // A detachment defined in a library rather than a faction, such as Titanicus Traitoris's Blood Legion from the
  // Daemons library, is published by whichever faction offers the same entry with a reference page.
  const published = (owner ? [owner] : loaded.factions).flatMap((publisher) =>
    (loaded.detachments.get(publisher.id)?.options ?? [])
      .filter((option) => {
        const entry = loaded.index.definitions.get(option.id)
        return (
          (entry ? targetOf(entry, loaded.index.definitions).id : option.id) === targetId &&
          isReferenceDetachment(loaded, rules, publisher, option)
        )
      })
      .map((option) => ({ publisher, option })),
  )
  if (published.length !== 1) return null
  const [{ publisher, option }] = published as [(typeof published)[number]]
  return {
    catalogueId: loaded.edition ? publisher.id : routeSlug(factionDisplayName(publisher.name, rules?.factionNames)),
    slug: routeSlug(option.name),
  }
}

function factionSummary(loaded: LoadedCatalogue, rules: LoadedRules | null | undefined, faction: LoadedCatalogue['factions'][number]) {
  const displayName = factionDisplayName(faction.name, rules?.factionNames)
  const slugId = routeSlug(displayName)
  const points = mfmSlugs(faction.name, slugId)
    .map((slug) => loaded.mfm?.get(slug))
    .find(Boolean)
  const versions = mfmVersions(loaded.mfm)
  // A plain book reads as the rules version the snapshot serves it on, whose field manual the pinned points source can
  // predate; the source's own version names it only where no rules version is recorded.
  const served = loaded.edition ? undefined : loaded.servedEdition
  const version = points?.attribution ? null : (points?.version ?? (versions.size === 1 ? versions.values().next().value : null))
  const rulesName = served ? served.name : version ? `MFM ${version}` : null
  const detachments = offeredDetachments(loaded, faction.id)
  const referenceDetachments = detachments.filter((detachment) => isReferenceDetachment(loaded, rules, faction, detachment))
  const datasheets = listedDatasheets(loaded, faction.id, { factionCards: true, nonMatchedPlay: true }).filter(({ id }) =>
    isReferenceDatasheet(loaded, faction.id, id),
  ).length
  return {
    summary: {
      id: faction.id,
      slug: loaded.edition ? faction.id : slugId,
      edition: loaded.edition ?? null,
      ...(rulesName ? { rulesName } : {}),
      baseCatalogueId: catalogueEditionId(faction.id) ? faction.id.split('~')[1]! : faction.id,
      isDefault: loaded.edition ? loaded.edition.default : true,
      name: faction.name,
      bookNames: frozenBookNames(rules?.importNames?.bookNames ?? new Map(), faction.id, () => [faction.name]),
      vsFaction: vsFactionOf(loaded, faction.id),
      displayName,
      icon: rules?.factionIcons?.has(slugId)
        ? process.env.NODE_ENV === 'development'
          ? (rules.factionIcons.get(slugId) ?? null)
          : `/api/faction-icons/${slugId}`
        : null,
      references: faction.references.map((reference) => ({
        ...reference,
        datasheets,
        detachments: referenceDetachments.length,
      })),
      detachments: detachments.map((detachment) => ({
        id: detachment.id,
        name: detachment.name,
        referenceRoute: referenceDetachmentRoute(loaded, rules, faction, detachment),
      })),
    },
    detachments,
    referenceDetachments,
  }
}

/** Both derivations are pure over the two memoized snapshots, so compute each once per snapshot pair. */
type FactionReferenceCache = {
  rules: LoadedRules | null | undefined
  index?: ReturnType<typeof buildFactionIndex>
  full?: ReturnType<typeof buildFactions>
}
const factionReferenceCache = new WeakMap<LoadedCatalogue, FactionReferenceCache>()

function cacheFor(loaded: LoadedCatalogue, rules: LoadedRules | null | undefined) {
  const existing = factionReferenceCache.get(loaded)
  if (existing && existing.rules === rules) return existing
  const fresh: FactionReferenceCache = { rules }
  factionReferenceCache.set(loaded, fresh)
  return fresh
}

export function factionIndexFor(loaded: LoadedCatalogue, rules: LoadedRules | null | undefined, catalogueIds?: ReadonlySet<string>) {
  if (catalogueIds) return buildFactionIndex(loaded, rules, catalogueIds)
  const cache = cacheFor(loaded, rules)
  cache.index ??= buildFactionIndex(loaded, rules)
  return cache.index
}

/** Each army's current rules, by the faction id the reference files them under. */
export const currentFactionIdsOf = (factions: readonly { id: string; isDefault: boolean }[]) =>
  new Set(factions.filter((faction) => faction.isDefault).map((faction) => faction.id))

export function factionsFor(loaded: LoadedCatalogue, rules: LoadedRules | null | undefined, catalogueIds?: ReadonlySet<string>) {
  if (catalogueIds) return buildFactions(loaded, rules, catalogueIds)
  const cache = cacheFor(loaded, rules)
  cache.full ??= buildFactions(loaded, rules)
  return cache.full
}

/** The battle sizes a rules version records, served with its full factions; optional, as data a device saved before has none. */
function battleSizesFor(loaded: LoadedCatalogue): { battleSizes?: readonly BattleSize[] } {
  const battleSizes = battleSizesOf(loaded)
  return battleSizes.length ? { battleSizes } : {}
}

/** Each rules version's battle sizes once, by edition id (`''` for a catalogue of none), rather than on every faction. */
export function battleSizesByEdition(factions: readonly { edition?: { id: string } | null; battleSizes?: readonly BattleSize[] }[]) {
  const found: Record<string, readonly BattleSize[]> = {}
  for (const faction of factions) if (faction.battleSizes) found[faction.edition?.id ?? ''] ??= faction.battleSizes
  return found
}

function battleSizesIndexOf(loaded: LoadedCatalogue): { battleSizes?: Record<string, readonly BattleSize[]> } {
  const battleSizes = battleSizesByEdition([{ edition: loaded.edition, ...battleSizesFor(loaded) }])
  return Object.keys(battleSizes).length ? { battleSizes } : {}
}

function buildFactionIndex(loaded: LoadedCatalogue, rules: LoadedRules | null | undefined, catalogueIds?: ReadonlySet<string>) {
  return {
    revision: loaded.index.revision,
    ...battleSizesIndexOf(loaded),
    factions: loaded.factions
      .filter((faction) => !catalogueIds || catalogueIds.has(faction.id))
      .map((faction) => factionSummary(loaded, rules, faction).summary),
  }
}

function buildFactions(loaded: LoadedCatalogue, rules: LoadedRules | null | undefined, catalogueIds?: ReadonlySet<string>) {
  const shared = vsSharedRules(loaded)
  return {
    revision: loaded.index.revision,
    factions: loaded.factions
      .filter((faction) => !catalogueIds || catalogueIds.has(faction.id))
      .map((faction) => {
        const { summary, detachments, referenceDetachments } = factionSummary(loaded, rules, faction)
        const content = factionContentOf(loaded, faction.name)
        const rulesId = rulesFaction(rules, routeSlug(faction.name))
        const exclusive = exclusiveDetachments(loaded, faction.id)
        // A faction that takes no Detachment plays its own dispositions.
        const without = vsDataWithoutDetachments(loaded.vsRoster, faction.id)
        return {
          ...summary,
          armyRules: withVsArmyRules(
            [
              ...(content?.armyRules.length
                ? content.armyRules
                : rules?.factionRules?.get(routeSlug(summary.displayName))
                  ? [rules.factionRules.get(routeSlug(summary.displayName))!]
                  : []),
              ...(rules?.supplementalArmyRules?.get(rulesId) ?? []),
            ],
            vsArmyRules(loaded, faction.id),
            shared,
          ),
          referenceDetachmentIds: referenceDetachments.map((detachment) => detachment.id),
          ...battleSizesFor(loaded),
          ...(without
            ? { withoutDetachments: { dispositions: without.map((id) => ({ id, name: rules?.dispositions?.get(id) ?? id })) } }
            : {}),
          detachments: detachments.map((detachment) => {
            // A Detachment shows its counts where VS Data has its record, or, on an older rules version, where it has a card.
            const record = currentDetachmentRecord(loaded, detachment.id)
            const card = detachmentNamed(rules?.detachmentReferences?.get(rulesId), detachment.name)
            const detail = detachmentNamed(rules?.detachmentDetails?.get(rulesId), detachment.name)
            const forced = detachmentCatalogueDetail(loaded, faction.id, detachment.id, [])?.forcedEnhancements ?? []
            const points = vsMfmDetachment(loaded.vsPoints, detachment.id)?.dp ?? null
            // Counted as the Detachment's page lists them: its VS Data record's rows, each with the card that prints it.
            const listed = withVsDetachmentRecord(
              {
                rules: [],
                enhancements: detail?.enhancements ?? [],
                upgrades: detail?.upgrades ?? [],
                stratagems: detail?.stratagems ?? [],
              },
              vsDetachmentRecord(loaded, rules ?? null, detachment.id),
            )
            const vsDataId = loaded.vsRoster?.detachments[detachment.id]
            const dispositions = detachmentDispositions(loaded, card, detachment)
            return {
              id: detachment.id,
              ...(vsDataId ? { vsDataId } : {}),
              slug: routeSlug(detachment.name),
              name: detachment.name,
              referenceRoute: referenceDetachmentRoute(loaded, rules, faction, detachment),
              points,
              disposition: detachment.disposition,
              exclusiveWith: exclusive.get(detachment.id) ?? [],
              dispositions: dispositions.map((id) => ({ id, name: rules?.dispositions?.get(id) ?? id })),
              reference: (record === undefined ? card : record)
                ? {
                    points,
                    enhancements: new Set([...listed.enhancements, ...forced].map((entry) => enhancementKey(entry.name))).size,
                    upgrades: listed.upgrades.length,
                    stratagems: listed.stratagems.length,
                    dispositions: dispositions.map((disposition) => rules?.dispositions?.get(disposition) ?? disposition),
                  }
                : null,
            }
          }),
        }
      }),
  }
}

/**
 * A book's army rules as its VS Data records list them (`vsArmyRules`), a parent faction's among them, each with the card
 * that prints it lending its name and words; then the cards no record lists. A card is its record by name, by the slug
 * of the record's ID, or by its name without a trailing qualifier, as "War Cry (Once per battle, per army)" is War Cry.
 * A rule only its record lists has no words here, so the client reads its VS Data summary by `vsDataId`.
 */
export function withVsArmyRules<Rule extends { name: string; description: string }>(
  cards: readonly Rule[],
  records: readonly VsRuleRef[],
  /**
   * The `shared.*` rules VS Data publishes once for several factions (`vsSharedRules`), as Strategic Commander: a card
   * no record of the book lists may be one of them, and reads its summary by it. None no card names is added.
   */
  shared: readonly VsRuleRef[] = [],
): ((Rule & { vsDataId?: string }) | { name: string; description: string; vsDataId: string })[] {
  const unqualified = (name: string) => joinKey(name.replace(/\s*\([^)]*\)\s*$/, ''))
  const joins: ((card: Rule, record: VsRuleRef) => boolean)[] = [
    (card, record) => joinKey(record.name) === joinKey(card.name),
    (card, record) => record.id.slice(record.id.lastIndexOf('.') + 1) === routeSlug(card.name),
    (card, record) => unqualified(record.name) === unqualified(card.name),
  ]
  const cardOf = new Map<string, Rule>()
  for (const join of joins)
    for (const card of cards) {
      if ([...cardOf.values()].includes(card)) continue
      const record = records.find((candidate) => !cardOf.has(candidate.id) && join(card, candidate))
      if (record) cardOf.set(record.id, card)
    }
  const claimed = new Set(cardOf.values())
  const sharedOf = new Map<Rule, string>()
  for (const join of joins)
    for (const card of cards) {
      if (claimed.has(card) || sharedOf.has(card)) continue
      const taken = new Set(sharedOf.values())
      const record = shared.find((candidate) => !taken.has(candidate.id) && join(card, candidate))
      if (record) sharedOf.set(card, record.id)
    }
  return [
    ...records.map((record) => {
      const card = cardOf.get(record.id)
      return card ? { ...card, vsDataId: record.id } : { name: record.name, description: '', vsDataId: record.id }
    }),
    ...cards.flatMap((card) => {
      if (claimed.has(card)) return []
      const vsDataId = sharedOf.get(card)
      return [vsDataId ? { ...card, vsDataId } : card]
    }),
  ]
}

export type DispositionFaction = {
  slug: string
  displayName: string
  icon: string | null
  edition?: StandingFaction['edition']
  isDefault?: boolean
  referenceDetachmentIds: readonly string[]
  detachments: readonly {
    id: string
    slug: string
    name: string
    dispositions: readonly { id: string }[]
    reference: { points: number | null } | null
  }[]
}

/** Each faction's own reference detachments that offer a force disposition, so a chapter's repeated options appear once. */
export function detachmentsOffering(factions: readonly DispositionFaction[], dispositionId: string) {
  return factions
    .filter((faction) => faction.isDefault !== false)
    .flatMap((faction) => {
      const detachments = faction.detachments.flatMap((detachment) =>
        detachment.reference &&
        faction.referenceDetachmentIds.includes(detachment.id) &&
        detachment.dispositions.some((disposition) => disposition.id === dispositionId)
          ? [{ slug: detachment.slug, name: detachment.name, points: detachment.reference.points }]
          : [],
      )
      return detachments.length
        ? [{ slug: faction.slug, displayName: faction.displayName, icon: faction.icon, edition: faction.edition, detachments }]
        : []
    })
    .toSorted((a, b) => a.displayName.localeCompare(b.displayName))
}

/** A Detachment's force dispositions: its VS Data record's on the current rules version where it gives them, else its card's, else BSData's one. */
export function detachmentDispositions(
  loaded: LoadedCatalogue,
  card: { dispositions: readonly string[] } | undefined,
  option: { id: string; disposition: string | null },
): string[] {
  const record = currentDetachmentRecord(loaded, option.id)
  const given = record?.data.dispositions
  if (given) return given.map((id) => id.slice(id.lastIndexOf('.') + 1))
  return card ? [...card.dispositions] : option.disposition ? [option.disposition] : []
}

export function detachmentNamed<T>(detachments: ReadonlyMap<string, T> | undefined, name: string): T | undefined {
  const slug = routeSlug(name)
  const exact = detachments?.get(slug)
  if (exact) return exact
  const compact = joinKey(canonicalDetachmentName(name))
  const matches = [...(detachments ?? [])].filter(([id]) => joinKey(canonicalDetachmentName(id)) === compact)
  return matches.length === 1 ? matches[0]?.[1] : undefined
}
