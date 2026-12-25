import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  introduction = false,
  actions,
  help,
  media,
  children,
  tint,
}: {
  title: ReactNode
  description?: ReactNode
  /** A purely introductory description, which a phone leaves out. */
  introduction?: boolean
  actions?: ReactNode
  help?: ReactNode
  media?: ReactNode
  children?: ReactNode
  tint?: string
}) {
  return (
    <header
      className={cn('relative overflow-hidden border-b border-edge bg-masthead', tint && 'border-t-[3px]')}
      style={tint ? { borderTopColor: tint } : undefined}
    >
      {/* On a phone, link tabs at the band's foot sit on its bottom rule. */}
      <div className="relative mx-auto max-w-5xl px-3 pt-6 pb-5 has-data-page-link-tabs:max-sm:pb-0.5 sm:px-4 sm:pt-8 sm:pb-6">
        {help ? <div className="absolute top-1 right-1.5 sm:top-2.5 sm:right-2.5">{help}</div> : null}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-wrap items-center gap-4">
            {media}
            <div className="min-w-0">
              <h1 className="font-display text-3xl leading-tight font-bold break-words normal-case sm:text-4xl">{title}</h1>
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
