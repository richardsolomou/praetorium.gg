import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from 'react'
import { useStableValue } from '../../useStableValue'
import { restoreWeaponPreferences, storeWeaponPreferences, type PreferenceMember, type StoredWeaponPreferences } from './combatPreferences'

type Props = {
  members: PreferenceMember[]
  /** Every unit the side could field, whose stored choices are kept while another is chosen. */
  identities: string[]
  initial: Record<string, string> | undefined
  ready: boolean
}

/** The weapon choices of the fielded unit and what is attached to it, each stored under the member it belongs to. */
export function useWeaponPreferences({ members: currentMembers, identities: currentIdentities, initial, ready }: Props) {
  const [initialPreferences] = useState(initial ?? {})
  const [selected, setSelected] = useState<StoredWeaponPreferences | null>(null)
  const members = useStableValue(currentMembers)
  const key = JSON.stringify(members)
  const identities = useStableValue(currentIdentities)
  const weaponPreferences = useMemo(
    () => (selected ? restoreWeaponPreferences(selected, members, ready) : initialPreferences),
    [selected, members, initialPreferences, ready],
  )
  // Lets a late update from a unit that has since changed find out that it is stale.
  const context = useRef({ key, ready })
  useLayoutEffect(() => {
    context.current = { key, ready }
  }, [key, ready])
  const invalidatedPreferences =
    ready &&
    selected !== null &&
    members.reduce((count, member) => count + Object.keys(selected[member.identity]?.choices ?? {}).length, 0) >
      Object.keys(weaponPreferences).length
  const setWeaponPreferences = useCallback(
    (update: SetStateAction<Record<string, string>>) => {
      if (!context.current.ready || context.current.key !== key) return
      setSelected((current) => {
        const kept = new Set(identities)
        const retained = Object.fromEntries(Object.entries(current ?? {}).filter(([identity]) => kept.has(identity)))
        const preferences =
          typeof update === 'function' ? update(current ? restoreWeaponPreferences(current, members) : initialPreferences) : update
        const next = storeWeaponPreferences(retained, members, preferences)
        return JSON.stringify(next) === JSON.stringify(current) ? current : next
      })
    },
    [key, members, identities, initialPreferences],
  )
  useEffect(() => {
    if (ready) setWeaponPreferences((current) => current)
  }, [ready, setWeaponPreferences])
  return { weaponPreferences, invalidatedPreferences, setWeaponPreferences }
}
