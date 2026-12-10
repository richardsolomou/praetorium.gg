import type { Stratagem } from '../core/battle'
import { catalogueEditionId, editionCatalogueId } from '../core/catalogueEdition'
import type { FrozenArmyRules } from '../core/commands'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { historyList } from '../core/historyIds'
import type { RosterPick } from '../core/roster'
import type { selectedBattleDetachmentData } from './battleDetachmentData'
import type { factionsFor } from './factionReferences'

type Faction = ReturnType<typeof factionsFor>['factions'][number]
type FrozenStratagem = FrozenArmyRules['stratagems'][number]

/** An army's rules as its battle keeps them once their rules version retires: no card's words, only what names it. */
export function frozenArmyRules(faction: Faction, selected: ReturnType<typeof selectedBattleDetachmentData>): FrozenArmyRules {
  const written = new Map(selected.written.map((card) => [card.key, card]))
  const frozen = (stratagem: Stratagem, core: boolean): FrozenStratagem => {
    // A card VS Data publishes is written under its VS Data ID, which a battle may hold by an older one.
    const card = written.get(currentStratagemId(stratagem.key))
    return { ...stratagem, type: card?.type ?? null, core, ...(card ? { vsDataId: card.key } : {}) }
  }
  return {
    faction: {
      id: faction.id,
      slug: faction.slug,
      name: faction.name,
      displayName: faction.displayName,
      icon: faction.icon,
      edition: faction.edition,
      ...(faction.withoutDetachments ? { withoutDetachments: faction.withoutDetachments } : {}),
      ...(faction.battleSizes ? { battleSizes: [...faction.battleSizes] } : {}),
      ...(faction.rulesName ? { rulesName: faction.rulesName } : {}),
      ...(faction.isDefault !== undefined ? { isDefault: faction.isDefault } : {}),
      detachments: faction.detachments.map(({ id, slug, name, points, dispositions, exclusiveWith, vsDataId }) => ({
        id,
        slug,
        name,
        points,
        dispositions: [...dispositions],
        exclusiveWith: [...exclusiveWith],
        ...(vsDataId ? { vsDataId } : {}),
      })),
    },
    stratagems: [
      ...selected.stratagems.map((stratagem) => frozen(stratagem, false)),
      ...selected.core.map((stratagem) => frozen(stratagem, true)),
    ],
    keywordRules: selected.keywordRules.map(({ name }) => ({ name })),
    dataslate: selected.dataslate,
  }
}

/**
 * A frozen army's rules in the shape the catalogue answers them. A card the freeze found in VS Data is written by
 * that ID, which is where its summary is looked up; the rest show their name, cost and timing alone.
 */
export function frozenDetachmentRules(frozen: FrozenArmyRules) {
  const played = ({ type: _type, core: _core, vsDataId: _vsDataId, ...stratagem }: FrozenStratagem): Stratagem => stratagem
  return {
    dataslate: frozen.dataslate,
    stratagems: frozen.stratagems.filter((stratagem) => !stratagem.core).map(played),
    core: frozen.stratagems.filter((stratagem) => stratagem.core).map(played),
    written: frozen.stratagems.flatMap(({ vsDataId, type }) => (vsDataId ? [{ key: vsDataId, type }] : [])),
  }
}

/**
 * The rules version a new base replaced, which a plain book ID meant until `until`, once the deploy serving the new base
 * finished, on any catalogue but the new base's `revision`.
 */
export type ReplacedRulesVersion = { edition: string; until: number; revision: string }

/**
 * How the freeze treats an army, read as its battle reads it: a plain book ID is dated by when the battle took it and by
 * the Detachments and picks it was built with. `retired` names the catalogue to freeze it from; `unknown` is a rules
 * version the snapshot has no record of, which the freeze refuses rather than mistakes for the current one.
 */
export function fieldedArmyVersion(
  built: { catalogueId: string; revision?: string; detachmentIds?: readonly string[]; picks?: readonly RosterPick[] },
  fieldedAt: number | undefined,
  editions: ReadonlyMap<string, 'retired' | 'served'>,
  replaced?: ReplacedRulesVersion,
): { kind: 'retired'; catalogueId: string } | { kind: 'current' } | { kind: 'unknown' } {
  const { catalogueId } = historyList({
    catalogueId: built.catalogueId,
    detachmentIds: built.detachmentIds ?? [],
    ...(built.picks ? { picks: built.picks } : {}),
  })
  const edition = catalogueEditionId(catalogueId)
  // A plain book ID names whichever version was the base then, so an army fielded before the base changed played the
  // version it replaced. The army's catalogue revision tells the two apart while old and new servers overlap, and an
  // offline army synced since was priced on the new base, whenever its device recorded it. That version's data holds
  // every book, advertised or not, so the freeze reads it there.
  if (
    !edition &&
    replaced &&
    editions.get(replaced.edition) === 'retired' &&
    fieldedAt !== undefined &&
    fieldedAt < replaced.until &&
    built.revision !== replaced.revision
  )
    return { kind: 'retired', catalogueId: editionCatalogueId(replaced.edition, catalogueId) }
  if (!edition) return { kind: 'current' }
  const status = editions.get(edition)
  return status === 'retired' ? { kind: 'retired', catalogueId } : status === 'served' ? { kind: 'current' } : { kind: 'unknown' }
}

/** A frozen army's faction as a reader shows it: its Detachments name no reference page, which left with its rules version. */
export const frozenFaction = (frozen: FrozenArmyRules) => ({
  ...frozen.faction,
  detachments: frozen.faction.detachments.map((detachment) => ({ ...detachment, referenceRoute: null })),
})
