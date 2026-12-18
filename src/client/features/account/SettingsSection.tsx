import type { ReactNode } from 'react'
import { SectionHeading } from '../../components/SectionHeading'

/**
 * One block of account settings: its title and a line on what it holds beside
 * its controls on a wide screen, above them on a phone. Every block of the page
 * uses it, so the page reads one way all the way down.
 */
export function SettingsSection({
  id,
  title,
  description,
  danger,
  first,
  children,
}: {
  id?: string
  title: string
  description?: ReactNode
  danger?: boolean
  /** The page's top section, which the header's own rule already separates. */
  first?: boolean
  children: ReactNode
}) {
  return (
    <section id={id} className={`grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8 ${first ? '' : 'border-t border-edge pt-6'}`}>
      <div>
        <SectionHeading title={title} className={`mb-1 ${danger ? 'text-destructive' : ''}`} />
        {description ? <p className="text-sm text-dim">{description}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}
