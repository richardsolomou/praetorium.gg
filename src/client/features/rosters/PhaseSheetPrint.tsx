import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { Stratagem } from '../../../core/battle'
import { currentStratagemId } from '../../../core/legacyStratagemIds'
import type { PhaseSheet, SheetEntry } from '../../../core/phaseSheet'
import { TURN_LABELS } from '../../../core/reminders'
import { SummaryById } from '../../components/RuleText'
import type { SourcedRule } from '../../components/UnitFromVsData'
import { sheetPhaseTitle, stratagemNote, UNTIMED_NOTE, UNTIMED_TITLE, unreadNote } from './PhaseSheetDialog'
import { PRINTED_RULE, PrintedSummary } from './RosterPrintDatasheet'
import { usePrintedSummaries, useVsRecordsSettled } from './RosterPrintPack'
import { usePrintWhenReady } from './usePrintWhenReady'
import { type ReadRoster, sheetRuleOwner, usePhaseSheet } from './useRosterReading'

const NO_ENTRIES: readonly SheetEntry[] = []

/**
 * The phase sheet on paper, through the battle reference pack's page. Paper opens no row, so a rule its few words don't
 * hold whole prints its summary, once: a later phase that names it again points back to where it is.
 */
export function PhaseSheetPrint({
  roster,
  title,
  facts,
  warning,
  onClose,
}: {
  roster: ReadRoster
  title: string
  /** The list in a line: its faction, Detachments and points. */
  facts: string
  warning?: string
  onClose: () => void
}) {
  const { catalogueId } = roster
  const { sheet, failed, retry, unread } = usePhaseSheet(roster)
  const entries = sheet ? [...sheet.phases.flatMap(({ groups }) => groups.flatMap((group) => group.entries)), ...sheet.untimed] : NO_ENTRIES
  const sourced = ({ rule }: SheetEntry): SourcedRule => ({
    text: '',
    owner: sheetRuleOwner(roster, rule),
    name: rule.name,
    abilityId: rule.abilityId,
  })
  const named = usePrintedSummaries(entries.filter(({ rule }) => !rule.vsDataId).map(sourced))
  const recordsSettled = useVsRecordsSettled([
    ...entries.flatMap(({ rule }) => (rule.vsDataId ? [{ catalogueId, id: rule.vsDataId }] : [])),
    ...(sheet?.phases.flatMap(({ groups }) =>
      groups.flatMap(({ stratagems }) => stratagems.map(({ key }) => ({ catalogueId, id: currentStratagemId(key) }))),
    ) ?? []),
  ])
  const settled = Boolean(sheet) && named.settled && recordsSettled
  usePrintWhenReady(settled)

  if (!sheet)
    return (
      <div className="space-y-3 p-4" data-print-hide>
        <p role={failed ? 'alert' : 'status'}>
          {failed ? 'The phase sheet could not be prepared. Retry or return to your roster.' : 'Preparing phase sheet…'}
        </p>
        {failed ? (
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        ) : null}
        <Button variant="outline" onClick={onClose}>
          Return to roster
        </Button>
      </div>
    )
  const firstPhase = printedIn(sheet)
  /** Where a rule's text is, when that is not the phase being printed. */
  const elsewhere = (key: string, at: string) => (firstPhase.get(key) === at ? undefined : firstPhase.get(key))
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-roster-print-screen>
      <div className="flex gap-2 p-3" data-print-hide>
        <Button variant="outline" onClick={onClose}>
          Return to roster
        </Button>
        <Button disabled={!settled} onClick={() => window.print()}>
          Print phase sheet
        </Button>
      </div>
      <div data-battle-reference-pack data-phase-sheet-print>
        <header className="pack-masthead">
          <p className="pack-kicker">Phase sheet</p>
          <h1>{title}</h1>
          <p className="pack-headline">{facts}</p>
          {warning ? <p className="pack-fineprint">{warning}</p> : null}
          {unread.length ? <p className="pack-fineprint">{unreadNote(unread)}</p> : null}
        </header>
        <div className="pack-phases">
          {sheet.phases.map(({ phase, groups }) => (
            <section key={phase} className="pack-section">
              <h2>{sheetPhaseTitle(phase)}</h2>
              {groups.map(({ turn, entries: rows, stratagems }) => (
                <section key={turn}>
                  <h3 className="pack-subhead">{TURN_LABELS[turn]}</h3>
                  {rows.map((entry) => {
                    const under = entry.partial ? elsewhere(entryKey(entry), sheetPhaseTitle(phase)) : undefined
                    return (
                      <PrintedEntry
                        key={entry.key}
                        entry={entry}
                        under={under}
                        summary={
                          entry.partial && !under ? (
                            <EntrySummary entry={entry} catalogueId={catalogueId} summary={named.summaryOf(sourced(entry))} />
                          ) : null
                        }
                      />
                    )
                  })}
                  {stratagems.map((stratagem) => {
                    const under = elsewhere(stratagemKey(stratagem), sheetPhaseTitle(phase))
                    return (
                      <section key={stratagem.key} className="pack-rule pack-stratagem">
                        <h3>
                          <span>{stratagem.name}</span>
                          <span className="pack-cp">{stratagem.cp} CP</span>
                        </h3>
                        <PrintedNote note={stratagemNote(stratagem)} under={under} />
                        {under ? null : (
                          <SummaryById catalogueId={catalogueId} id={currentStratagemId(stratagem.key)} className={PRINTED_RULE} />
                        )}
                      </section>
                    )
                  })}
                </section>
              ))}
            </section>
          ))}
          {sheet.untimed.length ? (
            <section className="pack-section">
              <h2>{UNTIMED_TITLE}</h2>
              <p className="pack-meta">{UNTIMED_NOTE}</p>
              {sheet.untimed.map((entry) => (
                <PrintedEntry
                  key={entry.key}
                  entry={entry}
                  summary={<EntrySummary entry={entry} catalogueId={catalogueId} summary={named.summaryOf(sourced(entry))} />}
                />
              ))}
            </section>
          ) : null}
        </div>
        <p>Rules summaries from VS Data. Data sources: praetorium.gg/sources</p>
      </div>
    </div>
  )
}

