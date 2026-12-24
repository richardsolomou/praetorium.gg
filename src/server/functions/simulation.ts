import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import type { z } from 'zod'
import { rosterCombatantsSchema, combatRequestsSchema, matchupEstimateSchema } from '../../contracts/combatCalculation'
import { forgetMatchupSchema, rememberMatchupSchema } from '../../contracts/schemas'
import { battleCombatants } from '../battleCombatants'
import { app } from '../app'
import { currentUserId, forSignedIn } from '../playerSession'
import { productActions, signedInAction } from '../productActions'
import { mutationRpc, rpc } from '../rpc'
import { combatCalculationPool } from '../combatCalculationPool'
import { servedFactionIds } from '../preferenceIds'
import { servedVsDataUnits } from '../servedVsData'
import { standaloneSnapshot } from '../../core/combatantSnapshot'
import { combatMatchup, strongestWeaponPreferences, type CombatRequest } from '../../core/combatMatchup'
import { combatRuleSelections } from '../../core/combatRules'
import { completeAnswer } from '../../shared/combatAnswerCache'
import { matchupInputs } from '../../shared/matchupInputs'
import { datasheetCombatant } from '../../shared/rosterCombatRules'
import { withVsDataSaves } from '../../shared/vsDataSaves'

/** Favourites and remembered pairings under the IDs the faction index advertises (`servedFactionIds`). */
const servedFactions = async () => servedFactionIds((await app().factionsFor())?.factions ?? [])

export const combatantDatasheets = createServerFn({ method: 'POST' })
  .validator(rosterCombatantsSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const read = await battleCombatants(await currentUserId(), data)
      return data.freezeStatus ? read : read.combatants
    }),
  )

export const calculateCombatBatch = createServerFn({ method: 'POST' })
  .validator(combatRequestsSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const controller = new AbortController()
      const signal = AbortSignal.any([getRequest().signal, controller.signal])
      try {
        return await Promise.all(data.map((request) => combatCalculationPool.calculate(request, signal)))
      } catch (error) {
        controller.abort(error)
        throw error
      }
    }),
  )

/** A side as the simulator's screen fields it from `combatantDatasheet`'s answer for the same unit. */
async function matchupSide({ rules, ...data }: z.output<typeof matchupEstimateSchema>['attacker']) {
  const loaded = await app().catalogueFor(data.catalogueId)
  const combatant = loaded && datasheetCombatant(loaded, await app().rulesFor(data.catalogueId), data)
  if (!combatant) return null
  const read = withVsDataSaves(combatant, await servedVsDataUnits(data.catalogueId))
  return standaloneSnapshot(
    read,
    { picks: data.picks, pickIndex: data.pickIndex, models: read.models },
    combatRuleSelections([...read.rules, ...read.companions.flatMap((member) => member.rules)], rules),
  )
}

/**
 * A matchup's weapon choices and result in one answer, for a screen still loading the units, with what they were worked out
 * from (`matchupInputs`). Null where a unit does not load or any part is refused, which the screen then works out and names.
 */
export const estimateMatchup = createServerFn({ method: 'POST' })
  .validator(matchupEstimateSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const [attacker, defender] = await Promise.all([matchupSide(data.attacker), matchupSide(data.defender)])
      if (!attacker || !defender) return null
      const { signal } = getRequest()
      const calculate = (requests: CombatRequest[]) =>
        Promise.all(requests.map((request) => combatCalculationPool.calculate(request, signal)))
      const { adjustments, excluded, allocation } = data
      const preferences = await strongestWeaponPreferences(attacker, defender, data, adjustments, calculate)
      const matchup = combatMatchup(attacker, defender, { preferences, excluded, allocation })
      const [answer] = await calculate([{ ...matchup.request(adjustments), breakdown: true }])
      if (!answer || !completeAnswer(answer)) return null
      return { inputs: await matchupInputs(attacker, defender, data, adjustments), preferences, answer }
    }),
  )

/** Empty for a guest, whose matchups stay on their device. */
export const recentMatchups = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() => forSignedIn([], async (id) => app().service.preferencesService.recentMatchups(id, await servedFactions()))),
)

export const rememberMatchup = createServerFn({ method: 'POST' })
  .validator(rememberMatchupSchema)
  .handler(({ data }) => signedInAction(productActions.rememberMatchup, data))

export const forgetMatchup = createServerFn({ method: 'POST' })
  .validator(forgetMatchupSchema)
  .handler(({ data }) => signedInAction(productActions.forgetMatchup, data))
