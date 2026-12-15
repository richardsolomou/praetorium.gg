/*
 * PROTOTYPE (throwaway, branch prototype/home-showcase-redesign).
 * Three redesigns of the signed-out home's feature showcase, switchable with `?variant=A|B|C` on `/`:
 * A focused excerpts beside a caption column, B the full component scaled into an app frame with an icon rail,
 * C the full component at true size cropped to a stage, with a grouped switcher under it.
 */
import { Link } from '@tanstack/react-router'
import { ArrowRight, UserPlus, type LucideIcon } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { buttonClass } from '../../../components/buttonClass'
import { OUTLINE_TAG } from '../../../components/rosterSetup'
import { FEATURES, type FeatureId } from '../featureList'

export type Feature = (typeof FEATURES)[number]

/** One line each, short enough to sit on one row beside or under the stage. */
export const CAPTIONS: Record<FeatureId, string> = {
  builder: 'Live points and checks, with leaders, transports and enhancements on each unit.',
  simulator: 'Pick two units and see the odds to destroy, shooting and melee together.',
  tracker: 'Score, command points, phase and turn on one strip both players read.',
  rules: 'Every datasheet’s profiles, weapons and keywords, offline once downloaded.',
  optimizer: 'Find the loadout that does most against a target.',
  grades: 'A list scored out of 100 against tournament lists of its size.',
  'tournament-lists': 'Recent tournament lists that are still legal today, ready to copy.',
  'points-updates': 'Saved lists a points or datasheet update changed are flagged.',
  collection: 'Mark the models you own and filter the builder to them.',
  colosseum: 'The 600-point format, with its own limits and its own battlefield.',
  reminders: 'Your abilities come up in the phase they apply to, on your screen only.',
  replay: 'Every turn is kept, and games against friends count in your record.',
  'play-your-way': '1v1, 2v1 or 2v2 with friends, or a practice game on your own.',
  groups: 'A running table for your group, or a tournament with sealed lists.',
}

/** Two features share the swords; an icon-only switcher needs each to differ. */
export const iconOf = (feature: Feature): LucideIcon => (feature.id === 'play-your-way' ? UserPlus : feature.icon)

export const GROUPS: { label: string; ids: FeatureId[] }[] = [
  { label: 'Essentials', ids: ['builder', 'simulator', 'tracker', 'rules'] },
  { label: 'Lists', ids: ['optimizer', 'grades', 'tournament-lists', 'points-updates', 'collection', 'colosseum'] },
  { label: 'Games', ids: ['reminders', 'replay', 'play-your-way', 'groups'] },
]

export function useFeatureStep() {
  const [current, setCurrent] = useState<FeatureId>(FEATURES[0].id)
  // `?feature=<id>` opens one feature directly, to share or screenshot it.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('feature')
    const found = FEATURES.find((feature) => feature.id === asked)
    if (found) setCurrent(found.id)
  }, [])
  const at = FEATURES.findIndex((feature) => feature.id === current)
  const feature = FEATURES[at] ?? FEATURES[0]
  const open = (id: FeatureId) => {
    setCurrent(id)
    posthog.capture('home_feature_shown', { feature: id })
  }
  const step = (by: number) => {
    const next = FEATURES[at + by]
    if (next) open(next.id)
  }
  return { feature, at, open, step, first: at === 0, last: at === FEATURES.length - 1 }
}

export function TryIt({ feature, className = '' }: { feature: Feature; className?: string }) {
  return (
    <Link {...feature.tryIt.link} preload={false} className={buttonClass({ variant: 'outline', size: 'sm', className })}>
      {feature.tryIt.label} <ArrowRight aria-hidden />
    </Link>
  )
}

export const SampleTag = ({ className = '' }: { className?: string }) => (
  <span className={`${OUTLINE_TAG} border-info/50 text-info ${className}`}>Sample</span>
)

/** Fades the last few rows out where a demo runs past its stage, so a cut reads as "there is more". */
export const FADE = '[mask-image:linear-gradient(to_bottom,black_calc(100%-3.5rem),transparent)]'

/**
 * A component drawn at `width` pixels, as wide as it would be in the app, then shrunk as a whole until it fits its box
 * both ways. The box takes its size from its parent's classes.
 */
export function ScaledToFit({ width, className = '', children }: { width: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState({ scale: 1, height: 0, ready: false })
  useLayoutEffect(() => {
    const outer = box.current
    const content = inner.current
    if (!outer || !content) return
    const measure = () => {
      const height = content.offsetHeight
      const scale = Math.min(1, outer.clientWidth / width, outer.clientHeight / Math.max(1, height))
      setFit({ scale, height, ready: true })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    observer.observe(content)
    return () => observer.disconnect()
  }, [width])
  return (
    <div ref={box} className={`grid place-items-center overflow-hidden ${className}`}>
      <div style={{ width: width * fit.scale, height: fit.height * fit.scale }} className={fit.ready ? '' : 'invisible'}>
        <div ref={inner} style={{ width, transform: `scale(${fit.scale})`, transformOrigin: 'top left' }}>
          {children}
        </div>
      </div>
    </div>
  )
}

/**
 * Re-levels the demos' own headings one below the feature's, as the shipped showcase does, so the outline holds.
 */
export function nestHeadings(level: number) {
  return (demo: HTMLElement | null) => {
    if (!demo) return
    const headings = [...demo.querySelectorAll('h1, h2, h3, h4, h5, h6')]
    const levelOf = (heading: Element) => Number(heading.tagName.slice(1))
    const top = Math.min(...headings.map(levelOf))
    for (const heading of headings) heading.setAttribute('aria-level', String(Math.min(6, level + 1 + levelOf(heading) - top)))
  }
}
