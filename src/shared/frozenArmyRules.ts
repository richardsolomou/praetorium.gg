import type { Stratagem } from '../core/battle'
import { currentStratagemId } from '../core/legacyStratagemIds'
import type { selectedBattleDetachmentData } from './battleDetachmentData'
import type { factionsFor } from './factionReferences'

type Faction = ReturnType<typeof factionsFor>['factions'][number]
type Selected = ReturnType<typeof selectedBattleDetachmentData>

/** A Stratagem as a battle on a retired rules version keeps it: what playing it needs, and no words of its card. */
export type FrozenStratagem = Stratagem & { type: string | null; core: boolean; vsDataId?: string }

/**
 * What a battle on a retired rules version keeps of its army's rules, so it opens as played once that version's
 * catalogue is gone. Names and identifiers only: no rules text is stored, so a card shows its name, cost and timing, and
 * Praetorium's summary where a VS Data ID was resolved.
 */
export type FrozenArmyRules = {
  faction: Pick<Faction, 'id' | 'slug' | 'name' | 'displayName' | 'icon' | 'edition'> &
    Partial<Pick<Faction, 'withoutDetachments' | 'battleSizes' | 'rulesName' | 'isDefault'>> & {
      detachments: Pick<Faction['detachments'][number], 'id' | 'slug' | 'name' | 'points' | 'dispositions' | 'exclusiveWith' | 'vsDataId'>[]
    }
  stratagems: FrozenStratagem[]
  keywordRules: { name: string }[]
  dataslate: string | null
}

export function frozenArmyRules(faction: Faction, selected: Selected): FrozenArmyRules {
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
      ...(faction.battleSizes ? { battleSizes: faction.battleSizes } : {}),
      ...(faction.rulesName ? { rulesName: faction.rulesName } : {}),
      isDefault: faction.isDefault,
      detachments: faction.detachments.map(({ id, slug, name, points, dispositions, exclusiveWith, vsDataId }) => ({
        id,
        slug,
        name,
        points,
        dispositions,
        exclusiveWith,
        ...(vsDataId ? { vsDataId } : {}),
      })),
    },
    stratagems: [...selected.stratagems.map((stratagem) => frozen(stratagem, false)), ...selected.core.map((stratagem) => frozen(stratagem, true))],
    keywordRules: selected.keywordRules.map(({ name }) => ({ name })),
    dataslate: selected.dataslate,
  }
}
