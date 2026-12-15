/**
 * PROTOTYPE, throwaway: three layouts for a signed-out /features page, every demo a real app component on sample data.
 *
 * - A, Long scroll: one row per feature, text beside its live demo, sides alternating, grouped essentials / lists / games.
 * - B, Showcase: Lists and Games tabs, a feature list beside one large demo panel (on a phone the demo opens under its row).
 * - C, Story: one army from list to final score, four chapters on a step rail, each a lead demo with smaller ones after it.
 */
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { buttonClass } from '../../components/buttonClass'
import { PageContent, PageHeader } from '../../components/Page'
import { PageTabsList } from '../../components/PageTabs'
import { SectionHeading } from '../../components/SectionHeading'
import { HomeClosing } from '../home/HomePitch'
import { ARMY } from './PROTOTYPE_sampleData'
import { DemoPart, FEATURES, FeatureTitle, GradesDemo, GROUP_NAMES, SampleTag, featureById, featuresIn, type Feature } from './PROTOTYPE_demos'

const DESCRIPTION = 'Everything Praetorium does, each shown working on sample data. Free, and most of it needs no account.'

function TryIt({ feature, quiet = false }: { feature: Feature; quiet?: boolean }) {
  return quiet ? (
    <Link to={feature.href as never} className="inline-flex items-center gap-1 text-sm text-info underline underline-offset-4 hover:text-parchment">
      {feature.tryLabel} <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  ) : (
    <Link to={feature.href as never} className={buttonClass({ variant: 'outline', size: 'sm' })}>
      {feature.tryLabel} <ArrowRight />
    </Link>
  )
}

function SignUp() {
  return (
    <Link to="/sign-in" search={{ next: undefined, join: true }} className={buttonClass()}>
      Create an account
    </Link>
  )
}

/* ---------------------------------------------------------------- A: scroll */

function ScrollRow({ feature, flipped }: { feature: Feature; flipped: boolean }) {
  const { Demo } = feature
  return (
    <article
      id={feature.id}
      className={cn(
        'grid scroll-mt-16 gap-4 py-8 lg:items-center lg:gap-8',
        flipped ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]' : 'lg:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]',
      )}
    >
      <div className={cn('min-w-0', flipped && 'lg:order-2')}>
        <FeatureTitle feature={feature} as="h3" className="text-xl" />
        <p className="mt-2 text-dim">{feature.text}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <TryIt feature={feature} />
          <SampleTag />
        </div>
      </div>
      <DemoPart className={cn(flipped && 'lg:order-1')}>
        <Demo />
      </DemoPart>
    </article>
  )
}

export function VariantA() {
  let row = 0
  return (
    <main className="w-full">
      <PageHeader title="Features" description={DESCRIPTION} actions={<SignUp />} />
      <PageContent className="space-y-10">
        {(['core', 'lists', 'games'] as const).map((group) => (
          <section key={group}>
            <SectionHeading title={GROUP_NAMES[group]} count={featuresIn(group).length} />
            <div className="divide-y divide-edge border-t border-edge">
              {featuresIn(group).map((feature) => (
                <ScrollRow key={feature.id} feature={feature} flipped={row++ % 2 === 1} />
              ))}
            </div>
          </section>
        ))}
      </PageContent>
      <HomeClosing />
    </main>
  )
}

/* -------------------------------------------------------------- B: showcase */

const SHOWCASE = {
  lists: ['builder', 'simulator', 'rules', 'optimizer', 'grades', 'tournament-lists', 'points-updates', 'collection', 'kotc'],
  games: ['tracker', 'reminders', 'play-your-way', 'replay', 'groups'],
} as const

function ShowcaseDemo({ feature }: { feature: Feature }) {
  const { Demo } = feature
  return feature.id === 'grades' ? <GradesDemo /> : <Demo />
}

