import { weaponProfilesFor } from '../../src/client/features/rosters/builder/loadoutModel'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import { buildRosterPick } from '../../src/shared/rosterDatasheetContext'
import { vsOnlyUnitsIn } from '../../src/shared/vsDataOffers'
import { vsDefinitionsOf } from '../../src/shared/vsDataBuild'
import { vsFirstPickOf } from '../../src/shared/vsDataPicks'
import { vsOnlyLoadout } from '../../src/shared/vsOnlySheet'

/**
 * Every loadout row of every unit, as the builder first adds it, whose weapon profiles are not the ones VS Data links to
 * the wargear it holds. A profile VS Data links to no wargear is left out, as only its name can place it.
 */
export function misplacedWeaponProfiles(loaded: LoadedCatalogue) {
  const definitions = vsDefinitionsOf(loaded)!
  const seen = new Set<string>()
  const misplaced: string[] = []
  let rows = 0
  for (const { id: catalogueId } of loaded.factions)
    for (const { entryId, unit } of vsOnlyUnitsIn(loaded, catalogueId)) {
      if (seen.has(unit.id)) continue
      const vs = vsFirstPickOf(loaded, { catalogueId, detachmentIds: [] }, entryId)
      const built = vs && buildRosterPick(loaded, catalogueId, [], { entryId, vs })
      const sheet = built && vsOnlyLoadout(loaded, catalogueId, entryId, built.vs)
      if (!sheet) continue
      seen.add(unit.id)
      const profiles = sheet.available.profiles
      const printed = (id: string) => {
        const { name, type, values } = profiles.find((profile) => profile.id === id)!
        return JSON.stringify([name.toLowerCase(), type, values])
      }
      const linked = definitions.weaponProfilesOf(unit.id).flatMap(({ id, data }) => (data.wargear ? [{ id, wargear: data.wargear }] : []))
      for (const row of built.vs.models.flatMap((model) => [...model.fixed, ...model.rows])) {
        rows += 1
        // Two profiles that print the same are shown once.
        const wanted = new Set(linked.filter(({ wargear }) => row.wargearIds?.includes(wargear)).map(({ id }) => printed(id)))
        const shown = new Set(
          weaponProfilesFor(row, profiles)
            .filter(({ id }) => linked.some((profile) => profile.id === id))
            .map(({ id }) => printed(id)),
        )
        if (wanted.size !== shown.size || [...wanted].some((profile) => !shown.has(profile)))
          misplaced.push(`${unit.id}: ${row.name} shows ${shown.size} of its ${wanted.size} profiles`)
      }
    }
  return { rows, misplaced }
}
