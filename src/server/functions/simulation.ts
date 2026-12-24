import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import type { z } from 'zod'
import { COMBAT_BATCH_SIZE, rosterCombatantsSchema, combatRequestsSchema, matchupEstimateSchema } from '../../contracts/combatCalculation'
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
import { combatMatchup, strongestWeaponPreferences, type CombatAnswer, type CombatRequest } from '../../core/combatMatchup'
import { chunks } from '../../core/collections'
import { combatRuleSelections } from '../../core/combatRules'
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

/**
 * Runs `work` with calculations on the pool, at most a call's share of them (`COMBAT_BATCH_SIZE`) at a time, as the pool
 * refuses everyone's past its limit. Those still waiting stop with the first that fails, or once the caller leaves.
 */
async function withCalculations<T>(work: (calculate: (requests: readonly CombatRequest[]) => Promise<CombatAnswer[]>) => Promise<T>) {
  const controller = new AbortController()
  const signal = AbortSignal.any([getRequest().signal, controller.signal])
  try {
    return await work(async (requests) => {
      const answers: CombatAnswer[] = []
      for (const batch of chunks(requests, COMBAT_BATCH_SIZE))
        answers.push(...(await Promise.all(batch.map((request) => combatCalculationPool.calculate(request, signal)))))
      return answers
    })
  } catch (error) {
    controller.abort(error)
    throw error
  }
}

export const calculateCombatBatch = createServerFn({ method: 'POST' })
  .validator(combatRequestsSchema)
  .handler(({ data }) => mutationRpc(() => withCalculations((calculate) => calculate(data))))

/** The most units the simulator joins to one, as a shared link holds them. */
const MAX_JOINED = 7

/** A side as the simulator's screen fields it from `combatantDatasheet`'s answer for the same unit. */
async function matchupSide({ rules, ...data }: z.output<typeof matchupEstimateSchema>['attacker']) {
  const loaded = await app().catalogueFor(data.catalogueId)
  const combatant = loaded && datasheetCombatant(loaded, await app().rulesFor(data.catalogueId), data)
  if (!combatant || combatant.companions.length > MAX_JOINED) return null
  const read = withVsDataSaves(combatant, await servedVsDataUnits(data.catalogueId))
  return standaloneSnapshot(
    read,
    { picks: data.picks, pickIndex: data.pickIndex, models: read.models },
    combatRuleSelections([...read.rules, ...read.companions.flatMap((member) => member.rules)], rules),
  )
}

/**
 * A matchup's weapon choices and result in one answer, for a screen still loading the units, with what they were worked out
 * from (`matchupInputs`). Null where a unit does not load, which the screen then names.
 */
export const estimateMatchup = createServerFn({ method: 'POST' })
  .validator(matchupEstimateSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const [attacker, defender] = await Promise.all([matchupSide(data.attacker), matchupSide(data.defender)])
      if (!attacker || !defender) return null
      const { adjustments, excluded, allocation } = data
      return withCalculations(async (calculate) => {
        const preferences = await strongestWeaponPreferences(attacker, defender, data, adjustments, calculate)
        const matchup = combatMatchup(attacker, defender, { preferences, excluded, allocation })
        const [answer] = await calculate([{ ...matchup.request(adjustments), breakdown: true }])
        return { inputs: await matchupInputs(attacker, defender, data, adjustments), preferences, answer: answer! }
      })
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
