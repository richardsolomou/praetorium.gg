import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { noExclusions } from '../../../core/combatMatchup'
import type { MatchupSettings } from '../../../contracts/simulatorState'
import type { FieldedMatchup } from './CombatMatchup'
import type { Combatant } from './useCombatant'

export type Direction = 'forward' | 'reversed'
type Stored = { key: string; attacker: string; defender: string; value?: MatchupSettings }

type Props = { attacker: Combatant; defender: Combatant; direction: Direction; initial: MatchupSettings | undefined }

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
  const [settings, setSettings] = useState<Record<Direction, Stored | undefined>>(() => ({
    forward: undefined,
    reversed: undefined,
    [direction]: {
      key: matchupKey,
      attacker: attacker.identity,
      defender: defender.identity,
      value: initial,
    },
  }))
  const reportSettings = useCallback(
    (value: MatchupSettings) => {
      if (displayed.key !== matchupKey || activeMatchup.current !== matchupKey) return
      setSettings((current) =>
        current[direction]?.key === matchupKey && JSON.stringify(current[direction]?.value) === JSON.stringify(value)
          ? current
          : { ...current, [direction]: { key: matchupKey, attacker: attacker.identity, defender: defender.identity, value } },
      )
    },
    [matchupKey, displayed.key, direction, attacker.identity, defender.identity],
  )
  // Modifiers describe the situation, so they outlast a change of unit; weapon switches and allocation belong to the unit.
  const stored = settings[direction]
  const carried =
    stored?.key === matchupKey
      ? stored.value
      : stored?.value && {
          ...stored.value,
          excluded: stored.attacker === attacker.identity ? stored.value.excluded : noExclusions(),
          allocation: stored.defender === defender.identity ? stored.value.allocation : [],
        }
  const matchup = {
    ...(carried ?? {
      adjustments: {},
      excluded: noExclusions(),
      allocation: [],
    }),
    preferences: attacker.weaponPreferences,
  }
  return { matchup, displayed, reportSettings }
}
