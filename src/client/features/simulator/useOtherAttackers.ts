import { useEffect, useRef, useState } from 'react'
import type { OtherAttackerReport } from './OtherAttacker'
import type { OtherAttacker, SessionSide } from './simulatorSession'
import type { CombatRoster } from './useCombatant'
import type { Direction } from './useMatchupSettings'

type OtherSlot = OtherAttacker & { key: number; roster?: CombatRoster; report?: OtherAttackerReport }
export const otherSide = ({ side, report }: OtherSlot) => (report ? report.shared : side)

type Props = {
  direction: Direction
  initial: readonly OtherAttacker[] | undefined
  fieldedRoster: ((side: SessionSide | null) => CombatRoster | undefined) | undefined
  /** Units after the first changed places, so a roster still opening for any of them no longer has one. */
  onReordered: (() => void) | undefined
}

/** The units attacking the same defender after the first. */
export function useOtherAttackers({ direction, initial, fieldedRoster, onReordered }: Props) {
  // Each direction keeps its own, as it keeps its settings: the units beside one attacker don't attack it once it defends.
  const [others, setOthers] = useState<Record<Direction, readonly OtherSlot[]>>(() => ({
    forward: [],
    reversed: [],
    [direction]: (initial ?? []).map((other, key) => ({ ...other, key, roster: fieldedRoster?.(other.side) })),
  }))
  const nextKey = useRef(initial?.length ?? 0)
  const joined = others[direction]
  const editOthers = (update: (slots: readonly OtherSlot[]) => readonly OtherSlot[]) =>
    setOthers((current) => {
      const next = update(current[direction])
      return next === current[direction] ? current : { ...current, [direction]: next }
    })
  const editOther = (key: number, change: Partial<OtherSlot>) =>
    editOthers((slots) => {
      const held = slots.find((slot) => slot.key === key)
      if (!held || Object.entries(change).every(([field, value]) => held[field as keyof OtherSlot] === value)) return slots
      return slots.map((slot) => (slot === held ? { ...slot, ...change } : slot))
    })
  // Adding, moving and removing a unit each take away or displace the button that was pressed, so the focus follows the unit.
  const attackers = useRef<HTMLDivElement>(null)
  const focusNext = useRef<number | 'add' | null>(null)
  useEffect(() => {
    if (focusNext.current === null) return
    const place = joined.findIndex(({ key }) => key === focusNext.current)
    const sections = attackers.current?.querySelectorAll<HTMLElement>(':scope > section')
    const target = place < 0 ? attackers.current?.querySelector<HTMLElement>('[data-add-attacker]') : sections?.[place]
    focusNext.current = null
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'nearest' })
  }, [joined])
  return {
    joined,
    attackers,
    edit: editOther,
    add: () => {
      const key = nextKey.current++
      focusNext.current = key
      editOthers((slots) => [...slots, { key, side: null, phases: 'both' }])
    },
    moveEarlier: (index: number) => {
      onReordered?.()
      focusNext.current = joined[index]!.key
      editOthers((slots) => slots.map((held, at) => (at === index - 1 ? slots[index]! : at === index ? slots[index - 1]! : held)))
    },
    remove: (removed: number) => {
      onReordered?.()
      focusNext.current = 'add'
      editOthers((slots) => slots.filter(({ key }) => key !== removed))
    },
  }
}
