import type { ReactNode } from 'react'

export type ReminderRow = {
  key: string
  ability: string
  /** The units the ability alerts for, when it is not the whole army's. */
  units: string | null
  /** What the reader can do with this alert, beside its name. */
  action?: ReactNode
  /** The rule the alert is for, under the units. */
  rule?: ReactNode
}

/** The abilities due at one moment of a battle, one ruled row each: the ability, its units, and its rule. */
export function ReminderList({ rows }: { rows: readonly ReminderRow[] }) {
  return (
    <div className="phone-bleed divide-y divide-edge border-y border-edge">
      {rows.map(({ key, ability, units, action, rule }) => (
        <article key={key} className="bleed-px-0 py-3">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-semibold text-bone">{ability}</h3>
            {action}
          </div>
          {units ? <p className="mt-0.5 text-xs text-dim">{units}</p> : null}
          {rule}
        </article>
      ))}
    </div>
  )
}
