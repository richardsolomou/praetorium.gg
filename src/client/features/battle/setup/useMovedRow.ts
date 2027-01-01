import { useLayoutEffect, useRef } from 'react'
import type { BattleView } from '../../../../core/battleView'

/**
 * A row that moves is drawn anew under its next heading, which drops the keyboard's place: once the press shows, `follow` puts the
 * focus and the scroll on the row it names by its `data-row-key`.
 */
export function useMovedRow(view: BattleView, busy = false) {
  const list = useRef<HTMLDivElement>(null)
  const following = useRef<{ row: string; control: string }>(null)
  useLayoutEffect(() => {
    if (busy || !following.current) return
    const { row, control } = following.current
    following.current = null
    const item = [...(list.current?.querySelectorAll<HTMLElement>('[data-row-key]') ?? [])].find(
      (candidate) => candidate.dataset.rowKey === row,
    )
    item?.scrollIntoView({ block: 'nearest' })
    // Whatever the player has reached for since keeps the focus.
    if (document.activeElement?.closest('button')) return
    item?.querySelector<HTMLElement>(control)?.focus({ preventScroll: true })
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the row has moved only once a new view is drawn
  }, [busy, view])
  return {
    list,
    follow: (row: string, control: string) => {
      following.current = { row, control }
    },
  }
}
