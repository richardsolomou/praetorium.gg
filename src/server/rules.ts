import { absentDetachmentRuleKeys } from './absentAbilities'
import fs from 'node:fs'
import path from 'node:path'
import { uniqueBy } from '../core/collections'
import { routeSlug } from '../core/slug'
import { factionsFromVsData } from './vsDataFactions'
import { missionTerrain } from './missionTerrain'
import { kotcTerrain } from './kotcTerrain'
import { combatPatrolTerrain } from './combatPatrolTerrain'
import { readVsDataRelease } from './vsDataSummaries'
import { vsDataMissions } from './vsDataMissions'
import { unfiledStratagems, vsDataStratagems } from './vsDataStratagems'
import { vsDefinitionsOf } from '../shared/vsDataBuild'
import { freezesOwnIds, importNamesOf } from '../shared/importNames'
import { legacyImportIds } from './legacyNames'
import { vsDataRuleDocuments } from '../shared/ruleDocuments'
import { formerRuleIds } from '../core/legacyRuleIds'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { catalogueDirectory } from './catalogueIndex'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { compareText, joinKey } from '../core/text'
import type { LoadedRules } from '../shared/rules'
import { completeSteps, type Steps } from '../shared/steps'
export function loadRules(...args: Parameters<typeof loadRulesSteps>): LoadedRules | null {
  return completeSteps(loadRulesSteps(...args))
}

