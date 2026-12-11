import type { CatalogueEdition } from '../../../core/catalogueEdition'
import { onFoldedEdition } from '../../../core/editionMigrations'
import { currentCatalogueFamilyId } from '../../../core/retiredCatalogueIds'

type Option = { id: string; edition?: Pick<CatalogueEdition, 'status'> | null; isDefault?: boolean }

/**
 * The rules versions a roster's setup offers for the draft's army, the default first. Lists always move to the latest
 * rules, so a retired version is offered only as the one the list is saved on: its source's, else its own. A roster saved
 * on a folded version reads on the version it folded into, so that one is never offered.
 */
export function rulesVersionChoices<T extends Option>(
  options: readonly T[],
  draftCatalogueId: string,
  sourceCatalogueId: string | undefined,
  savedCatalogueId: string,
): T[] {
  const savedOn = sourceCatalogueId ?? savedCatalogueId
  return options
    .filter(
      (entry) =>
        currentCatalogueFamilyId(entry.id) === currentCatalogueFamilyId(draftCatalogueId) &&
        !onFoldedEdition(entry.id) &&
        (entry.edition?.status !== 'retired' || entry.id === savedOn),
    )
    .toSorted((left, right) => Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault)))
}
