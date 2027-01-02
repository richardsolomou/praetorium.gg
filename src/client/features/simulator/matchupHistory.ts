import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import type { RecentMatchup } from '../../../core/recentMatchups'
import { withoutRecentMatchup, withRecentMatchup } from '../../../contracts/recentMatchups'
import type { SimulatorState } from '../../../contracts/simulatorState'
import { forgetMatchup, rememberMatchup } from '../../functions'
import { useOptimisticList } from '../../optimisticList'
import { meQuery, recentMatchupsQuery } from '../../queries'
import { recentMatchupsKey } from '../../queries/queryKeys'
import type { CombatUnitIndex } from './benchmarks'
import { noExclusions } from '../../../core/combatMatchup'

type Change = { remember: RecentMatchup } | { forget: string }

function useHistoryChange() {
  const signedIn = Boolean(useQuery(meQuery()).data)
  const { mutate } = useOptimisticList<RecentMatchup, Change>(
    recentMatchupsKey(),
    (change) => ('remember' in change ? rememberMatchup({ data: change.remember }) : forgetMatchup({ data: { shared: change.forget } })),
    (previous, change) =>
      'remember' in change ? withRecentMatchup(previous, change.remember) : withoutRecentMatchup(previous, change.forget),
  )
  return { signedIn, mutate }
}

export function useMatchupHistory() {
  const { signedIn, mutate } = useHistoryChange()
  const { data: recent = [] } = useQuery({ ...recentMatchupsQuery(), enabled: signedIn })
  return { recent: signedIn ? recent : [], forget: (shared: string) => mutate({ forget: shared }) }
}

/** How long a matchup stands before it is saved, so a run of presses is saved once, for where it ends. */
export const REMEMBER_AFTER_MS = 600

/** Saves the last matchup it was given; undefined for a guest. Apart from the list, which each save redraws. */
export function useRememberMatchup() {
  const { signedIn, mutate } = useHistoryChange()
  const waiting = useRef<{ entry: RecentMatchup; timer: number } | null>(null)
  const save = useCallback(() => {
    const held = waiting.current
    if (!held) return
    window.clearTimeout(held.timer)
    waiting.current = null
    mutate({ remember: held.entry })
  }, [mutate])
  useEffect(() => {
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [save])
  const remember = useCallback(
    (entry: RecentMatchup) => {
      window.clearTimeout(waiting.current?.timer)
      waiting.current = { entry, timer: window.setTimeout(save, REMEMBER_AFTER_MS) }
    },
    [save],
  )
  return signedIn ? remember : undefined
}

// Detachments, the enhancement and rule switches are catalogue ids, which outlast a points update; one that goes stale only drops its part.
const GLADIUS_TASK_FORCE = 'd2dc-693e-b491-b16d'
const AWAKENED_DYNASTY = '9ebf-2bbd-6059-1d40'
const OVERLORD_ENHANCEMENT = { '57d3-bc99-c36e-a78b': '3cc5-4b3-9380-981a' } // Enaegic Dermal Bond
const STORM_OF_DEVASTATION = 'stratagem:space-marines.gladius-task-force.storm-of-devastation'

/** A led and supported squad against a led bodyguard, with a stratagem, an enhancement and half range in play. */
export function exampleMatchup(index: CombatUnitIndex): SimulatorState | null {
  const unit = (faction: string, name: string) => {
    const book = index.find((candidate) => candidate.name === faction)
    const found = book?.units.find((candidate) => candidate.name === name)
    return book && found ? { entryId: found.id, catalogueId: book.catalogueId } : null
  }
  const [intercessors, captain, lieutenant] = ['Intercessor Squad', 'Captain', 'Lieutenant'].map((name) => unit('Space Marines', name))
  const [lychguard, overlord] = ['Lychguard', 'Overlord'].map((name) => unit('Necrons', name))
  if (!intercessors || !captain || !lieutenant || !lychguard || !overlord) return null
  return {
    v: 1,
    sides: [
      {
        catalogueId: intercessors.catalogueId,
        pick: { ...intercessors, models: 10 },
        rules: { [STORM_OF_DEVASTATION]: 1 },
        detachmentIds: [GLADIUS_TASK_FORCE],
        attached: [captain, lieutenant],
      },
      {
        catalogueId: lychguard.catalogueId,
        pick: lychguard,
        rules: {},
        detachmentIds: [AWAKENED_DYNASTY],
        attached: [{ ...overlord, choices: OVERLORD_ENHANCEMENT }],
      },
    ],
    swapped: false,
    matchup: { adjustments: { ranged: { halfRange: true } }, preferences: {}, excluded: noExclusions(), allocation: [] },
  }
}