function ShowcaseTab({ ids }: { ids: readonly string[] }) {
  const [selected, setSelected] = useState(ids[0]!)
  const current = featureById(selected)
  return (
    <div className="mt-5 grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
      <ul className="phone-bleed divide-y divide-edge border-y border-edge lg:sticky lg:top-4">
        {ids.map((id) => {
          const feature = featureById(id)
          const Icon = feature.icon
          const open = id === selected
          return (
            <li key={id}>
              <button
                type="button"
                aria-pressed={open}
                onClick={() => setSelected(id)}
                className={cn(
                  'flex w-full items-center gap-2.5 bleed-px-2 py-2.5 text-left text-[0.9375rem] font-semibold transition-colors',
                  open ? 'bg-raised text-bone shadow-[inset_2px_0_0_var(--color-parchment)]' : 'text-dim hover:bg-panel hover:text-bone',
                )}
              >
                <Icon className={cn('size-4 shrink-0', open ? 'text-parchment' : 'text-faint')} aria-hidden />
                <span className="min-w-0 flex-1">{feature.title}</span>
              </button>
              {/* On a phone the demo opens under its row; from lg it stands beside the list. */}
              {open ? (
                <div className="bleed-px-2 pt-1 pb-4 lg:hidden">
                  <p className="text-sm text-dim">{feature.text}</p>
                  <DemoPart className="mt-3">
                    <ShowcaseDemo feature={feature} />
                  </DemoPart>
                  <div className="mt-3 flex items-center gap-3">
                    <TryIt feature={feature} />
                    <SampleTag />
                  </div>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
      <section className="hidden min-w-0 lg:block" aria-label={current.title}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 max-w-xl">
            <FeatureTitle feature={current} as="h2" className="text-2xl" />
            <p className="mt-1.5 text-dim">{current.text}</p>
          </div>
          <div className="flex items-center gap-3">
            <SampleTag />
            <TryIt feature={current} />
          </div>
        </div>
        <DemoPart className="mt-4">
          <ShowcaseDemo feature={current} />
        </DemoPart>
      </section>
    </div>
  )
}

export function VariantB() {
  const [tab, setTab] = useState<'lists' | 'games'>('lists')
  return (
    <main className="w-full">
      <PageHeader title="Features" description={DESCRIPTION} actions={<SignUp />} />
      <PageContent>
        <Tabs value={tab} onValueChange={(value) => setTab(value as 'lists' | 'games')} className="flex flex-col gap-0">
          <PageTabsList
            tabs={[
              { value: 'lists', label: 'For your lists', count: SHOWCASE.lists.length },
              { value: 'games', label: 'For your games', count: SHOWCASE.games.length },
            ]}
            aria-label="Feature groups"
          />
          <TabsContent value="lists" className="min-w-0">
            <ShowcaseTab ids={SHOWCASE.lists} />
          </TabsContent>
          <TabsContent value="games" className="min-w-0">
            <ShowcaseTab ids={SHOWCASE.games} />
          </TabsContent>
        </Tabs>
      </PageContent>
      <HomeClosing />
    </main>
  )
}

/* ----------------------------------------------------------------- C: story */

const CHAPTERS = [
  {
    id: 'build',
    label: 'Build it',
    story: `${ARMY.name} starts as a ${ARMY.faction.displayName} list: units, a leader and a ride, checked against the points as it grows.`,
    lead: 'builder',
    more: ['tournament-lists', 'grades', 'collection', 'kotc'],
  },
  {
    id: 'test',
    label: 'Test it',
    story: 'Before game day, its Terminators go up against a likely opponent, and the optimizer picks what they should carry.',
    lead: 'simulator',
    more: ['optimizer', 'rules'],
  },
  {
    id: 'play',
    label: 'Play it',
    story: 'At the table, both players follow the same score and turn, and the army’s abilities come up when they apply.',
    lead: 'tracker',
    more: ['reminders', 'play-your-way'],
  },
  {
    id: 'record',
    label: 'Keep it',
    story: 'The game is kept turn by turn, counts in your record and your group’s table, and the list stays current after updates.',
    lead: 'replay',
    more: ['groups', 'points-updates'],
  },
] as const

function StoryRail({ current }: { current: string }) {
  const index = CHAPTERS.findIndex((chapter) => chapter.id === current)
  return (
    <nav
      aria-label="Chapters"
      className="sticky top-(--app-header) z-20 -mx-(--gutter) grid grid-cols-4 gap-1.5 border-b border-edge bg-void/95 px-(--gutter) pb-1 backdrop-blur"
    >
      {CHAPTERS.map((chapter, position) => (
        <a
          key={chapter.id}
          href={`#${chapter.id}`}
          aria-current={chapter.id === current ? 'step' : undefined}
          className="group grid min-h-11 content-start gap-2 rounded-md pt-2 pb-1 outline-offset-2"
        >
          <span aria-hidden data-line={chapter.id === current ? 'now' : position < index ? 'done' : 'todo'} className="line-segment" />
          <span
            className={`flex items-baseline gap-1.5 text-xs leading-tight font-semibold transition-colors sm:text-sm ${chapter.id === current ? 'text-bone' : 'text-dim group-hover:text-bone'}`}
          >
            <span aria-hidden className={`figure ${chapter.id === current ? 'text-parchment' : ''}`}>
              {position + 1}
            </span>
            {chapter.label}
          </span>
        </a>
      ))}
    </nav>
  )
}

export function VariantC() {
  const [current, setCurrent] = useState<string>(CHAPTERS[0].id)
  return (
    <main className="w-full">
      <PageHeader
        title="From list to final score"
        description={`Follow one army, ${ARMY.name}, through everything Praetorium does. Every panel is the app itself, on sample data.`}
        actions={<SignUp />}
      >
        <SampleTag />
      </PageHeader>
      <PageContent className="space-y-12">
        <StoryRail current={current} />
        {CHAPTERS.map((chapter, position) => {
          const lead = featureById(chapter.lead)
          const LeadDemo = lead.Demo
          return (
            <section
              key={chapter.id}
              id={chapter.id}
              className="scroll-mt-28 space-y-6"
              onPointerEnter={() => setCurrent(chapter.id)}
              onFocus={() => setCurrent(chapter.id)}
            >
              <div>
                <h2 className="flex items-baseline gap-2.5 text-2xl leading-tight sm:text-3xl">
                  <span className="figure text-parchment">{position + 1}</span>
                  {chapter.label}
                </h2>
                <p className="mt-3 flex max-w-2xl gap-3 border-l-2 border-info/60 py-1 pl-4 text-sm text-dim">
                  <Info className="mt-0.5 size-5 shrink-0 text-info" aria-hidden />
                  <span>{chapter.story}</span>
                </p>
              </div>
              <div className="grid gap-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0 max-w-xl">
                    <FeatureTitle feature={lead} as="h3" className="text-xl" />
                    <p className="mt-1 text-dim">{lead.text}</p>
                  </div>
                  <TryIt feature={lead} />
                </div>
                <DemoPart>
                  <LeadDemo />
                </DemoPart>
              </div>
              <div className="grid gap-x-6 gap-y-8 md:grid-cols-2">
                {chapter.more.map((id) => {
                  const feature = featureById(id)
                  const { Demo } = feature
                  return (
                    <article key={id} className="grid min-w-0 content-start gap-2">
                      <FeatureTitle feature={feature} as="h4" className="text-base" />
                      <p className="text-sm text-dim">{feature.text}</p>
                      <DemoPart className="mt-1">
                        <Demo />
                      </DemoPart>
                      <TryIt feature={feature} quiet />
                    </article>
                  )
                })}
              </div>
            </section>
          )
        })}
      </PageContent>
      <HomeClosing />
    </main>
  )
}

export const VARIANTS = [
  { key: 'A', name: 'Long scroll', Component: VariantA },
  { key: 'B', name: 'Lists / Games showcase', Component: VariantB },
  { key: 'C', name: 'List to final score', Component: VariantC },
] as const
export type VariantKey = (typeof VARIANTS)[number]['key']

/** Every feature appears exactly once in each variant; kept for the report. */
export const FEATURE_COUNT = FEATURES.length
