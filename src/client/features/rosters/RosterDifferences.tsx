import { ArrowLeftRight } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { type NamedRosterDifferences, sameRoster } from '../../../core/rosterDifferences'
import { dispositionTone } from '../../components/rosterSetup'
import { type ChangeTone, type SummaryPart, shownSummary, summaryWords } from '../../../core/variantSummary'
import { cn } from '@/lib/utils'
import { countLabel } from '../../text'
import { SETUP_WORDS } from './variantCompare'

type UnitChange = NamedRosterDifferences['added'][number]

/** The variant's own setup, which a changed part is drawn as, the way its base's row draws it. */
export type VariantSetup = {
  factionName?: string
  detachmentName: (id: string) => string | undefined
  disposition: { id: string; name: string } | null
}

/** Each id once, with how many times it appears. */
function countedIds(ids: readonly string[]) {
  const counts = new Map<string, number>()
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts].map(([id, count]) => ({ id, count }))
}

const counted = ({ name, count }: UnitChange) => (count > 1 ? `${name} ×${count}` : name)
const total = (changes: readonly UnitChange[]) => changes.reduce((sum, change) => sum + change.count, 0)

// Whitespace between flex items does not render, so the spaces below only keep the text readable to assistive technology.
function Chip({
  sign,
  tone = '',
  children,
  ...props
}: { sign?: '+' | '−' | 'replaced'; tone?: string; children?: ReactNode } & Omit<ComponentProps<'span'>, 'children'>) {
  return (
    <span {...props} className={`chip max-w-full gap-1 whitespace-nowrap ${tone}`.trimEnd()}>
      {sign === 'replaced' ? (
        <>
          <ArrowLeftRight className="size-3 text-info" aria-hidden />
          <span className="sr-only">Replaced by</span>
        </>
      ) : sign ? (
        <span className={sign === '+' ? 'text-achieved' : 'text-destructive'}>{sign}</span>
      ) : null}
      {sign ? ' ' : null}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}

/**
 * Detachment chips: a changed set shows what it gained and lost, while a variant that
 * kept none of its base's shows only its replacements, since the base's row above it
 * already names what they replaced.
 */
function detachmentChips(differences: NamedRosterDifferences, setup: VariantSetup) {
  const { added, removed, replaced } = differences.detachments
  // A detachment held more times than the base holds it is named once, with how many extra copies.
  const named = ({ id, count }: { id: string; count: number }) => `${setup.detachmentName(id) ?? id}${count > 1 ? ` ×${count}` : ''}`
  const gained = countedIds(added)
  const dropped = countedIds(removed)
  if (replaced && gained.length)
    return gained.map((detachment) => (
      <Chip key={`detachment:${detachment.id}`} sign="replaced">
        {named(detachment)}
      </Chip>
    ))
  const chips = [
    ...gained.map((detachment) => (
      <Chip key={`detachment:+${detachment.id}`} sign="+">
        {named(detachment)}
      </Chip>
    )),
    ...dropped.map((detachment) => (
      <Chip key={`detachment:−${detachment.id}`} sign="−">
        {named(detachment)}
      </Chip>
    )),
  ]
  return chips.length ? chips : [<Chip key="detachment:borrowed">Borrowed detachment changed</Chip>]
}

/**
 * How many units a variant added or removed, naming them on hover. The names are
 * also in the chip's accessible text, because a chip inside a library row's link
 * cannot take focus of its own; a touch screen has no hover, so the editor's menu
 * lists them in full.
 */
function UnitCount({ sign, changes }: { sign: '+' | '−'; changes: readonly UnitChange[] }) {
  const units = total(changes)
  return (
    <Tooltip>
      <TooltipTrigger render={<Chip sign={sign} />}>
        {countLabel(units, 'unit')}
        <span className="sr-only">: {changes.map(counted).join(', ')}</span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="block">
        <ul className="space-y-0.5">
          {changes.map((change) => (
            <li key={change.name}>{counted(change)}</li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  )
}

/**
 * A variant's changes from its base as chips: detachments, then its disposition in
 * the colour every disposition chip has, then how many units it added and removed,
 * then changed loadouts. The size is left out, because the points beside it already
 * say it.
 */
export function RosterDifferenceChips({ differences, setup }: { differences: NamedRosterDifferences; setup: VariantSetup }) {
  const changed = new Set(differences.setup)
  const chips = [
    changed.has('faction') && setup.factionName ? <Chip key="faction">{setup.factionName}</Chip> : null,
    ...(changed.has('detachment') ? detachmentChips(differences, setup) : []),
    changed.has('disposition') && setup.disposition ? (
      <Chip key="disposition" tone={dispositionTone(setup.disposition.id)}>
        {setup.disposition.name}
      </Chip>
    ) : null,
    changed.has('version') ? <Chip key="version">Rules version changed</Chip> : null,
    changed.has('rules') ? <Chip key="rules">Rules changed</Chip> : null,
    differences.added.length ? <UnitCount key="+" sign="+" changes={differences.added} /> : null,
    differences.removed.length ? <UnitCount key="−" sign="−" changes={differences.removed} /> : null,
    differences.loadouts ? <Chip key="loadouts">{countLabel(differences.loadouts, 'loadout')}</Chip> : null,
  ].filter(Boolean)
  return (
    <span data-slot="roster-differences" className="flex min-w-0 flex-wrap items-center gap-1">
      {chips.length ? chips.flatMap((chip, index) => (index ? [' ', chip] : [chip])) : null}
      {sameRoster(differences) ? <span className="text-xs text-dim">No changes</span> : null}
    </span>
  )
}

/** Every datasheet added and removed, which the chips only count. */
export function RosterDifferenceList({ differences }: { differences: NamedRosterDifferences }) {
  return (
    <div className="space-y-3 text-xs">
      {differences.added.length ? <UnitList title="Added" sign="+" changes={differences.added} /> : null}
      {differences.removed.length ? <UnitList title="Removed" sign="−" changes={differences.removed} /> : null}
    </div>
  )
}

function UnitList({ title, sign, changes }: { title: string; sign: '+' | '−'; changes: readonly UnitChange[] }) {
  return (
    <section className="space-y-1">
      <h3 className="eyebrow">{title}</h3>
      <ul className="space-y-0.5">
        {changes.map((change) => (
          <li key={change.name} className="flex gap-1.5">
            <span aria-hidden className={sign === '+' ? 'text-achieved' : 'text-destructive'}>
              {sign}
            </span>
            {counted(change)}
          </li>
        ))}
      </ul>
    </section>
  )
}

const TONE: Record<ChangeTone, string> = { added: 'text-achieved', removed: 'text-destructive', changed: 'text-info' }

function Parts({ parts, className, slot }: { parts: readonly SummaryPart[]; className?: string; slot?: string }) {
  return (
    <span data-slot={slot} aria-hidden className={cn('flex min-w-0 items-center gap-1', className)}>
      {parts.map((part, at) => (
        // oxlint-disable-next-line react/no-array-index-key -- Two squads changed alike read the same, and the parts never reorder.
        <span key={at} className="chip max-w-full min-w-0">
          <span className={cn('truncate in-focus-visible:whitespace-normal', TONE[part.tone])}>
            {part.detail ? (
              <>
                <span className="in-focus-visible:hidden">{part.text}</span>
                <span className="hidden in-focus-visible:inline">{part.detail}</span>
              </>
            ) : (
              part.text
            )}
          </span>
        </span>
      ))}
    </span>
  )
}

/**
 * A variant's changes as one line of chips, as the library's variant rows and the editor's Variants panel show them: named, or
 * counted once there are too many to name. Every part is named on hover, wrapped in full while the link it sits in has
 * keyboard focus, and spoken in full.
 *
 * The spoken words sit outside the cut-short line: hidden text is positioned against the row, so inside a line cut short it
 * would sit where the line runs on to, past the row's edge, and scroll the page sideways.
 */
export function ChangeSummary({ parts }: { parts: readonly SummaryPart[] }) {
  const shown = shownSummary(parts)
  const summed = shown !== parts
  const full = summaryWords(parts)
  return (
    <span className="relative block min-w-0 text-xs" title={full}>
      <span className="sr-only">{full}</span>
      <Parts
        slot="roster-differences"
        parts={shown}
        className={cn(
          'overflow-hidden',
          summed ? 'in-focus-visible:hidden' : 'in-focus-visible:flex-wrap in-focus-visible:overflow-visible',
        )}
      />
      {summed ? <Parts parts={parts} className="hidden flex-wrap in-focus-visible:flex" /> : null}
    </span>
  )
}

/**
 * A variant's changes from its base in one line, worded as the Variants panel words them: its setup, then each datasheet it
 * added in green, removed in red, and changed in blue. A changed datasheet is just its name, so its "changed" is spoken but
 * not shown. The size is left out, because the points beside it already say it.
 */
export function RosterDifferenceLine({ differences, setup }: { differences: NamedRosterDifferences; setup: VariantSetup }) {
  const changed = new Set(differences.setup)
  const named = (id: string) => setup.detachmentName(id) ?? id
  const { added, removed } = differences.detachments
  const detachment = [...added.map((id) => `+ ${named(id)}`), ...removed.map((id) => `− ${named(id)}`)].join(', ')
  const parts: (SummaryPart | null)[] = [
    changed.has('faction') ? { tone: 'changed', text: SETUP_WORDS.faction } : null,
    changed.has('detachment') ? { tone: 'changed', text: detachment ? `Detachment: ${detachment}` : 'Borrowed detachment changed' } : null,
    changed.has('disposition') ? { tone: 'changed', text: SETUP_WORDS.disposition } : null,
    changed.has('version') ? { tone: 'changed', text: SETUP_WORDS.version } : null,
    changed.has('rules') ? { tone: 'changed', text: SETUP_WORDS.rules } : null,
    ...differences.added.map((unit): SummaryPart => ({
      tone: 'added',
      text: `+ ${counted(unit)}`,
      units: unit.count,
      datasheet: unit.name,
    })),
    ...differences.removed.map((unit): SummaryPart => ({
      tone: 'removed',
      text: `− ${counted(unit)}`,
      units: unit.count,
      datasheet: unit.name,
    })),
    ...(differences.changed ?? []).map((unit): SummaryPart => ({
      tone: 'changed',
      text: counted(unit),
      said: `${counted(unit)} changed`,
      units: unit.count,
      datasheet: unit.name,
    })),
    // Differences a device saved before changed datasheets were named only count them.
    !differences.changed && differences.loadouts ? { tone: 'changed', text: countLabel(differences.loadouts, 'changed loadout') } : null,
  ]
  const shown = parts.filter((part): part is SummaryPart => part !== null)
  if (shown.length) return <ChangeSummary parts={shown} />
  return sameRoster(differences) ? (
    <span data-slot="roster-differences" className="block text-xs text-dim">
      No changes
    </span>
  ) : null
}
