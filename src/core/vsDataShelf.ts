import type { VsDataDefinitions } from './vsDataConstruction'

/**
 * EPIC HERO or CHARACTER where any model has it, then the first model's others, as VS Data has no field for a unit's shelf;
 * differs from the catalogue's shelves on nine datasheets (#2760).
 */
export function vsShelfKeywords(definitions: VsDataDefinitions, unitId: string, own: readonly string[]): string[] {
  const models = definitions.modelsOf(unitId)
  const anyHas = (keyword: string) => models.some((model) => model.data.keywords?.includes(keyword))
  const role = ['EPIC HERO', 'CHARACTER'].find(anyHas)
  const first = (models[0]?.data.keywords ?? []).filter((keyword) => keyword !== 'EPIC HERO' && keyword !== 'CHARACTER')
  return [...new Set([...own, ...(role ? [role] : []), ...first])]
}
