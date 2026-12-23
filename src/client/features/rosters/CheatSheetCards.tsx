import { Shield, Swords } from 'lucide-react'
import { Fragment, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { Phase } from '../../../core/battlePhases'
import { type CheatSheetLine, cheatSheetLineKey, cheatSheetRowNow, type CheatSheetUnit } from '../../../core/cheatSheet'
import type { RosterPick } from '../../../core/roster'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { KEYWORD_TAG_CLASS } from '../../components/Keyword'
import { RuleText } from '../../components/RuleText'
import { DatasheetUnit, datasheetUnit } from '../../components/UnitFromVsData'

/** The phase a battle is in, and whether the army's player has the turn. */
export type CheatSheetNow = { phase: Phase; ownTurn: boolean }
type Opened = { line: CheatSheetLine; unit: string; when: string }

/** Green for what a unit attacks with, a shield for what protects it, plain for what holds it back or is only named. */
const LINE_CLASS: Record<CheatSheetLine['role'], string> = {
  attack: KEYWORD_TAG_CLASS,
  defence: 'text-dim',
  penalty: 'text-dim',
  ability: 'text-bone',
}
const LINE_ICON = { attack: Swords, defence: Shield, penalty: null, ability: null }

/** A card for each unit with a row for each phase it acts in, the army's own rules first and across the page. */
export function CheatSheetCards({
  units,
  catalogueId,
  picks,
  now,
}: {
  units: readonly CheatSheetUnit[]
  catalogueId: string
  /** The list's picks, whose book a unit's summaries are read in, as an allied unit's are in its own. */
  picks: readonly RosterPick[]
  now?: CheatSheetNow
}) {
  const [opened, setOpened] = useState<Opened | null>(null)
  if (!units.length) return <p className="py-3 text-sm text-dim">No abilities to show for this army.</p>
  const card = (unit: CheatSheetUnit) => <UnitCard key={unit.key ?? 'army'} unit={unit} now={now} onOpen={setOpened} />
  const starred = units.some((unit) => unit.rows.some((row) => row.lines.some((line) => line.conditional)))
  const army = units.filter((unit) => unit.key === null)
  const ability = opened?.line.ability
  const owner = ability ? datasheetUnit(picks[ability.pickIndex]?.catalogueId ?? catalogueId, ability.sheetId) : null
  return (
    <div data-cheat-sheet-cards>
      {army.map(card)}
      <div className="gap-3 md:columns-2 print:columns-2 print:gap-[3mm]">{units.filter((unit) => unit.key !== null).map(card)}</div>
      {starred ? <p className="text-xs text-dim print:text-[7pt]">* Only when a condition in the ability’s rule is met.</p> : null}
      <Dialog open={Boolean(opened)} onOpenChange={(open) => (open ? null : setOpened(null))}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{ability?.name}</DialogTitle>
            <DialogDescription>
              {opened?.unit} · {opened?.when}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {opened && opened.line.role !== 'ability' ? <p className="text-sm font-medium text-bone">{lineText(opened.line)}</p> : null}
            {ability ? (
              <DatasheetUnit.Provider value={owner}>
                <RuleText text="" name={ability.name} abilityId={ability.abilityId} vsDataId={ability.vsDataId} className="mt-2" />
              </DatasheetUnit.Provider>
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const lineText = ({ text, conditional, condition, bearer }: CheatSheetLine) =>
  [`${text}${conditional ? '*' : ''}`, condition, bearer].filter(Boolean).join(' · ')

function UnitCard({ unit, now, onOpen }: { unit: CheatSheetUnit; now?: CheatSheetNow; onOpen: (opened: Opened) => void }) {
  const name = `${unit.name}${unit.count > 1 ? ` ×${unit.count}` : ''}`
  return (
    <article
      data-cheat-unit={unit.name}
      className="mb-3 break-inside-avoid rounded-lg border border-edge bg-panel px-3 py-2.5 print:mb-[2mm] print:rounded-none print:px-[2mm] print:py-[1.5mm]"
    >
      <h2 className="font-display text-lg leading-tight font-semibold text-bone print:text-[9pt]">{name}</h2>
      <dl className="mt-1.5 grid grid-cols-[6.75rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1.5 print:mt-[1mm] print:grid-cols-[19mm_minmax(0,1fr)] print:gap-y-[0.7mm]">
        {unit.rows.map((row) => {
          const current = Boolean(now && cheatSheetRowNow(row, now.phase, now.ownTurn))
          return (
            <Fragment key={row.key}>
              <dt
                data-now={current || undefined}
                className={cn(
                  'pt-1 text-xs leading-tight pointer-coarse:pt-2 print:pt-[0.5mm] print:text-[7pt]',
                  current ? 'font-semibold text-parchment' : 'text-dim',
                )}
              >
                {row.label}
                {current ? <span className="block text-2xs font-normal">Now</span> : null}
              </dt>
              <dd className="flex min-w-0 flex-wrap gap-1">
                {row.lines.map((line) => {
                  const Icon = LINE_ICON[line.role]
                  return (
                    <button
                      key={cheatSheetLineKey(line)}
                      type="button"
                      className={cn(
                        LINE_CLASS[line.role],
                        'chip inline-flex min-h-6 max-w-full items-center justify-start gap-1 py-0.5 text-left leading-tight whitespace-normal hover:text-bone pointer-coarse:min-h-8',
                      )}
                      onClick={() => onOpen({ line, unit: name, when: row.label })}
                    >
                      {Icon ? <Icon aria-hidden className="size-3 shrink-0" /> : null}
                      <span>
                        {line.text}
                        {line.conditional ? '*' : null}
                        {line.condition ? <span className="opacity-75"> · {line.condition}</span> : null}
                        {line.bearer ? <span className="opacity-75"> · {line.bearer}</span> : null}
                      </span>
                    </button>
                  )
                })}
              </dd>
            </Fragment>
          )
        })}
      </dl>
    </article>
  )
}

export function CheatSheetSkeleton() {
  return (
    <output aria-label="Loading the cheat sheet" className="block gap-3 md:columns-2">
      {[24, 32, 20, 28].map((height) => (
        <Skeleton key={height} className="mb-3 w-full" style={{ height: `${height / 4}rem` }} />
      ))}
    </output>
  )
}
