import rawOptions from '../../catalogue/legacy-ids/options.json' with { type: 'json' }
import { catalogueEditionId } from '../core/catalogueEdition'
import { legacyOptionSelections, legacyOptionsSchema } from '../core/legacyIds'
import type { RosterPick, VsPick } from '../core/roster'
import { bookKey } from '../shared/vsDataPoints'
import { legacyUnitIds } from './vsDataPoints'

/**
 * Damned Legionnaires [Legends], saved before the builder used VS Data. MFM 1.7 first left the unit out, so no frozen
 * translation holds it (`translateSavedPicks.ts`), and VS Data v1.9.0 brought it back under an ID of its own. The
 * armies that can't take the Space Marines unit of its name read the saved ID as the returned unit, by their book's rows
 * of `units.json` and `options.json`.
 */
const LEGIONNAIRES = {
  entryId: 'de04-7058-de9d-d8b8',
  unit: 'imperial-agents.damned-legionnaires-legends',
  rulesVersion: 'mfm-1-7',
  sergeant: 'imperial-agents.damned-legionnaires-legends.legionnaire-sergeant',
  legionnaires: 'imperial-agents.damned-legionnaires-legends.legionnaires',
  sizes: { min: 5, max: 10 },
  /** The choice the squad divides, and its options that carry a weapon choice of their own. */
  squad: '971e-e52f-255e-4cb',
  specialists: ['2149-1376-5cea-acbd', '2d15-f4e1-3d0f-d226'],
} as const

const legacyOptions = legacyOptionsSchema.parse(rawOptions).units

/**
 * The VS pick a pick of the old datasheet stands for in a list of `catalogueId`; none for any other pick, in an army that
 * reads the ID as another unit, or where it holds anything the maps don't read, which leaves it for the player to reselect.
 */
export function movedUnitVs(catalogueId: string, pick: RosterPick): VsPick | undefined {
  const { entryId, unit, rulesVersion, sergeant, legionnaires, sizes, squad, specialists } = LEGIONNAIRES
  if (pick.vs || pick.translatedVs || pick.entryId !== entryId) return undefined
  const key = bookKey(catalogueId, entryId)
  const entry = legacyOptions[key]
  if (legacyUnitIds[key] !== unit || entry?.unit !== unit || (catalogueEditionId(catalogueId) ?? rulesVersion) !== rulesVersion)
    return undefined
  const models = pick.models ?? sizes.min
  if (models < sizes.min || models > sizes.max || Object.values(pick.toggles ?? {}).some(Boolean)) return undefined
  // The builder fielded a specialist whose weapon the pick chose, though the squad's own counts may not say so, and none
  // it counts at zero, whose weapon the pick still keeps.
  const choices = Object.entries(pick.choices ?? {})
  const beneath = (specialist: string) => (choice: string) => choice.startsWith(`${squad}/${specialist}/`)
  const counts = specialists.map((id) => ({
    id,
    count: pick.spreads?.[squad]?.[id] ?? (pick.choices?.[squad] === id || choices.some(([choice]) => beneath(id)(choice)) ? 1 : 0),
  }))
  const left = counts.filter(({ count }) => !count).map(({ id }) => beneath(id))
  const taken = { ...pick, choices: Object.fromEntries(choices.filter(([choice]) => !left.some((under) => under(choice)))) }
  const read = legacyOptionSelections(entry, taken, () => 0, [{ key: squad, room: models - 1, chosen: '', options: counts }])
  if (!read) return undefined
  const options = Object.fromEntries(
    Object.entries(read.selections).map(([option, chosen]) => [option, Object.fromEntries(Object.entries(chosen).filter(([, n]) => n))]),
  )
  // Each of its options is one weapon swap for one model.
  if (Object.values(options).some((chosen) => Object.values(chosen).length !== 1 || Object.values(chosen)[0] !== 1)) return undefined
  return { models: { [sergeant]: 1, [legionnaires]: models - 1 }, options }
}

/** `picks` of a list of `catalogueId` with, as `translatedVs`, the VS pick each `movedUnitVs` reads; themselves where it reads none. */
export function withMovedUnits<T extends RosterPick>(catalogueId: string, picks: readonly T[]): readonly T[] {
  const moved = picks.map((pick) => movedUnitVs(catalogueId, pick))
  return moved.some(Boolean) ? picks.map((pick, at) => (moved[at] ? { ...pick, translatedVs: moved[at] } : pick)) : picks
}
