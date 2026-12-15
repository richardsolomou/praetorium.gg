/*
 * PROTOTYPE variant A, "Excerpt + caption column": a fixed stage holding only the piece of each feature that explains
 * it, with a narrow column beside it (under it on a phone) for the name, one line, Try it, a jump menu and Previous/Next.
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FEATURES } from '../featureList'
import { EXCERPTS } from './Excerpts'
import { CAPTIONS, FADE, GROUPS, SampleTag, TryIt, iconOf, nestHeadings, useFeatureStep } from './shared'

export const NAME = 'Excerpt + caption column'

export function VariantA() {
  const { feature, at, open, step, first, last } = useFeatureStep()
  const Excerpt = EXCERPTS[feature.id]
  const Icon = iconOf(feature)
  const jump = (
    <Select
      items={FEATURES.map(({ id, title }) => ({ value: id, label: title }))}
      value={feature.id}
      onValueChange={(value) => {
        const chosen = FEATURES.find((candidate) => candidate.id === value)
        if (chosen) open(chosen.id)
      }}
    >
      <SelectTrigger aria-label="Jump to a feature" className="w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {GROUPS.map((group) => (
          <SelectGroup key={group.label}>
            <SelectLabel>{group.label}</SelectLabel>
            {group.ids.map((id) => {
              const item = FEATURES.find((candidate) => candidate.id === id)!
              const ItemIcon = iconOf(item)
              return (
                <SelectItem key={id} value={id}>
                  <ItemIcon className="size-4 text-dim" aria-hidden /> {item.title}
                </SelectItem>
              )
            })}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
  const stepper = (
    <>
      <Button variant="outline" size="icon-sm" aria-label="Previous feature" disabled={first} onClick={() => step(-1)}>
        <ChevronLeft aria-hidden />
      </Button>
      <Button variant="outline" size="icon-sm" aria-label="Next feature" disabled={last} onClick={() => step(1)}>
        <ChevronRight aria-hidden />
      </Button>
    </>
  )

  return (
    <div data-showcase className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-6">
      {/* The stage: one height per breakpoint, its excerpt centred when short and faded at the foot when long. */}
      <div className="flex h-[24rem] min-w-0 flex-col overflow-hidden part p-4 text-base [--gutter:--spacing(4)] sm:p-5 lg:h-[23rem] lg:p-6">
        <div className={`flex min-h-0 flex-1 flex-col ${FADE}`}>
          <div key={feature.id} ref={nestHeadings(3)} className="my-auto w-full max-w-3xl self-center">
            <Excerpt />
          </div>
        </div>
      </div>
      {/* Beside the stage on a desktop, centred on it; under it on a phone. */}
      <div className="flex min-w-0 flex-col gap-3 lg:justify-center">
        <div className="grid gap-2">
          <div className="flex items-center gap-2">
            <h3 className="flex min-w-0 items-center gap-2 font-sans text-lg leading-tight font-bold normal-case">
              <Icon className="size-4.5 shrink-0 text-dim" aria-hidden />
              {feature.title}
            </h3>
            <SampleTag className="ml-auto lg:ml-0" />
          </div>
          <p className="text-sm text-dim">{CAPTIONS[feature.id]}</p>
          <TryIt feature={feature} className="w-fit" />
        </div>
        <div className="flex items-center gap-2 border-t border-edge pt-3">
          {stepper}
          <div className="min-w-0 flex-1">{jump}</div>
        </div>
        <span className="readout hidden text-xs text-faint lg:block">
          {at + 1} of {FEATURES.length}
        </span>
      </div>
    </div>
  )
}