/** Rules without a record are told apart by whose they are and, for a player's own, by what it says. */
const entryKey = ({ name, rule }: SheetEntry) =>
  `ability:${rule.vsDataId ?? JSON.stringify([name, rule.sheetId, rule.abilityId, rule.words])}`
const stratagemKey = ({ key }: Stratagem) => `stratagem:${key}`

/** The phase each rule's summary prints under: the first that needs it. */
function printedIn(sheet: PhaseSheet) {
  const first = new Map<string, string>()
  for (const { phase, groups } of sheet.phases)
    for (const { entries, stratagems } of groups)
      for (const key of [...entries.filter((entry) => entry.partial).map(entryKey), ...stratagems.map(stratagemKey)])
        if (!first.has(key)) first.set(key, sheetPhaseTitle(phase))
  return first
}

function EntrySummary({
  entry: { rule },
  catalogueId,
  summary,
}: {
  entry: SheetEntry
  catalogueId: string
  summary: Parameters<typeof PrintedSummary>[0]['summary']
}) {
  if (rule.words !== undefined) return <p className="ph-no-capture whitespace-pre-line">{rule.words}</p>
  return rule.vsDataId ? (
    <SummaryById catalogueId={catalogueId} id={rule.vsDataId} className={PRINTED_RULE} />
  ) : (
    <PrintedSummary summary={summary} />
  )
}

/** Whose it is and when, then the phase its text is under where that is another. */
function PrintedNote({ note, under }: { note: string; under?: string }) {
  return <p className="pack-meta">{[note, under && `text under ${under}`].filter(Boolean).join(' · ')}</p>
}

function PrintedEntry({
  entry: { name, rule, effects, limit, holders },
  under,
  summary,
}: {
  entry: SheetEntry
  under?: string
  summary: ReactNode
}) {
  return (
    <section className="pack-rule">
      <h3 className={rule.words === undefined ? undefined : 'ph-no-capture'}>{name}</h3>
      <PrintedNote note={[holders.join(', '), limit].filter(Boolean).join(' · ')} under={under} />
      {effects.map(({ role, text, note }) => (
        <p key={`${role}:${text}:${note}`}>
          <strong>{text}</strong>
          {note ? ` ${note}` : ''}
        </p>
      ))}
      {summary}
    </section>
  )
}
