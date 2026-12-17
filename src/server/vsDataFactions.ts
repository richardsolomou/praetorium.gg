import fs from 'node:fs'
import path from 'node:path'
import { routeSlug } from '../core/slug'
import { compareText, joinKey } from '../core/text'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import { pointsAt } from '../core/vsDataPoints'
import { datacardsFactionKeys, type FactionContent, gdcEnhancementAlias, type LoadedDatacards } from '../shared/datacards'
import { enhancementKey, isUpgrade, withoutUpgrade } from '../shared/mfm'
import { SUPPLEMENTAL_FACTION_ICONS } from './factionIconSources'
import type { DetachmentReference, DetachmentRulesDetail, LoadedFactions } from './rulesFactions'
import type { VsStratagemCard } from './vsDataStratagems'

type ConstructionEnhancement = FactionContent['enhancements'] extends ReadonlyMap<string, readonly (infer Card)[]> ? Card : never

/**
 * Whether a rules version's build has a Detachment at all, its Stratagems by its name, and, where its release lists what
 * the Detachment's build prints, the Stratagems and Enhancements it does not publish, by name. `factions` are the route
 * slugs of the faction owning the Detachment, then its parent's.
 */
export type DetachmentCards = (
  detachment: string,
  factions: readonly string[],
) => {
  /** The rules version's build has no such Detachment. */
  absent?: true
  stratagems: VsStratagemCard[]
  stratagemsUnlisted?: readonly string[]
  enhancementsUnlisted?: readonly string[]
}

/**
 * Stand-in for a converter gap VS Data has queued a fix for (`FACTION_OF` in `detachmentRecords.ts`): `aeldari-2` holds
 * Aeldari Legends units split off by the name "Aeldari", which are `aeldari`'s, so it files no faction of its own.
 */
const FACTION_ALIASES: ReadonlySet<string> = new Set(['aeldari-2'])

type Cards = Pick<LoadedDatacards, 'factions'>

/**
 * Every faction, its parent, and its Detachments with their Enhancements, Upgrades and Stratagems, as the rules version's
 * VS Data records state them: each Detachment its record files under the faction, the Detachment points, Force
 * Dispositions and Enhancement points VS Data gives it, and the Enhancements its record lists, in its order. Maps are
 * keyed by the slug of VS Data's name for the faction, which is the Game Datacards cards', and of the Detachment's name.
 *
 * `cards` lend words alone, where the Game Datacards cards print them: an Enhancement's text and who may take it, and the
 * faction's army rule. Without them every name, number and list is VS Data's, as a snapshot without cards loads it.
 */
