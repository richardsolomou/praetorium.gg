import { absentDetachmentRuleKeys } from './absentAbilities'
import fs from 'node:fs'
import path from 'node:path'
import { routeSlug } from '../core/slug'
import { uniqueBy } from '../core/collections'
import { loadDatacardsSteps } from './datacards'
import { factionsFromDatacards } from './datacardFactions'
import { missionTerrain } from './missionTerrain'
import { kotcTerrain } from './kotcTerrain'
import { combatPatrolTerrain } from './combatPatrolTerrain'
import { readVsDataRelease } from './vsDataSummaries'
import { vsDataMissions } from './vsDataMissions'
import { unfiledStratagems, vsDataStratagems } from './vsDataStratagems'
import { vsDataIndex } from '../shared/vsData'
import { importNamesOf } from '../shared/importNames'
import { legacyImportIds } from './legacyNames'
import { vsDataRuleDocuments } from '../shared/ruleDocuments'
import { formerRuleIds } from '../core/legacyRuleIds'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { catalogueDirectory } from './catalogueIndex'
import { type LoadedCatalogue } from '../shared/catalogueIndex'
import { missingArmyRulesFromCatalogueSteps } from './catalogueArmyRules'
import { withDefinitionTokens } from './sourceTexts'
import { joinKey } from '../core/text'
import { type LoadedRules } from '../shared/rules'
import { completeSteps, type Steps } from '../shared/steps'
export function loadRules(...args: Parameters<typeof loadRulesSteps>): LoadedRules | null {
  return completeSteps(loadRulesSteps(...args))
}

