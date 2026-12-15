import { Link } from '@tanstack/react-router'
import { lazy, Suspense, useState } from 'react'
import { ClipboardPaste, Code, Coffee, Heart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { ModuleLoadBoundary } from '../../components/ModuleLoadBoundary'
import { KOFI, SOURCE, SPONSOR } from '../../projectLinks'
// Only a signed-out visitor sees it, so a signed-in home never downloads the demos.
const showcase = () => lazy(() => import('./FeatureShowcase').then((module) => ({ default: module.FeatureShowcase })))

export function HomeFeatures() {
  // React keeps a failed lazy import's rejection, so a retry loads the showcase through a new one.
  const [FeatureShowcase, setFeatureShowcase] = useState(showcase)
  return (
    <section data-home-features aria-labelledby="home-features">
      <h2 id="home-features" className="text-2xl leading-none sm:text-3xl">
        For your lists and your games
      </h2>
      {/* A showcase that fails to download leaves the rest of the home working. */}
      <ModuleLoadBoundary
        renderFallback={(retry) => (
          <p className="mt-5 flex items-center gap-3 text-sm text-dim">
            <span>The features could not load. Check your connection.</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFeatureShowcase(() => showcase())
                retry()
              }}
            >
              Retry
            </Button>
          </p>
        )}
      >
        <Suspense fallback={<div className="mt-5 min-h-96" />}>
          <FeatureShowcase />
        </Suspense>
      </ModuleLoadBoundary>
    </section>
  )
}

export function HomeIncluded() {
  return (
    <section data-home-included className="grid gap-4 lg:grid-cols-2">
      <div className="min-w-0 part p-5 sm:p-6">
        <h2 className="text-2xl leading-none">All free. No subscription.</h2>
        <p className="mt-4 max-w-2xl font-rules text-bone/80">
          Every feature is free. Save lists and play with an account. Help keep it running:{' '}
          <a
            href={SPONSOR}
            className="text-info underline underline-offset-4 hover:text-parchment"
            rel="noreferrer noopener"
            target="_blank"
          >
            sponsor it on GitHub
          </a>{' '}
          or{' '}
          <a href={KOFI} className="text-info underline underline-offset-4 hover:text-parchment" rel="noreferrer noopener" target="_blank">
            donate on Ko-fi
          </a>
          . Sponsors get a badge, not extra features.
        </p>
        <p className="mt-3 max-w-2xl font-rules text-bone/80">
          Once a visit has finished downloading, the reference, the simulator and your saved lists keep working offline.
        </p>
      </div>
      <aside data-home-import className="part p-5 sm:p-6">
        <ClipboardPaste className="size-6 text-info" aria-hidden />
        <h2 className="mt-4 text-2xl leading-none text-balance">Bring your existing lists</h2>
        <p className="mt-2 font-rules text-sm leading-relaxed text-dim">
          Paste a list from the official app, New Recruit, BattleBase and others, or a Praetorium exchange code. Review any unmatched units
          or options.
        </p>
        <Link to="/rosters" search={{ import: true }} className={buttonClass({ variant: 'outline', className: 'mt-5 w-full' })}>
          Try importing a list
        </Link>
      </aside>
    </section>
  )
}

export function HomeClosing() {
  return (
    <section className="masthead-bleed relative overflow-hidden border-t border-edge bg-masthead [--band-bottom:0px] [--band-top:1px]">
      <div className="relative mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 sm:px-6 md:flex-row md:items-end md:justify-between md:py-16">
        <div>
          <h2 className="text-4xl leading-[0.9] sm:text-6xl">
            Build a list.
            <span className="block">Play the game.</span>
          </h2>
          <p className="mt-5 max-w-md font-rules text-dim">Free to use, and open source.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link to="/sign-in" search={{ next: undefined, join: true }} className={buttonClass({ size: 'lg' })}>
            Create an account
          </Link>
          <a href={SOURCE} className={buttonClass({ variant: 'outline', size: 'lg' })} rel="noreferrer noopener" target="_blank">
            <Code /> View the source
          </a>
          <a href={SPONSOR} className={buttonClass({ variant: 'outline', size: 'lg' })} rel="noreferrer noopener" target="_blank">
            <Heart /> Sponsor
          </a>
          <a href={KOFI} className={buttonClass({ variant: 'outline', size: 'lg' })} rel="noreferrer noopener" target="_blank">
            <Coffee /> Donate
          </a>
        </div>
      </div>
    </section>
  )
}
