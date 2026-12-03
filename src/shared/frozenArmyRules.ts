import type { Stratagem } from '../core/battle'
import { catalogueEditionId } from '../core/catalogueEdition'
import type { FrozenArmyRules } from '../core/commands'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { fieldedRosterIds } from '../core/retiredCatalogueIds'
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
 * How the freeze treats an army, read as its battle reads it: a plain book ID is dated by when the battle took it and by
 * the Detachments and picks it was built with. `retired` names the catalogue to freeze it from; `unknown` is a rules
 * version the snapshot has no record of, which the freeze refuses rather than mistakes for the current one.
 */
export function fieldedArmyVersion(
  built: { catalogueId: string; detachmentIds?: readonly string[]; picks?: readonly RosterPick[] },
  fieldedAt: number | undefined,
  editions: ReadonlyMap<string, 'retired' | 'served'>,
): { kind: 'retired'; catalogueId: string } | { kind: 'current' } | { kind: 'unknown' } {
  const { catalogueId } = fieldedRosterIds(
    { catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], ...(built.picks ? { picks: built.picks } : {}) },
    fieldedAt,
  )
  const edition = catalogueEditionId(catalogueId)
  if (!edition) return { kind: 'current' }
  const status = editions.get(edition)
  return status === 'retired' ? { kind: 'retired', catalogueId } : status === 'served' ? { kind: 'current' } : { kind: 'unknown' }
}

/** A frozen army's faction as a reader shows it: its Detachments name no reference page, which left with its rules version. */
export const frozenFaction = (frozen: FrozenArmyRules) => ({
  ...frozen.faction,
  detachments: frozen.faction.detachments.map((detachment) => ({ ...detachment, referenceRoute: null })),
})

/**
 * Whether a frozen army's rules version has definitely left what this device reads: a faction index it read holds no
 * faction of that version. A failed read, a missing index, a live army or a plain book ID proves nothing, so their
 * failures stay ones to retry. Before the drop a frozen army's version is still served and still loads.
 */
export function frozenVersionGone(
  frozen: boolean,
  catalogueId: string,
  index: { factions: readonly { id: string; edition?: { id: string } | null }[] } | null | undefined,
) {
  const edition = catalogueEditionId(catalogueId)
  if (!frozen || !edition || !index) return false
  return !index.factions.some((faction) => faction.id === catalogueId || faction.edition?.id === edition)
}
