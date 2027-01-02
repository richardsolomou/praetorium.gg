import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { noExclusions } from '../../../core/combatMatchup'
import type { MatchupSettings } from '../../../contracts/simulatorState'
import type { FieldedMatchup } from './CombatMatchup'
import type { Combatant } from './useCombatant'

export type Direction = 'forward' | 'reversed'
type Stored = { key: string; attacker: string; defender: string; value?: MatchupSettings }
type Settings = Record<Direction, Stored | undefined>

type Props = { attacker: Combatant; defender: Combatant; direction: Direction; initial: MatchupSettings | undefined }

/** Held outside React's state, since the matchup already shows every change and redrawing both unit cards for one is what makes a tap slow. */
function settingsStore(initial: Settings) {
  let settings = initial
  const listeners = new Set<() => void>()
  return {
    read: () => settings,
    write: (next: Settings) => {
      settings = next
      for (const listener of listeners) listener()
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

export function useMatchupSettings({ attacker, defender, direction, initial }: Props) {
  const reversed = direction === 'reversed'
  const matchupKey = `${reversed}:${attacker.identity}:${defender.identity}`
  const activeMatchup = useRef(matchupKey)
  useLayoutEffect(() => {
    activeMatchup.current = matchupKey
  }, [matchupKey])
  const fielded: FieldedMatchup = { key: matchupKey, reversed, attacker: attacker.identity, defender: defender.identity }
  // The matchup on show, which stays the last one until both units of the next have loaded.
  const [displayed, setDisplayed] = useState(fielded)
  if (attacker.ready && defender.ready && displayed.key !== matchupKey) setDisplayed(fielded)
  // Each direction keeps its own settings, so swapping back returns to the matchup the player set up.
  const [store] = useState(() =>
    settingsStore({
      forward: undefined,
      reversed: undefined,
      [direction]: {
        key: matchupKey,
        attacker: attacker.identity,
        defender: defender.identity,
        value: initial,
      },
    }),
  )
  const reportSettings = useCallback(
    (value: MatchupSettings) => {
      if (displayed.key !== matchupKey || activeMatchup.current !== matchupKey) return
      const current = store.read()
      if (current[direction]?.key === matchupKey && JSON.stringify(current[direction]?.value) === JSON.stringify(value)) return
      store.write({ ...current, [direction]: { key: matchupKey, attacker: attacker.identity, defender: defender.identity, value } })
    },
    [store, matchupKey, displayed.key, direction, attacker.identity, defender.identity],
  )
  const preferences = attacker.weaponPreferences
  const settings = useMemo(
    () => ({
      subscribe: store.subscribe,
      /** Modifiers describe the situation, so they outlast a change of unit; weapon switches and allocation belong to the unit. */
      read: (): MatchupSettings => {
        const stored = store.read()[direction]
        const carried =
          stored?.key === matchupKey
            ? stored.value
            : stored?.value && {
                ...stored.value,
                excluded: stored.attacker === attacker.identity ? stored.value.excluded : noExclusions(),
                allocation: stored.defender === defender.identity ? stored.value.allocation : [],
              }
        return { ...(carried ?? { adjustments: {}, excluded: noExclusions(), allocation: [] }), preferences }
      },
    }),
    [store, direction, matchupKey, attacker.identity, defender.identity, preferences],
  )
  return { settings, displayed, reportSettings }
}
