import type { ReactNode } from 'react'

/** One setting on a line, its name at the left and its control at the right. Rows sit together in `FieldRows`. */
export function FieldRow({ label, htmlFor, help, children }: { label: string; htmlFor: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-13 items-center justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm font-medium">
          {label}
        </label>
        {help ? <div className="text-xs text-dim">{help}</div> : null}
      </div>
      {children}
    </div>
  )
}

export function FieldRows({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-edge border-y border-edge">{children}</div>
}
