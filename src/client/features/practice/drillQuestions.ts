import type { QueryClient } from '@tanstack/react-query'
import { encodeSimulatorState, simulatorLinkFits } from '../../../contracts/simulatorState'
import { noExclusions, strongestWeaponPreferences } from '../../../core/combatMatchup'
import { combatUnitDefences } from '../../../core/combatUnit'
import { rosterCombatIndices, rosterCombatRequest } from '../../../core/rosterCombatTable'
import { combatantDatasheets } from '../../functions'
import { discoveredTournamentListsQuery, winningListQuery } from '../../queries'
import { combatCalculator } from '../simulator/combatCalculation'
import { rosterCombatSnapshot } from '../simulator/rosterCombat'
import { linkableState, rosterUnitSide } from '../simulator/simulatorSession'
import type { CombatRoster } from '../simulator/useCombatant'
import { shuffle } from '../../../core/swiss'
import { type DrillQuestion, drillPhase, pickOne } from './drill'

/** Pairings tried for one question before giving up, since many attacks can't hurt their target at all. */
const ATTEMPTS = 12

async function fielded(roster: CombatRoster, pickIndex: number, signal: AbortSignal) {
  const [data] = await combatantDatasheets({
    signal,
    data: {
      catalogueId: roster.catalogueId,
      detachmentIds: [...roster.detachmentIds],
      picks: [...roster.picks],
      pickIndices: [pickIndex],
      inactivePicks: [],
    },
  })
  if (!data || data.attachmentErrors.length) return null
  return {
    name: [data.selected.name, ...data.companions.map((member) => member.selected.name)].join(' + '),
    unit: rosterCombatSnapshot(data, roster.picks),
  }
}

/**
 * Asks about one roster's units against units of recent tournament lists, each of its units once before any comes round
 * again. The figures are the simulator's own, at the settings it opens a matchup with.
 */
export function drillQuestions(queryClient: QueryClient, roster: CombatRoster, rosterKey: string) {
  let waiting: number[] = []
  const attacking = () => {
    if (!waiting.length) waiting = shuffle(rosterCombatIndices(roster.picks), Math.random)
    return waiting.pop()
  }
  const opposing = async () => {
    const page = await queryClient.infiniteQuery({ ...discoveredTournamentListsQuery({}), staleTime: 'static' })
    const listed = pickOne(page.pages[0]?.lists ?? [])
    if (!listed) throw new Error('No tournament lists are available yet. Try again in a few minutes.')
    const { list, units } = await queryClient.query({ ...winningListQuery(listed.id), staleTime: 'static' })
    const opponent: CombatRoster = {
      catalogueId: list.catalogueId,
      detachmentIds: list.detachmentIds,
      disposition: list.disposition,
      limit: list.limit,
      picks: units,
      pickIndex: 0,
      waivedRules: [],
      borrowedDetachmentId: null,
      optionalRules: [],
    }
    return { list, opponent, pickIndex: pickOne(rosterCombatIndices(units)) }
  }

  return async (signal: AbortSignal): Promise<DrillQuestion> => {
    const calculator = combatCalculator()
    try {
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        signal.throwIfAborted()
        const at = attacking()
        const { list, opponent, pickIndex } = await opposing()
        if (at === undefined) throw new Error('This roster has no units to practise with.')
        if (pickIndex === undefined) continue
        const [attacker, defender] = await Promise.all([fielded(roster, at, signal), fielded(opponent, pickIndex, signal)])
        if (!attacker || !defender) continue
        const calculate = (requests: Parameters<typeof calculator.calculate>[0]) => calculator.calculate(requests, signal)
        const preferences = await strongestWeaponPreferences(
          attacker.unit,
          defender.unit,
          { preferences: {}, excluded: noExclusions(), allocation: [] },
          {},
          calculate,
        )
        const { request, matchup } = rosterCombatRequest(attacker.unit, defender.unit, undefined, preferences)
        const [answer] = await calculate([request])
        const phase = drillPhase(answer ?? {})
        const target = combatUnitDefences(defender.unit)?.target
        const plan = phase && matchup.plans[phase]
        if (!phase || !target || !plan) continue
        const linkable = linkableState({
          v: 1,
          sides: [rosterUnitSide(roster, rosterKey, at), attachedSide(opponent, pickIndex)],
          swapped: false,
        })
        const link = linkable && encodeSimulatorState(linkable)
        return {
          id: crypto.randomUUID(),
          phase,
          attacker: { ...attacker, weapons: plan.used },
          defender: {
            ...defender,
            wounds: target.groups.reduce((total, group) => total + group.models * group.wounds, 0),
            list: { id: list.id, name: list.name, event: list.event.name },
          },
          result: answer![phase]!.result!,
          simulator: link && simulatorLinkFits(link) ? link : null,
        }
      }
      throw new Error('No attack worth asking about was found. Try again.')
    } finally {
      calculator.dispose()
    }
  }
}

/** A tournament list's unit as a simulator side of its own, with the units attached to it, since no link can name its list. */
function attachedSide(roster: CombatRoster, host: number) {
  const { attachedTo: _attachedTo, note: _note, embarkedIn: _embarkedIn, ...pick } = roster.picks[host]!
  // In list order after the unit itself, an attached unit may only join one placed before it.
  const placed = [host]
  for (let grew = true; grew;) {
    grew = false
    for (const [at, other] of roster.picks.entries())
      if (other.attachedTo !== undefined && placed.includes(other.attachedTo) && !placed.includes(at)) {
        placed.push(at)
        grew = true
      }
  }
  const attached = placed.slice(1).map((at) => {
    const { attachedTo, note: _memberNote, embarkedIn: _memberEmbark, ...member } = roster.picks[at]!
    const joins = placed.indexOf(attachedTo!)
    return joins ? { ...member, attachedTo: joins } : member
  })
  return { catalogueId: roster.catalogueId, pick, rules: {}, attached, detachmentIds: [...roster.detachmentIds] }
}
