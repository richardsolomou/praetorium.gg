import { type NamedRosterDifferences, sameRoster } from '../../../core/rosterDifferences'
import { type SummaryPart, type ChangeTone, shownSummary, summaryWords } from '../../../core/variantSummary'
import { cn } from '@/lib/utils'
import { countLabel } from '../../text'
import { SETUP_WORDS } from './variantCompare'

type UnitChange = NamedRosterDifferences['added'][number]

/** What a list's differences name by id, as the list being edited reads them. */
export type DifferenceSetup = {
  factionName?: string
  detachmentName: (id: string) => string | undefined
  disposition: { id: string; name: string } | null
}

const counted = ({ name, count }: UnitChange) => (count > 1 ? `${name} ×${count}` : name)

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
 * The spoken words sit outside the cut-short line: hidden text is positioned against the row, so inside it they would
 * scroll the page sideways.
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

/** A changed datasheet is just its name in blue, so its "changed" is spoken but not shown, and the size is left to the points beside it. */
export function RosterDifferenceLine({ differences, setup }: { differences: NamedRosterDifferences; setup: DifferenceSetup }) {
  const changed = new Set(differences.setup)
  const named = (id: string) => differences.detachmentNames?.[id] ?? setup.detachmentName(id) ?? id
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
  if (differences.renamed) shown.unshift({ tone: 'changed', text: 'Renamed' })
  if (shown.length) return <ChangeSummary parts={shown} />
  if (!sameRoster(differences)) return null
  // A version that changed only what no difference shows still changed, and restoring it puts that back.
  return (
    <span data-slot="roster-differences" className="block text-xs text-dim">
      {differences.edited ? 'Details changed' : 'No changes'}
    </span>
  )
}
