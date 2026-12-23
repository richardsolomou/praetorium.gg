import { Printer, Shield, Swords, TrendingDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import type { Stratagem } from '../../../core/battle'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { SheetEntry, SheetPhase } from '../../../core/phaseSheet'
import { phaseName, TURN_LABELS } from '../../../core/reminders'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { Problem } from '../../components/Problem'
import { RuleText, SummaryById } from '../../components/RuleText'
import { DatasheetUnit } from '../../components/UnitFromVsData'
import { type ReadRoster, sheetRuleOwner, usePhaseSheet } from './useRosterReading'

export const sheetPhaseTitle = (phase: SheetPhase['phase']) => (phase === 'any' ? 'Any phase' : `${phaseName(phase)} phase`)
export const UNTIMED_TITLE = 'No phase recorded'
export const UNTIMED_NOTE = 'Praetorium has no phase on record for these abilities. Read each one for when it applies.'
export const unreadNote = (units: readonly string[]) =>
  `Datasheets that could not be read, so nothing is listed for them: ${units.join(', ')}.`
/** How often a Stratagem can be used where that is less than once a phase, which every other card is. */
export const stratagemNote = ({ detachment, limit }: Stratagem) =>
  [detachment ?? 'Core', limit === 'phase' || limit === 'unlimited' ? '' : `once per ${limit.replace('-', ' ')}`]
    .filter(Boolean)
    .join(' · ')

const ICON = { attack: Swords, defence: Shield, penalty: TrendingDown }
const NO_SUMMARY = <p className="text-sm text-dim">No description is available.</p>

/** A whole list by phase, for reading or printing before a game. */
export function PhaseSheetDialog({ roster, onPrint, onClose }: { roster: ReadRoster; onPrint: () => void; onClose: () => void }) {
  const { sheet, failed, retry, unread } = usePhaseSheet(roster)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Phase sheet</DialogTitle>
          <DialogDescription>The roster’s abilities and Stratagems, by when they’re used.</DialogDescription>
        </DialogHeader>
        <DialogBody data-phase-sheet className="gap-5">
          {sheet ? (
            <>
              {unread.length ? <p className="text-sm text-discarded">{unreadNote(unread)}</p> : null}
              {sheet.phases.map(({ phase, groups }) => (
                <SheetSection key={phase} title={sheetPhaseTitle(phase)}>
                  {groups.map(({ turn, entries, stratagems }) => (
                    <section key={turn}>
                      <h4 className="eyebrow pb-1 text-dim sm:px-2">{TURN_LABELS[turn]}</h4>
                      <ul className={ROWS}>
                        {entries.map((entry) => (
                          <EntryRow key={entry.key} entry={entry} roster={roster} />
                        ))}
                        {stratagems.map((stratagem) => (
                          <StratagemRow key={stratagem.key} stratagem={stratagem} catalogueId={roster.catalogueId} />
                        ))}
                      </ul>
                    </section>
                  ))}
                </SheetSection>
              ))}
              {sheet.untimed.length ? (
                <SheetSection title={UNTIMED_TITLE}>
                  <p className="text-sm text-dim sm:px-2">{UNTIMED_NOTE}</p>
                  <ul className={ROWS}>
                    {sheet.untimed.map((entry) => (
                      <EntryRow key={entry.key} entry={entry} roster={roster} />
                    ))}
                  </ul>
                </SheetSection>
              ) : null}
            </>
          ) : failed ? (
            <div className="space-y-2">
              <Problem>The roster’s abilities could not be loaded.</Problem>
              <Button variant="outline" size="sm" onClick={retry}>
                Retry
              </Button>
            </div>
          ) : (
            <output className="space-y-3" aria-label="Loading phase sheet">
              {[1, 2, 3, 4].map((row) => (
                <Skeleton key={row} className="h-16 w-full" />
              ))}
            </output>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={!sheet} onClick={onPrint}>
            <Printer /> Print
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const ROWS = 'phone-bleed divide-y divide-edge border-y border-edge'

/** A phase's heading stays in view over its rows, so a long list never loses which phase it is in. */
function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="phone-bleed bleed-px-2 sticky -top-(--gutter) z-10 border-b border-parchment/60 bg-popover py-1.5 font-display text-xl leading-tight font-bold text-bone">
        {title}
      </h3>
      {children}
    </section>
  )
}

/** A row that opens its rule in place, so a player can read several beside each other. */
function RuleRow({
  name,
  own = false,
  aside,
  children,
  rule,
}: {
  name: string
  /** A player wrote it, so session replays leave its name out. */
  own?: boolean
  aside?: ReactNode
  children: ReactNode
  rule: ReactNode
}) {
  return (
    <Collapsible render={<li />}>
      <CollapsibleTrigger className="flex w-full items-start gap-2 bleed-px-2 py-2 text-left hover:bg-raised">
        <DisclosureChevron className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className={`block text-sm leading-snug font-semibold text-bone ${own ? 'ph-no-capture' : ''}`}>{name}</span>
          {children}
        </span>
        {aside}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="bleed-px-2 pb-3 [&>*]:ml-6">{rule}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

function EntryRow({ entry: { name, rule, effects, limit, holders }, roster }: { entry: SheetEntry; roster: ReadRoster }) {
  const owner = sheetRuleOwner(roster, rule)
  return (
    <RuleRow
      name={name}
      own={rule.words !== undefined}
      rule={
        rule.words === undefined ? (
          <DatasheetUnit.Provider value={owner}>
            <RuleText
              text=""
              name={rule.name}
              abilityId={rule.abilityId}
              vsDataId={rule.vsDataId}
              catalogueId={rule.sheetId ? undefined : roster.catalogueId}
              fallback={NO_SUMMARY}
            />
          </DatasheetUnit.Provider>
        ) : (
          <p className="ph-no-capture text-sm whitespace-pre-line text-dim">{rule.words}</p>
        )
      }
    >
      {effects.map(({ role, text, note }) => {
        const Icon = ICON[role]
        return (
          <span key={`${role}:${text}:${note}`} className="flex items-start gap-1.5 text-sm leading-snug text-bone/85">
            <Icon aria-hidden className={`mt-0.5 size-3.5 shrink-0 ${role === 'defence' ? 'text-info' : 'text-parchment'}`} />
            <span className="min-w-0">
              {text}
              {note ? <span className="text-dim"> {note}</span> : null}
            </span>
          </span>
        )
      })}
      <span className="block text-xs leading-snug text-dim">{[holders.join(', '), limit].filter(Boolean).join(' · ')}</span>
    </RuleRow>
  )
}

function StratagemRow({ stratagem, catalogueId }: { stratagem: Stratagem; catalogueId: string }) {
  return (
    <RuleRow
      name={stratagem.name}
      aside={
        <span className="shrink-0 whitespace-nowrap">
          <span className="figure text-lg leading-none text-bone">{stratagem.cp}</span>
          <span className="ml-1 text-xs text-dim">CP</span>
        </span>
      }
      rule={<SummaryById catalogueId={catalogueId} id={currentStratagemId(stratagem.key)} fallback={NO_SUMMARY} />}
    >
      <span className="block text-xs leading-snug text-dim">{stratagemNote(stratagem)}</span>
    </RuleRow>
  )
}