export function factionsFromVsData({
  definitions,
  iconDirectory,
  detachmentCards,
  absentRules = () => new Set(),
  aliasesOf = () => [],
  cards,
}: {
  definitions: VsDataDefinitions | null
  iconDirectory: string
  detachmentCards: DetachmentCards
  /** The `abilityKey`s of the rules the rules version marks absent under a Detachment, which every view of its rules leaves out. */
  absentRules?: (faction: string, detachment: string) => ReadonlySet<string>
  /** The aliases VS Data gives a record, by which an Enhancement's Game Datacards card is found. */
  aliasesOf?: (id: string) => readonly string[]
  cards?: Cards
}): LoadedFactions {
  const factions: LoadedFactions = {
    factionNames: new Map(),
    factionIcons: factionIcons(iconDirectory),
    factionRules: new Map(),
    factionKeys: new Map(),
    factionParents: new Map(),
    detachmentReferences: new Map(),
    detachmentDetails: new Map(),
    byDetachment: new Map(),
  }
  if (!definitions) return factions
  const records = definitions.all('faction').filter((faction) => !FACTION_ALIASES.has(faction.id))
  const slugOf = new Map(records.map((faction) => [faction.id, routeSlug(faction.name)]))
  const parentOf = (faction: Definition<'faction'>) => (faction.data.parent ? definitions.get('faction', faction.data.parent) : undefined)
  for (const faction of records) {
    const slug = slugOf.get(faction.id)!
    factions.factionNames.set(slug, faction.name)
    for (const key of datacardsFactionKeys(faction.name)) factions.factionKeys.set(key, slug)
    const parent = faction.data.parent && slugOf.get(faction.data.parent)
    if (parent) factions.factionParents.set(slug, parent)
    const rule = printedArmyRule(cards, faction)
    if (rule) factions.factionRules.set(slug, rule)
  }
  // A faction answers to its own name before another's catalogue name for it.
  for (const slug of slugOf.values()) factions.factionKeys.set(slug, slug)
  for (const detachment of definitions.all('detachment')) {
    const faction = definitions.get('faction', detachment.data.faction)
    const owner = slugOf.get(detachment.data.faction)
    if (!faction || !owner) continue
    const parent = parentOf(faction)
    const listed = detachmentCards(detachment.name, [owner, ...(parent ? [routeSlug(parent.name)] : [])])
    if (listed.absent) continue
    // A chapter's Detachment can be printed on its parent's cards.
    const printed = [faction, ...(parent ? [parent] : [])].flatMap((holder) =>
      [...(cards?.factions.get(routeSlug(holder.name))?.enhancements.values() ?? [])].flat(),
    )
    const id = routeSlug(detachment.name)
    const { reference, detail } = detachmentOf(definitions, detachment, listed, printed, aliasesOf)
    const absent = absentRules(owner, id)
    within(factions.detachmentReferences, owner).set(id, reference)
    within(factions.detachmentDetails, owner).set(id, { id, ...detail, ...(absent.size ? { absentRules: [...absent] } : {}) })
    within(factions.byDetachment, owner).set(
      id,
      listed.stratagems.map(({ type: _type, ...stratagem }) => stratagem),
    )
  }
  // A chapter plays its parent's Detachments beside its own.
  for (const maps of [factions.detachmentReferences, factions.detachmentDetails, factions.byDetachment] as Map<
    string,
    Map<string, unknown>
  >[]) {
    for (const [child, parent] of factions.factionParents) {
      const inherited = maps.get(parent)
      if (!inherited) continue
      const own = within(maps, child)
      for (const [name, value] of inherited) if (!own.has(name)) own.set(name, value)
    }
  }
  return factions
}

