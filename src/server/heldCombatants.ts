import type { z } from 'zod'
import type { rosterCombatantsSchema } from '../contracts/combatCalculation'
import type { datasheetSchema } from '../contracts/schemas'
import { RecentlyUsed, remember } from '../core/collections'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { datasheetCombatant } from '../shared/rosterCombatRules'
import { servedRosterCombatantSteps } from '../shared/rosterCombatants'
import type { LoadedRules } from '../shared/rules'
import type { VsDataUnits } from '../shared/vsData'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { app } from './app'
import { completeStepsCooperatively } from './canonicalCatalogue'
import { servedVsDataUnits } from './servedVsData'

/** A few tens of kilobytes each, for each rules version. */
const COMBATANTS_HELD = 256

type Sources = { rules: LoadedRules | null; units: VsDataUnits | null | undefined }
type Held<T> = Sources & { combatant: T }
type HeldByCatalogue<T> = WeakMap<LoadedCatalogue, RecentlyUsed<string, Held<T>>>

/** Every unit a request names is worked out from the whole list, and the simulator asks for the same ones again and again. */
function combatantsHeld<T>() {
  const byCatalogue: HeldByCatalogue<T> = new WeakMap()
  return (loaded: LoadedCatalogue, { rules, units }: Sources) => {
    const held = remember(byCatalogue, loaded, () => new RecentlyUsed<string, Held<T>>(COMBATANTS_HELD))
    return {
      get: (key: string) => {
        const found = held.get(key)
        return found?.rules === rules && found.units === units ? found : undefined
      },
      set: (key: string, combatant: T) => held.set(key, { rules, units, combatant }),
    }
  }
}

const datasheets = combatantsHeld<ReturnType<typeof datasheetCombatant>>()
type DatasheetRead = Omit<z.output<typeof datasheetSchema>, 'battle'> & {
  battle?: unknown
  freezeStatus?: unknown
  inactivePicks?: number[]
}

/** As the catalogue reads it, never as a battle froze it. */
export async function servedDatasheetCombatant(
  loaded: LoadedCatalogue,
  { battle: _battle, freezeStatus: _freezeStatus, inactivePicks = [], ...data }: DatasheetRead,
) {
  const [rules, units] = await Promise.all([app().rulesFor(data.catalogueId), servedVsDataUnits(data.catalogueId)])
  const held = datasheets(loaded, { rules, units })
  const key = JSON.stringify([data, inactivePicks])
  const found = held.get(key)
  if (found) return found.combatant
  const read = datasheetCombatant(loaded, rules, { ...data, inactivePicks })
  const combatant = read && withVsDataSaves(read, units)
  held.set(key, combatant)
  return combatant
}

type ListCombatants = ReturnType<typeof servedRosterCombatantSteps> extends Generator<unknown, infer T> ? T : never
const listed = combatantsHeld<ListCombatants[number]>()
type ListRead = Omit<z.output<typeof rosterCombatantsSchema>, 'battle' | 'freezeStatus'>

export async function servedRosterCombatants(loaded: LoadedCatalogue, { pickIndices, ...list }: ListRead): Promise<ListCombatants> {
  const [rules, units] = await Promise.all([app().rulesFor(list.catalogueId), servedVsDataUnits(list.catalogueId)])
  const held = listed(loaded, { rules, units })
  const text = JSON.stringify(list)
  const keyOf = (pickIndex: number) => `${pickIndex}:${text}`
  const combatants = new Map(
    pickIndices.flatMap((pickIndex) => {
      const found = held.get(keyOf(pickIndex))
      return found ? [[pickIndex, found.combatant] as const] : []
    }),
  )
  const missing = pickIndices.filter((pickIndex) => !combatants.has(pickIndex))
  if (missing.length) {
    const steps = servedRosterCombatantSteps(loaded, rules, units, { ...list, pickIndices: missing })
    for (const [at, combatant] of (await completeStepsCooperatively(steps)).entries()) {
      held.set(keyOf(missing[at]!), combatant)
      combatants.set(missing[at]!, combatant)
    }
  }
  return pickIndices.map((pickIndex) => combatants.get(pickIndex)!)
}
