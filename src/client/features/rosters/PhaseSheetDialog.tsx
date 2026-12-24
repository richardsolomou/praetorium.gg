import { Printer, Shield, Swords, TrendingDown } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { RuleSummary } from '../../../contracts/rules'
import type { Stratagem } from '../../../core/battle'
import type { TurnScope } from '../../../core/battlePhases'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { PhaseSheet, SheetEntry, SheetPhase, SheetRule } from '../../../core/phaseSheet'
import { phaseName, TURN_LABELS } from '../../../core/reminders'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { PageTabsList } from '../../components/PageTabs'
import { pressedClass } from '../../components/pressedClass'
import { Problem } from '../../components/Problem'
import { blocksText, RuleSummaryText } from '../../components/RuleSummaryText'
import { ownerCatalogueId, useSourcedRuleSummaries, useVsDataSummaries } from '../../components/UnitFromVsData'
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
const TURNS = { both: 'Both turns', 'your-turn': TURN_LABELS['your-turn'], 'opponent-turn': TURN_LABELS['opponent-turn'] } as const
type Turns = keyof typeof TURNS
/** The tab of everything, and of what no phase is recorded for, beside a tab for each phase. */
type SheetTab = 'all' | SheetPhase['phase'] | 'untimed'

/** A whole list by phase, for reading or printing before a game. */
export function PhaseSheetDialog({ roster, onPrint, onClose }: { roster: ReadRoster; onPrint: () => void; onClose: () => void }) {
  const { sheet, failed, retry, unread } = usePhaseSheet(roster)
  const [tab, setTab] = useState<SheetTab>('all')
  const [turns, setTurns] = useState<Turns>('both')
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="lg"
        fill
        actions={
          <Button variant="outline" size="sm" className="max-sm:h-9" disabled={!sheet} onClick={onPrint}>
            <Printer /> Print
          </Button>
        }
      >
        <DialogHeader className="pr-32">
          <DialogTitle>Phase sheet</DialogTitle>
          <DialogDescription>What the roster can use, and when.</DialogDescription>
        </DialogHeader>
        {sheet ? (
          <Tabs value={tab} onValueChange={(value) => setTab(value as SheetTab)} className="contents">
            {/* The strip's own rule is the tabs' baseline. */}
            <div className="shrink-0 border-b border-edge px-4 [--gutter:--spacing(4)] sm:flex sm:flex-row-reverse sm:items-end sm:gap-4 [&_[data-slot=tabs-list]]:bg-none">
              <ToggleGroup
                value={[turns]}
                onValueChange={([value]) => value && setTurns(value as Turns)}
                variant="outline"
                spacing={1}
                className="flex-wrap pt-3 pb-1 max-sm:w-full sm:py-2"
                aria-label="Whose turn"
              >
                {Object.entries(TURNS).map(([value, label]) => (
                  <ToggleGroupItem key={value} value={value} className={`${pressedClass} max-sm:min-h-11 max-sm:flex-auto`}>
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <div className="min-w-0 sm:flex-1">
                <PageTabsList aria-label="Phase" tabs={tabsOf(sheet)} />
              </div>
            </div>
            {/* Keyed by the tab, so each opens at its own top rather than where the last was scrolled to. */}
            <DialogBody key={tab} data-phase-sheet>
              <TabsContent value={tab} className="space-y-5">
                {unread.length ? <p className="text-sm text-discarded">{unreadNote(unread)}</p> : null}
                <SheetPhases sheet={sheet} tab={tab} turns={turns} roster={roster} />
              </TabsContent>
            </DialogBody>
          </Tabs>
        ) : (
          <DialogBody>
            {failed ? (
              <div className="space-y-2">
                <Problem>The roster’s abilities could not be loaded.</Problem>
                <Button variant="outline" size="sm" onClick={retry}>
                  Retry
                </Button>
              </div>
            ) : (
              <output className="space-y-3" aria-label="Loading phase sheet">
                {[1, 2, 3, 4, 5, 6].map((row) => (
                  <Skeleton key={row} className="h-16 w-full" />
                ))}
              </output>
            )}
          </DialogBody>
        )}
      </DialogContent>
    </Dialog>
  )
}

const tabsOf = ({ phases, untimed }: PhaseSheet): { value: SheetTab; label: string }[] => [
  { value: 'all', label: 'All' },
  ...phases.map(({ phase }) => ({ value: phase, label: phase === 'any' ? 'Any phase' : phaseName(phase) })),
  ...(untimed.length ? [{ value: 'untimed' as const, label: 'No phase' }] : []),
]

function SheetPhases({ sheet, tab, turns, roster }: { sheet: PhaseSheet; tab: SheetTab; turns: Turns; roster: ReadRoster }) {
  // What is used in either turn is used in the one being read.
  const inTurns = (turn: TurnScope) => turns === 'both' || turn === 'either' || turn === turns
  const phases = sheet.phases.flatMap(({ phase, groups }) => {
    const shown = groups.filter(({ turn }) => inTurns(turn))
    return (tab === 'all' || tab === phase) && shown.length ? [{ phase, groups: shown }] : []
  })
  const untimed = (tab === 'all' || tab === 'untimed') && sheet.untimed.length > 0
  if (!phases.length && !untimed)
    return <p className="text-sm text-dim">Nothing is recorded for {TURNS[turns].toLocaleLowerCase()} here.</p>
  return (
    <>
      {phases.map(({ phase, groups }) => {
        // The two players' turns stand side by side where there is room; one alone, or what both share, takes the width.
        const paired = groups.filter(({ turn }) => turn !== 'either').length > 1
        return (
          <section key={phase} className="space-y-3">
            {/* A tab already names its one phase. */}
            <h3 className={tab === 'all' ? HEADING : 'sr-only'}>{sheetPhaseTitle(phase)}</h3>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 sm:grid-cols-2">
              {groups.map(({ turn, entries, stratagems }) => {
                const wide = !paired || turn === 'either'
                return (
                  <section key={turn} className={wide ? 'sm:col-span-2' : 'min-w-0'}>
                    <h4 className="eyebrow pb-1 text-dim sm:px-2">{TURN_LABELS[turn]}</h4>
                    <ul className={wide ? WIDE_ROWS : ROWS}>
                      {entries.map((entry) => (
                        <EntryRow key={entry.key} entry={entry} roster={roster} />
                      ))}
                      {stratagems.map((stratagem) => (
                        <StratagemRow key={stratagem.key} stratagem={stratagem} catalogueId={roster.catalogueId} />
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          </section>
        )
      })}
      {untimed ? <Untimed entries={sheet.untimed} roster={roster} open={tab === 'untimed'} /> : null}
    </>
  )
}

/** Each row draws the rule above it, so rows in two columns are ruled as one column's are. */
const ROWS = 'phone-bleed border-b border-edge [&>li]:border-t [&>li]:border-edge'
const WIDE_ROWS = `${ROWS} grid grid-cols-[minmax(0,1fr)] gap-x-8 sm:grid-cols-2`
/** A phase's heading stays in view over its rows, so a long list never loses which phase it is in. */
const HEADING =
  'phone-bleed bleed-px-2 sticky -top-(--gutter) z-10 border-b border-parchment/60 bg-popover py-1.5 font-display text-xl leading-tight font-bold text-bone'

/** The abilities no phase is recorded for: their names alone until opened, so they never bury the phases above. */
function Untimed({ entries, roster, open }: { entries: readonly SheetEntry[]; roster: ReadRoster; open: boolean }) {
  return (
    <Collapsible defaultOpen={open} render={<section />}>
      <h3>
        <CollapsibleTrigger className="group phone-bleed flex w-auto min-w-full items-start gap-2 border-b border-edge bleed-px-2 py-2 text-left hover:bg-raised">
          <DisclosureChevron className="mt-1.5" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="font-display text-xl leading-tight font-bold text-bone">{UNTIMED_TITLE}</span>
              <span className="readout text-sm font-semibold text-faint">{entries.length}</span>
            </span>
            {/* A player's own ability is named here too, and its name is theirs, so session replays leave the names out. */}
            <span
              className={`mt-1 block font-sans text-sm leading-snug font-normal text-dim group-data-panel-open:hidden ${entries.some(({ rule }) => rule.words !== undefined) ? 'ph-no-capture' : ''}`}
            >
              {[...new Set(entries.map(({ name }) => name))].join(', ')}
            </span>
          </span>
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <p className="py-2 text-sm text-dim sm:px-2">{UNTIMED_NOTE}</p>
        <ul className={WIDE_ROWS}>
          {entries.map((entry) => (
            <EntryRow key={entry.key} entry={entry} roster={roster} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** A row that opens its rule in place, so a player can read several beside each other. One with no rule to show opens nothing. */
function RuleRow({
  name,
  own = false,
  holders,
  aside,
  children,
  preview,
  rule,
}: {
  name: string
  /** A player wrote it, so session replays leave its words out. */
  own?: boolean
  holders: string
  aside?: ReactNode
  children?: ReactNode
  /** How the rule starts, until it is opened. */
  preview?: string
  rule: ReactNode
}) {
  const privately = own ? 'ph-no-capture' : ''
  const row = (
    <>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm leading-snug font-semibold text-bone ${privately}`}>{name}</span>
        <span className="block text-xs leading-snug text-dim">{holders}</span>
        {children}
        {preview ? (
          <span className={`mt-0.5 line-clamp-2 text-sm leading-snug text-bone/85 group-data-panel-open:hidden ${privately}`}>
            {preview}
          </span>
        ) : null}
      </span>
      {aside}
    </>
  )
  if (!rule)
    return (
      <li className="flex items-start gap-2 bleed-px-2 py-2 pl-[calc(max(--spacing(2),var(--phone-bleed,0px))+--spacing(6))]">{row}</li>
    )
  return (
    <Collapsible render={<li />}>
      <CollapsibleTrigger className="group flex min-h-11 w-full items-start gap-2 bleed-px-2 py-2 text-left hover:bg-raised">
        <DisclosureChevron className="mt-0.5" />
        {row}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="bleed-px-2 pb-3 [&>*]:ml-6">{rule}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** What a rule says, as `RuleText` finds it: its own record, else its datasheet's rule of its name. */
function useSheetRuleSummary(roster: ReadRoster, rule: SheetRule): RuleSummary | null {
  const owner = sheetRuleOwner(roster, rule)
  const byRecord = useVsDataSummaries(owner ? ownerCatalogueId(owner) : roster.catalogueId, [rule.vsDataId])
  const recorded = rule.vsDataId ? byRecord(rule.vsDataId) : null
  const [named] = useSourcedRuleSummaries(
    recorded === null && rule.words === undefined ? [{ text: '', owner, name: rule.name, abilityId: rule.abilityId }] : [],
  )
  return recorded ?? named ?? null
}

/** What a rule does, in its summary's words: a Stratagem's effect, since its phase and cost are already on its row. */
const previewOf = (summary: RuleSummary | null) => (summary ? blocksText(summary.parts?.effect ?? summary.blocks ?? []) : undefined)

function EntryRow({ entry: { name, rule, effects, limit, holders }, roster }: { entry: SheetEntry; roster: ReadRoster }) {
  const summary = useSheetRuleSummary(roster, rule)
  const own = rule.words !== undefined
  return (
    <RuleRow
      name={name}
      own={own}
      holders={[holders.join(', '), limit].filter(Boolean).join(' · ')}
      preview={effects.length ? undefined : (rule.words ?? previewOf(summary))}
      rule={
        own ? (
          <p className="ph-no-capture text-sm whitespace-pre-line text-dim">{rule.words}</p>
        ) : summary ? (
          <RuleSummaryText summary={summary} className="mt-0" />
        ) : null
      }
    >
      {effects.map(({ role, text, note }) => {
        const Icon = ICON[role]
        return (
          <span key={`${role}:${text}:${note}`} className="mt-0.5 flex items-start gap-1.5 text-sm leading-snug text-bone/85">
            <Icon aria-hidden className={`mt-0.5 size-3.5 shrink-0 ${role === 'defence' ? 'text-info' : 'text-parchment'}`} />
            <span className="min-w-0">
              {text}
              {note ? <span className="text-dim"> {note}</span> : null}
            </span>
          </span>
        )
      })}
    </RuleRow>
  )
}

function StratagemRow({ stratagem, catalogueId }: { stratagem: Stratagem; catalogueId: string }) {
  const id = currentStratagemId(stratagem.key)
  const summary = useVsDataSummaries(catalogueId, [id])(id) ?? null
  return (
    <RuleRow
      name={stratagem.name}
      holders={stratagemNote(stratagem)}
      preview={previewOf(summary)}
      aside={
        <span className="shrink-0 whitespace-nowrap">
          <span className="figure text-lg leading-none text-bone">{stratagem.cp}</span>
          <span className="ml-1 text-xs text-dim">CP</span>
        </span>
      }
      rule={summary ? <RuleSummaryText summary={summary} className="mt-0" /> : null}
    />
  )
}
