import type { VsDataDefinitions } from './vsDataConstruction'

/**
 * The keywords a VS Data unit is shelved by, given its own keywords: those, then EPIC HERO where any of its models has
 * it, else CHARACTER where any has, then its first model's other keywords, so a squad an officer leads is a Character's
 * and a pack whose first model is a beast is Beasts. VS Data has no field saying which role a unit is shelved under;
 * this rule differs from the catalogue's shelves on nine datasheets (#2760).
 */
export function vsShelfKeywords(definitions: VsDataDefinitions, unitId: string, own: readonly string[]): string[] {
  const models = definitions.modelsOf(unitId)
  const anyHas = (keyword: string) => models.some((model) => model.data.keywords?.includes(keyword))
  const role = ['EPIC HERO', 'CHARACTER'].find(anyHas)
  const first = (models[0]?.data.keywords ?? []).filter((keyword) => keyword !== 'EPIC HERO' && keyword !== 'CHARACTER')
  return [...new Set([...own, ...(role ? [role] : []), ...first])]
}
