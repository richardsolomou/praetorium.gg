import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { rosterCombatantsSchema, combatRequestsSchema } from '../../contracts/combatCalculation'
import { forgetMatchupSchema, priceSchema, rememberMatchupSchema } from '../../contracts/schemas'
import { battleCombatants } from '../battleCombatants'
import { app } from '../app'
import { currentUserId, forSignedIn } from '../playerSession'
import { productActions, signedInAction } from '../productActions'
import { mutationRpc, rpc } from '../rpc'
import { combatCalculationPool } from '../combatCalculationPool'
import { calculateRosterGrades } from '../rosterGrades'
import { servedFactionIds } from '../preferenceIds'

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

/** The roster grades for the picks on screen, calculated on the shared combat workers. */
export const rosterGrades = createServerFn({ method: 'POST' })
  .validator(priceSchema)
  .handler(({ data }) => mutationRpc(() => calculateRosterGrades(data, getRequest().signal)))
