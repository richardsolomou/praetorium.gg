import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { factionColour } from '../../core/factionColours'
import type { FactionPresentation } from './FactionMark'
import { HeaderArt } from './HeaderArt'

export function PageHeader({
  title,
  description,
  introduction = false,
  actions,
  help,
  media,
  mediaBeside = false,
  children,
  icon,
  faction,
  factions,
  listed,
  colours,
}: {
  title: ReactNode
  description?: ReactNode
  /** A purely introductory description, which a phone leaves out. */
  introduction?: boolean
  actions?: ReactNode
  help?: ReactNode
  media?: ReactNode
  /** Keeps the media beside a title long enough to wrap, rather than above it. */
  mediaBeside?: boolean
  children?: ReactNode
  /** The page's own icon in the navigation, or its nearest, faint behind the title. */
  icon: LucideIcon
  /** For a page about one faction, whose emblem and colour take the icon's place. */
  faction?: FactionPresentation | null
  /** The armies a page is showing, for one that isn't about a single faction. */
  factions?: readonly FactionPresentation[]
  /** The army of everything a page lists, repeats included, newest first: the header leads with the most common. */
  listed?: readonly FactionPresentation[]
  colours?: readonly string[]
}) {
  return (
    <header
      className={cn('relative isolate overflow-hidden border-b border-edge bg-masthead', faction && 'border-t-[3px]')}
      style={faction ? { borderTopColor: factionColour(faction.slug, faction.displayName) } : undefined}
    >
      <HeaderArt icon={icon} factions={faction ? [faction] : (listed ?? factions)} trail={Boolean(listed)} colours={colours} />
      {/* Link tabs at the band's foot sit on its bottom rule. */}
      <div className="relative mx-auto max-w-5xl px-3 pt-6 pb-5 sm:px-4 sm:pt-8 sm:pb-6 has-data-page-link-tabs:pb-0">
        {help ? <div className="absolute top-1 right-1.5 sm:top-2.5 sm:right-2.5">{help}</div> : null}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className={cn('flex min-w-0 items-center gap-4', !mediaBeside && 'flex-wrap')}>
            {media}
            <div className="min-w-0">
              <h1
                className={cn(
                  'font-display text-3xl leading-tight font-bold break-words normal-case sm:text-4xl',
                  // Technoarcheologist is wider than a small phone at the full size.
                  typeof title === 'string' && /[^\s-]{14}/.test(title) && 'max-sm:text-2xl max-[22rem]:text-xl',
                )}
              >
                {title}
              </h1>
              {description ? (
                <p className={cn('mt-1.5 max-w-2xl text-base text-dim', introduction && 'max-sm:hidden')}>{description}</p>
              ) : null}
            </div>
          </div>
          {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </div>
        {children ? <div className="mt-4">{children}</div> : null}
      </div>
    </header>
  )
}

/** Names its phone gutter as `--gutter`, so a `phone-bleed` list inside reaches the screen's edges exactly. */
export function PageContent({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('mx-auto w-full max-w-5xl px-(--gutter) pt-4 pb-8 [--gutter:--spacing(3)] sm:px-4', className)}>{children}</div>
}
