import type { ReactNode } from 'react'
import { nicknamedUnit } from '../../../../core/unitNotes'

type Props = {
  /** The datasheet the others joined, which names the block for assistive technology. */
  name: string
  /** The custom name of the unit the others joined, which names the whole unit. */
  nickname?: string
  /** The card of the unit the others joined. */
  bodyguard: ReactNode
  /** The leaders' and support's cards, indented under the bodyguard's. */
  children: ReactNode
  /** What the whole unit does as one, below its cards; the bar hides when they render nothing. */
  actions?: ReactNode
  /** Whether the selected unit is one of these, so the block's gate reads as current. */
  current?: boolean
}

/**
 * Rows indented under the one above them on a hairline with a tick to each, as a leader sits under its squad; each row must
 * be positioned. Each row draws its own stretch of the line and its tick, and the last row's stretch stops at its tick, so
 * the line ends at the last row rather than running on toward the next.
 */
export const NESTED_ROWS =
  'ml-3.5 pl-3 *:before:absolute *:before:top-5 *:before:-left-3 *:before:w-2 *:before:border-t *:before:border-parchment/60 *:after:absolute *:after:top-0 *:after:-bottom-px *:after:-left-3 *:after:border-l *:after:border-parchment/60 *:last:after:bottom-auto *:last:after:h-5'

/** Datasheets that play as one unit: the unit the others joined, with their rows indented under it on a green hairline. */
export function AttachedUnitBlock({ name, nickname, bodyguard, children, actions, current = false }: Props) {
  return (
    <section aria-label={nicknamedUnit(name, nickname)} data-gate={current ? 'current' : undefined}>
      {bodyguard}
      {/* Inside a `phone-bleed` shelf the indent is kept from the gutter, and its rows bleed only to the right. */}
      <div className={`${NESTED_ROWS} [--phone-bleed-start:0px] max-sm:ml-[calc(--spacing(3.5)+var(--phone-bleed,0px))]`}>{children}</div>
      <div
        data-unit-actions
        className="pointer-events-none flex flex-wrap items-center gap-x-3 border-b border-edge py-1.5 pr-(--phone-bleed,0px) pl-[calc(--spacing(2)+var(--phone-bleed,0px))] empty:hidden [&_button]:pointer-events-auto [&>div]:p-0 [&>div]:m-0"
      >
        {actions}
      </div>
    </section>
  )
}