export function* loadRulesSteps(
  directory = catalogueDirectory(),
  {
    iconDirectory = fs.existsSync(path.join(directory, 'icons')) ? path.join(directory, 'icons') : path.join(directory, 'faction-icons'),
    snapshotDirectory = directory,
    rulesVersion,
    catalogue,
    base: baseRules,
  }: {
    iconDirectory?: string
    snapshotDirectory?: string
    rulesVersion?: string
    catalogue?: Pick<LoadedCatalogue, 'vsRoster'>
    /** Passed for the rules version that is the base's own, whose cards and packs are from the same release. */
    base?: LoadedRules | null
  } = {},
): Steps<LoadedRules | null> {
  if (baseRules && rulesVersion && !freezesOwnIds(legacyImportIds, rulesVersion)) return baseRules
  // Missions are the current pack's whatever the rules version, while Stratagems are its own, a listed card its release
  // does not type playing as the base release types it.
  const vsData = readVsDataRelease(snapshotDirectory)
  yield
  const releases = [rulesVersion ? readVsDataRelease(snapshotDirectory, rulesVersion) : null, vsData].filter((release) => release !== null)
  const pools = releases.map((release) => vsDataStratagems(release.stratagems, release.detachments))
  // Compacted releases from before the Detachment ID was retained, and older releases
  // with no listing for the record, still fill in their historical card pools by name.
  const legacyDetachmentCardsByName = (name: string, factions: readonly string[], listing = pools[0]?.listingByName(name)) => {
    const [own, base] = pools
    if (listing?.absent) return { cards: [], unlisted: [], recovered: [], listing }
    // A Detachment the release does not list fills in from its namesake in the base release, until VS Data lists every
    // Detachment the build carries.
    const filed = [...(own?.inDetachment(name) ?? []), ...(base?.inDetachment(name) ?? [])]
    if (!own || !listing) {
      const cards = uniqueBy(filed, (card) => card.key)
      return { cards, unlisted: [], recovered: cards, listing: null }
    }
    const typed = (id: string) => own.byId(id) ?? base?.byId(id)
    const listed = listing.stratagems.flatMap((id) => typed(id) ?? [])
    // Plays as a release's card of that name: the one this Detachment files first, then its own faction's or parent's,
    // as another faction's card can name its own units, then any; one no release types stays a name.
    const unlisted = listing.stratagemsUnlisted.map((card) => {
      const named = pools.flatMap((pool) => pool.named(card))
      return (
        filed.find((typedCard) => joinKey(typedCard.name) === joinKey(card)) ??
        named.find((typedCard) => factions.some((faction) => typedCard.key.startsWith(`${faction}.`))) ??
        named[0] ??
        card
      )
    })
    const recovered = unlisted.filter((card) => typeof card !== 'string')
    return {
      cards: uniqueBy([...listed, ...recovered], (card) => card.key),
      unlisted: unlisted.filter((card) => typeof card === 'string'),
      recovered,
      listing,
    }
  }
  const inDetachment = (id: string, name: string, owners: readonly string[]) => {
    const [own, base] = pools
    const listing = own?.listingById(id)
    if (!listing || listing.stratagemsUnlisted.length) return legacyDetachmentCardsByName(name, owners, listing)
    if (listing.absent) return { cards: [], unlisted: [], recovered: [], listing }
    return {
      cards: listing.stratagems.flatMap((card) => own?.byId(card) ?? base?.byId(card) ?? []),
      unlisted: [],
      recovered: [],
      listing,
    }
  }
  const core = pools[0]?.core ?? []
  const absentRules = absentDetachmentRuleKeys(releases[0] ?? null)
  const definitions = catalogue ? vsDefinitionsOf(catalogue) : null
  const legacyDetachmentStratagemIds = new Map<string, string[]>()
  const factions = factionsFromVsData({
    definitions,
    iconDirectory,
    detachmentCards: (name, owners, id) => {
      const { cards, unlisted, recovered, listing } = inDetachment(id, name, owners)
      if (listing?.absent) return { absent: true, stratagems: [] }
      if (recovered.length)
        legacyDetachmentStratagemIds.set(
          id,
          recovered.map((card) => currentStratagemId(card.key)),
        )
      return {
        stratagems: cards,
        ...(listing ? { stratagemsUnlisted: unlisted, enhancementsUnlisted: listing.enhancementsUnlisted } : {}),
      }
    },
    absentRules,
  })
  const packs = vsData?.missionPacks ?? []
  const { detachmentPacks, ...missions } = vsDataMissions(packs, vsData?.missionActions ?? [])
  // By VS Data ID, `<faction>.<detachment>`; VS Data has no record naming a Combat Patrol's.
  const placeOf = (id: string) => {
    const detachment = definitions?.get('detachment', id)
    const faction = definitions?.get('faction', detachment?.data.faction ?? id.split('.')[0]!)
    const factionId = faction && routeSlug(faction.name)
    const page = factionId && detachment && { factionId, detachmentId: routeSlug(detachment.name) }
    return {
      detachment: {
        id,
        name: detachment?.name ?? null,
        page: page && factions.detachmentReferences.get(page.factionId)?.has(page.detachmentId) ? page : null,
      },
      faction: faction ? { name: faction.name, page: factions.factionNames.has(factionId!) ? { factionId: factionId! } : null } : null,
    }
  }
  yield
  const { terrainLayouts, deployments } = missionTerrain(packs, vsData?.terrain ?? [])
  yield
  for (const kotc of kotcTerrain(vsData?.terrain ?? [])) {
    deployments.push(kotc.deployment)
    terrainLayouts.push(kotc.layout)
  }
  const patrol = combatPatrolTerrain(packs, vsData?.terrain ?? [])
  deployments.push(...patrol.deployments)
  terrainLayouts.push(...patrol.terrainLayouts)

  // The dataset is optional, and reporting its absence is what lets the app fall back cleanly.
  if (!factions.byDetachment.size && !missions.secondaries.length) return null

  return {
    factionKeys: factions.factionKeys,
    factionKeysByRecord: factions.factionKeysByRecord,
    legacyDetachmentStratagemIds,
    byDetachment: factions.byDetachment,
    unfiledStratagems: unfiledStratagems(
      releases.map((release) => release.stratagems),
      new Set(
        [...factions.byDetachment.values()].flatMap((detachments) =>
          [...detachments.values()].flatMap((stratagems) => stratagems.map((stratagem) => currentStratagemId(stratagem.key))),
        ),
      ),
    ),
    detachmentReferences: factions.detachmentReferences,
    detachmentDetails: factions.detachmentDetails,
    factionNames: factions.factionNames,
    factionIcons: factions.factionIcons,
    core: core.map(({ type: _type, ...card }) => card),
    coreDetails: core.map((card) => ({ id: card.key, type: card.type })),
    ruleDocuments: vsDataRuleDocuments(
      releases[0]?.coreRules ?? [],
      // The rules version's own CP wins over the base release's, as later entries of the map do.
      releases.toReversed().flatMap((release) => release.stratagems),
      formerRuleIds,
    ),
    ...missions,
    detachmentPacks: detachmentPacks.map((pack) => ({
      ...pack,
      primaries: pack.primaries
        .map((primary) => ({ ...primary, ...placeOf(primary.detachment) }))
        .sort((left, right) => compareText(left.faction?.name ?? '', right.faction?.name ?? '') || compareText(left.name, right.name)),
    })),
    deployments,
    terrainLayouts,
    terrainTemplates: [],
    dataslate: null,
    importNames: importNamesOf(releases[0]?.names, releases[0]?.entries ?? {}, legacyImportIds, rulesVersion),
    ...(releases[0]?.dataBuild ? { appDataBuild: releases[0].dataBuild } : {}),
  }
}