export function* loadRulesSteps(
  directory = catalogueDirectory(),
  {
    battlemasterDirectory = path.join(directory, 'battlemaster'),
    iconDirectory = fs.existsSync(path.join(directory, 'icons')) ? path.join(directory, 'icons') : path.join(directory, 'faction-icons'),
    datacardsDirectory = path.join(directory, 'datacards', '11th', 'gdc'),
    snapshotDirectory = directory,
    rulesVersion,
    catalogue,
  }: {
    battlemasterDirectory?: string
    iconDirectory?: string
    datacardsDirectory?: string
    /** The snapshot root, holding the VS Data releases and the composition that says where its files live upstream. */
    snapshotDirectory?: string
    /** The rules version whose Stratagems these rules read. */
    rulesVersion?: string
    /** The catalogue already read, whose cards are parsed once and whose tokens the army rules read from its files take. */
    catalogue?: Pick<LoadedCatalogue, 'datacards' | 'definitions'>
  } = {},
): Steps<LoadedRules | null> {
  const datacards = catalogue?.datacards ?? (yield* loadDatacardsSteps(datacardsDirectory))
  // Missions are the current pack's whatever the rules version. Stratagems are the rules version's own, each Detachment's
  // the ones its release lists for it; a listed card its release does not type plays as the base release types it. No
  // card's words are read here: a Stratagem's words are its VS Data summary, and its combat is its record's facts.
  const vsData = readVsDataRelease(snapshotDirectory)
  const releases = [rulesVersion ? readVsDataRelease(snapshotDirectory, rulesVersion) : null, vsData].filter((release) => release !== null)
  const pools = releases.map((release) => vsDataStratagems(release.stratagems, release.detachments))
  const indexes = releases.map((release) => vsDataIndex(release.entries))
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
  // The Game Datacards IDs of the Enhancements a release lists, through the aliases VS Data gives them.
  const enhancementIds = (ids: readonly string[]) =>
    ids.flatMap((id) =>
      indexes
        .flatMap((index) => index.aliasesOf({ kind: 'ability', id }))
        .flatMap((alias) => (alias.startsWith('gdc.enhancement.') ? [alias.slice('gdc.enhancement.'.length).replaceAll('.', '-')] : [])),
    )
  const core = pools[0]?.core ?? []
  const absentRules = absentDetachmentRuleKeys(releases[0] ?? null)
  const factions = factionsFromDatacards(
    datacards,
    iconDirectory,
    (name, owners) => {
      const { cards, unlisted, listing } = inDetachment(name, owners)
      if (listing?.absent) return { absent: true, stratagems: [] }
      return {
        stratagems: cards,
        ...(listing
          ? {
              stratagemsUnlisted: unlisted,
              enhancements: new Set(enhancementIds(listing.enhancements)),
              enhancementsUnlisted: listing.enhancementsUnlisted,
            }
          : {}),
      }
    },
    absentRules,
    // The rules version's own release first, as for its Stratagems, then the base's.
    (aliases) => indexes.flatMap((index) => index.entry(aliases) ?? []).find((ref) => ref.kind === 'ability')?.id,
  )
  const missing = yield* missingArmyRulesFromCatalogueSteps(path.join(directory, 'definitions'), datacards)
  const catalogueRules = catalogue?.definitions ? withDefinitionTokens(missing, catalogue.definitions.token) : missing
  // A core ability a faction lists among its army rules, as the Adeptus Titanicus list Super-heavy Walker, is VS Data's.
  const coreAbilities = new Set(
    Object.entries(releases[0]?.keywords ?? {}).flatMap(([key, name]) => (key.startsWith('core-ability:') ? [joinKey(name)] : [])),
  )
  const supplementalArmyRules = new Map(catalogueRules)
  for (const content of new Set(datacards.factions.values())) {
    const faction = routeSlug(content.name)
    const sourceRules = catalogueRules.get(faction) ?? []
    const keywordMissing = [...content.factionAbilityNames].flatMap((name) => {
      if (content.armyRules.some((rule) => routeSlug(rule.name) === routeSlug(name))) return []
      return coreAbilities.has(joinKey(name)) ? [{ name, description: '' }] : []
    })
    const preferred = new Set(keywordMissing.map((rule) => routeSlug(rule.name)))
    const selected = [...keywordMissing, ...sourceRules.filter((rule) => !preferred.has(routeSlug(rule.name)))]
    if (selected.length) supplementalArmyRules.set(faction, selected)
  }
  const packs = vsData?.missionPacks ?? []
  const missions = vsDataMissions(packs, vsData?.missionActions ?? [])
  yield
  const { terrainLayouts, deployments } = missionTerrain(packs, battlemasterDirectory)
  yield
  for (const kotc of kotcTerrain(vsData?.terrain ?? [])) {
    deployments.push(kotc.deployment)
    terrainLayouts.push(kotc.layout)
  }
  const patrol = combatPatrolTerrain(packs, battlemasterDirectory)
  deployments.push(...patrol.deployments)
  terrainLayouts.push(...patrol.terrainLayouts)

  // The dataset is optional, and an instance without its two headline parts has
  // nothing to offer from it. Reporting that is what lets the app fall back cleanly.
  if (!factions.byDetachment.size && !missions.secondaries.length) return null

  const abilityDescriptions = new Map(datacards.armyRules)
  for (const rules of supplementalArmyRules.values()) {
    for (const rule of rules) {
      const key = routeSlug(rule.name)
      if (!abilityDescriptions.has(key)) abilityDescriptions.set(key, rule.description)
    }
  }
  return {
    abilityDescriptions,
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
    factionRules: factions.factionRules,
    supplementalArmyRules,
    core: core.map(({ type: _type, ...card }) => card),
    coreDetails: core.map((card) => {
      // Written only for tabs on the release before Stratagems read their records, which read a download this code saves
      // and fight a core Stratagem by its card's words (`coreStratagemTexts`): through the Game Datacards IDs VS Data aliases.
      const description = indexes
        .flatMap((index) => index.aliasesOf({ kind: 'ability', id: card.key }))
        .map((alias) => datacards.coreStratagemTexts?.get(alias.replace(/^gdc\.(?:core\.)?stratagem\./, '').replaceAll('.', '-')))
        .find(Boolean)
      return { id: card.key, type: card.type, ...(description ? { description } : {}) }
    }),
    ruleDocuments: vsDataRuleDocuments(
      releases[0]?.coreRules ?? [],
      // The rules version's own CP wins over the base release's, as later entries of the map do.
      releases.toReversed().flatMap((release) => release.stratagems),
      formerRuleIds,
    ),
    ...missions,
    deployments,
    terrainLayouts,
    terrainTemplates: [],
    dataslate: null,
    // A list is read in the rules version it is imported into, which the release beside the base one describes.
    importNames: importNamesOf(releases[0]?.names, releases[0]?.entries ?? {}, legacyImportIds, rulesVersion),
    ...(releases[0]?.dataBuild ? { appDataBuild: releases[0].dataBuild } : {}),
  }
}
