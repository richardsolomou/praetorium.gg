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
import { type LoadedCatalogue } from '../shared/catalogueIndex'
import { compareText, joinKey } from '../core/text'
import { type LoadedRules } from '../shared/rules'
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
    /** The snapshot root, holding the VS Data releases and the composition that says where its files live upstream. */
    snapshotDirectory?: string
    /** The rules version whose Stratagems these rules read. */
    rulesVersion?: string
    /** The catalogue already read: its VS Data records, which every faction and Detachment is. */
    catalogue?: Pick<LoadedCatalogue, 'vsRoster'>
    /** The base's rules, for the rules version that is the base's own: its cards and packs are from the same release. */
    base?: LoadedRules | null
  } = {},
): Steps<LoadedRules | null> {
  if (baseRules && rulesVersion && !freezesOwnIds(legacyImportIds, rulesVersion)) return baseRules
  // Missions are the current pack's whatever the rules version. Stratagems are the rules version's own, each Detachment's
  // the ones its release lists for it; a listed card its release does not type plays as the base release types it. No
  // card is read here: a Stratagem's or Enhancement's words are its VS Data summary, and its combat is its record's facts.
  const vsData = readVsDataRelease(snapshotDirectory)
  yield
  const releases = [rulesVersion ? readVsDataRelease(snapshotDirectory, rulesVersion) : null, vsData].filter((release) => release !== null)
  const pools = releases.map((release) => vsDataStratagems(release.stratagems, release.detachments))
  const inDetachment = (name: string, factions: readonly string[]) => {
    const [own, base] = pools
    const listing = own?.listing(name)
    if (listing?.absent) return { cards: [], unlisted: [], listing }
    // A Detachment the release does not list fills in from its namesake in the base release, until VS Data lists every
    // Detachment the build carries.
    const filed = [...(own?.inDetachment(name) ?? []), ...(base?.inDetachment(name) ?? [])]
    if (!own || !listing) return { cards: uniqueBy(filed, (card) => card.key), unlisted: [], listing: null }
    const typed = (id: string) => own.byId(id) ?? base?.byId(id)
    const listed = listing.stratagems.flatMap((id) => typed(id) ?? [])
    // A card the build prints that the release does not publish plays as a release's card of that name: the one this
    // Detachment files first, then one its own faction's or parent's Detachment files, as another faction's card of the
    // name can name its own units, then any; one no release types stays a name.
    const unlisted = listing.stratagemsUnlisted.map((card) => {
      const named = pools.flatMap((pool) => pool.named(card))
      return (
        filed.find((typedCard) => joinKey(typedCard.name) === joinKey(card)) ??
        named.find((typedCard) => factions.some((faction) => typedCard.key.startsWith(`${faction}.`))) ??
        named[0] ??
        card
      )
    })
    return {
      cards: uniqueBy([...listed, ...unlisted.filter((card) => typeof card !== 'string')], (card) => card.key),
      unlisted: unlisted.filter((card) => typeof card === 'string'),
      listing,
    }
  }
  const core = pools[0]?.core ?? []
  const absentRules = absentDetachmentRuleKeys(releases[0] ?? null)
  const definitions = catalogue ? vsDefinitionsOf(catalogue) : null
  const factions = factionsFromVsData({
    definitions,
    iconDirectory,
    detachmentCards: (name, owners) => {
      const { cards, unlisted, listing } = inDetachment(name, owners)
      if (listing?.absent) return { absent: true, stratagems: [] }
      return {
        stratagems: cards,
        ...(listing ? { stratagemsUnlisted: unlisted, enhancementsUnlisted: listing.enhancementsUnlisted } : {}),
      }
    },
    absentRules,
  })
  const packs = vsData?.missionPacks ?? []
  const { detachmentPacks, ...missions } = vsDataMissions(packs, vsData?.missionActions ?? [])
  // A Detachment-picked primary names its Detachment by VS Data ID, `<faction>.<detachment>`: shown by its record's name
  // where VS Data has one (none has for Combat Patrol), and by its faction's, each linked to its page where the reference
  // lists it.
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

  // The dataset is optional, and an instance without its two headline parts has
  // nothing to offer from it. Reporting that is what lets the app fall back cleanly.
  if (!factions.byDetachment.size && !missions.secondaries.length) return null

  return {
    factionKeys: factions.factionKeys,
    factionParents: factions.factionParents,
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
    // A list is read in the rules version it is imported into, which the release beside the base one describes.
    importNames: importNamesOf(releases[0]?.names, releases[0]?.entries ?? {}, legacyImportIds, rulesVersion),
    ...(releases[0]?.dataBuild ? { appDataBuild: releases[0].dataBuild } : {}),
  }
}
