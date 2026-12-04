/**
 * How many of a selection the unit fields from the one number it stores.
 *
 * Most entries store what a single holder holds, and are counted once for every holder.
 * A `collective` weapon, and every option of a group that holds one, stores BattleScribe's
 * total instead: its immediate holder's number times its share of each. Under a squad of
 * ten models that is ten weapons stored as one number; under a kit each of two sergeants
 * takes, stored once, it is one sergeant's weapon, and the unit fields two. Every reader of
 * a count — the evaluator pricing a selection or scaling a per-model constraint, the
 * expander filling a requirement, the choices offering room, the wargear list adding up
 * pieces — asks these questions here.
 */

import { type CatalogueIndex, type Definition, definitionAndTarget, resolve } from './catalogue'
import { remember } from './collections'

// Every count the evaluator reads asks these of a definition, and a loaded catalogue's definitions never change.
const collectiveCache = new WeakMap<CatalogueIndex, WeakMap<Definition, boolean>>()
const collectiveGroupCache = new WeakMap<CatalogueIndex, WeakMap<Definition, boolean>>()

/** The entry itself is marked as storing the unit's total. */
export function isCollective(definition: Definition, index: CatalogueIndex): boolean {
  return remember(
    remember(collectiveCache, index, () => new WeakMap()),
    definition,
    () => {
      const target = resolve(definition, index)
      return Boolean(('collective' in definition && definition.collective) || ('collective' in target && target.collective))
    },
  )
}

/** A group whose options share one squad-wide capacity, because one of them stores the unit's total. */
export function isCollectiveGroup(definition: Definition, index: CatalogueIndex): boolean {
  return remember(
    remember(collectiveGroupCache, index, () => new WeakMap()),
    definition,
    () => {
      const target = resolve(definition, index)
      if (target.type !== undefined) return false
      const children = definitionAndTarget(definition, index).flatMap((holder) => [
        ...(holder.selectionEntries ?? []),
        ...(holder.selectionEntryGroups ?? []),
        ...(holder.entryLinks ?? []).filter((link) => index.definitions.has(link.targetId)),
      ])
      return children.some((child) => isCollective(child, index))
    },
  )
}

/**
 * Whether a child's stored count is already the unit's total, given the entry or group it
 * sits in. A group holds no count of its own, so it passes its holders' count through.
 */
export function storesUnitTotal(definition: Definition, holder: Definition | undefined, index: CatalogueIndex): boolean {
  if (isCollective(definition, index)) return true
  return resolve(definition, index).type !== undefined && Boolean(holder && isCollectiveGroup(holder, index))
}

/**
 * How many of a child the unit fields: its stored number once for each of the `holders` above it, or, where that number
 * is a total, scaled by how many of its holder the unit fields for each one stored (`perStored`, from `fieldedPerStored`).
 */
export function fieldedCount(
  definition: Definition | undefined,
  holder: Definition | undefined,
  index: CatalogueIndex,
  stored: number,
  holders: number,
  perStored: number,
): number {
  return definition && storesUnitTotal(definition, holder, index) ? stored * perStored : holders * stored
}

/**
 * What the totals a selection holds scale by: how many of it the unit fields for each one stored. A group holds no
 * count of its own, so it passes its holder's on; a selection storing none, as a model kind a refit left at 0×, holds
 * no one's.
 */
export function fieldedPerStored(
  definition: Definition | undefined,
  index: CatalogueIndex,
  stored: number,
  fielded: number,
  inherited: number,
): number {
  if (!definition || resolve(definition, index).type === undefined) return inherited
  return stored > 0 ? fielded / stored : 0
}

/**
 * How many carriers a child's per-model (`@parent`) constraint is counted against: the
 * models holding it when its count is a unit total, one otherwise. A group takes the
 * factor of what it holds, because the constraint is written on the group and meant per
 * model.
 */
export function scaleOf(definition: Definition, holder: Definition | undefined, index: CatalogueIndex, carriers: number): number {
  if (storesUnitTotal(definition, holder, index)) return carriers
  return resolve(definition, index).type === undefined && isCollectiveGroup(definition, index) ? carriers : 1
}