function detachmentOf(
  definitions: VsDataDefinitions,
  detachment: Definition<'detachment'>,
  listed: ReturnType<DetachmentCards>,
  printed: readonly ConstructionEnhancement[],
  aliasesOf: (id: string) => readonly string[],
): { reference: DetachmentReference; detail: Omit<DetachmentRulesDetail, 'id'> } {
  const priced = (ref: { kind: 'detachment' } | { kind: 'enhancement'; enhancement: string }) => {
    const found = pointsAt(definitions.points, { ...ref, faction: detachment.data.faction, detachment: detachment.id })
    return found.ok ? found.points : null
  }
  const points = priced({ kind: 'detachment' })
  const dispositions = (detachment.data.dispositions ?? []).map((id) => id.slice(id.lastIndexOf('.') + 1))
  // VS Data gives both or neither, as a Detachment's construction card printed them.
  const construction = points !== null && dispositions.length ? { points, dispositions } : { points: null, dispositions: [] }
  // The card printing an Enhancement, by the Game Datacards ID VS Data aliases its record to, else by its name.
  const cardOf = (enhancement: Definition<'enhancement'>) => {
    const aliases = new Set(aliasesOf(enhancement.id))
    return (
      printed.find((card) => card.ids?.some((cardId) => aliases.has(gdcEnhancementAlias(cardId)))) ??
      printed.find((card) => enhancementKey(card.name) === enhancementKey(enhancement.name))
    )
  }
  const records = (detachment.data.enhancements ?? []).flatMap((id) => definitions.get('enhancement', id) ?? [])
  const enhancements: DetachmentRulesDetail['enhancements'] = [
    ...records
      .filter((enhancement) => enhancement.data.type !== 'upgrade')
      .map((enhancement) => {
        const card = cardOf(enhancement)
        return {
          name: enhancement.name,
          points: priced({ kind: 'enhancement', enhancement: enhancement.id }),
          description: card?.description ?? null,
          eligibility: card?.eligibility ?? null,
          vsDataId: enhancement.id,
        }
      }),
    // Printed in this build but not yet published, so shown by name like any card without a summary.
    ...(listed.enhancementsUnlisted ?? [])
      .filter((name) => !isUpgrade(name) && !records.some((enhancement) => enhancementKey(enhancement.name) === enhancementKey(name)))
      .map((name) => ({ name, points: null, description: null, eligibility: null })),
  ]
  const upgrades: DetachmentRulesDetail['upgrades'] = records
    .filter((enhancement) => enhancement.data.type === 'upgrade')
    .map((enhancement) => ({
      name: withoutUpgrade(enhancement.name),
      points: priced({ kind: 'enhancement', enhancement: enhancement.id }),
      description: cardOf(enhancement)?.description ?? null,
      vsDataId: enhancement.id,
    }))
  const stratagems: DetachmentRulesDetail['stratagems'] = [
    ...listed.stratagems.map((card) => ({
      id: card.key,
      name: card.name,
      cp: card.cp,
      type: card.type,
      phases: card.phases ?? [],
      turn: card.turn ?? null,
      ...(card.windows ? { windows: card.windows } : {}),
    })),
    // Printed in this build but not yet published, so shown by name like any card without a summary.
    ...(listed.stratagemsUnlisted ?? []).map((unlisted) => ({
      id: `${routeSlug(detachment.name)}.${routeSlug(unlisted)}`,
      name: unlisted,
      cp: null,
      type: null,
      phases: [],
      turn: null,
    })),
  ].sort((a, b) => compareText(a.name, b.name))
  return {
    reference: { enhancements: enhancements.length, upgrades: upgrades.length, stratagems: listed.stratagems.length, ...construction },
    detail: {
      name: detachment.name,
      ...construction,
      // A Detachment's rules are its VS Data record's (`withVsDetachmentRecord`). The empty list stays in the offline
      // download, which a tab still running the previous release reads.
      rules: [],
      enhancements,
      upgrades,
      stratagems,
    },
  }
}

/**
 * The army rule a faction's datasheets print, with its card's words: only the faction page reads it, for a book whose
 * cards list no army rules. None without cards.
 */
function printedArmyRule(cards: Cards | undefined, faction: Definition<'faction'>) {
  const content = cards?.factions.get(routeSlug(faction.name))
  // Only the faction the cards are filed under prints its rule, not each name the file answers to.
  if (!content || routeSlug(content.name) !== routeSlug(faction.name)) return undefined
  return content.armyRules.find((rule) => [...content.factionAbilityNames].some((name) => joinKey(name) === joinKey(rule.name)))
}

function within<T>(maps: Map<string, Map<string, T>>, key: string) {
  const map = maps.get(key) ?? new Map<string, T>()
  maps.set(key, map)
  return map
}

function factionIcons(iconDirectory: string) {
  const icons = new Map<string, string>()
  if (fs.existsSync(iconDirectory)) {
    for (const file of fs.readdirSync(iconDirectory).filter((name) => /^[a-z0-9-]+\.svg$/.test(name))) {
      icons.set(file.slice(0, -4), `data:image/svg+xml;base64,${fs.readFileSync(path.join(iconDirectory, file)).toString('base64')}`)
    }
  }
  const astartes = icons.get('adeptus-astartes')
  if (astartes) icons.set('space-marines', astartes)
  for (const { id, logoUrl } of SUPPLEMENTAL_FACTION_ICONS) if (!icons.has(id)) icons.set(id, logoUrl)
  return icons
}
