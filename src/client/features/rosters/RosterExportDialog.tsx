import { useQueries, useQuery } from '@tanstack/react-query'
import { Check, Copy, Download, LoaderCircle } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Choice } from '../../components/Choice'
import { nativeBridgeVersion } from '../../nativeBridge'
import { exportRoster, tabletopCode } from '../../functions'
import { Problem } from '../../components/Problem'
import { abilityKeysNamed, summaryPlainText } from '../../../shared/ruleSummaries'
import { datasheetAbilitySummary, unitsInBook } from '../../../shared/vsDataAbilities'
import type { RosterFileDescription } from '../../../shared/battleScribeXml'
import type { RuleSummary } from '../../../contracts/rules'
import type { VsDataUnits } from '../../../shared/vsData'
import { isPatrolList } from '../../../core/combatPatrol'
import { catalogueEditionId } from '../../../core/catalogueEdition'
import { ruleAbilitySummariesQuery, ruleUnitsQuery } from '../../queries/references'
import { CopyRefusal, useCopyText } from '../../useCopyText'
import { downloadFile, safeFileName } from '../../downloadFile'

type ExportInput = Parameters<typeof exportRoster>[0]['data']
type Exported = Awaited<ReturnType<typeof exportRoster>>
export type RosterExportFormat = NonNullable<ExportInput['format']>
/**
 * The readable export a dialog opens with, and the input it was made from, so the dialog can ask for the file too.
 * `opensOn` is the format the player already chose, which is text where absent.
 */
export type RosterTextExport = Exported & { input: ExportInput; opensOn?: RosterExportFormat }

const YELLOWSCRIBE = 'https://yellowscribe.link'
const YELLOWSCRIBE_MOD = 'https://steamcommunity.com/sharedfiles/filedetails/?id=2920625970'

/** A roster as readable text, or as the code Yellowscribe loads into Tabletop Simulator. */
export function RosterExportDialog({ exported, onClose }: { exported: RosterTextExport | null; onClose: () => void }) {
  return (
    <Dialog open={exported !== null} onOpenChange={(open) => (open ? null : onClose())}>
      {/* Held at the top rather than centred, so switching format leaves the choice where it was. */}
      <DialogContent size="md" className="min-[860px]:top-8 min-[860px]:translate-y-0">
        <DialogHeader>
          <DialogTitle className="text-2xl">Export roster</DialogTitle>
          <DialogDescription>
            {isPatrolList(exported?.input)
              ? 'Share your roster as text, or bring it back into Praetorium.'
              : 'Share your roster as text, bring it back into Praetorium, or load it in Tabletop Simulator.'}
          </DialogDescription>
        </DialogHeader>
        {exported ? <ExportBody exported={exported} /> : null}
      </DialogContent>
    </Dialog>
  )
}

/** Mounted for one opening, so the format resets and the file is asked for at most once while the dialog is open. */
function ExportBody({ exported }: { exported: RosterTextExport }) {
  const [format, setFormat] = useState<RosterExportFormat>(exported.opensOn ?? 'readable')
  const [wantsFile, setWantsFile] = useState(exported.opensOn === 'ros')
  const file = useQuery({
    queryKey: ['roster-export-file', exported.input],
    queryFn: () => exportRoster({ data: { ...exported.input, format: 'ros' } }),
    enabled: wantsFile,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  const omitted = exported.omittedUnitCount + exported.omittedSelectionCount
  // A Tabletop Simulator file is built from datasheets, which a Combat Patrol's units have none of.
  const patrol = isPatrolList(exported.input)
  const formatChoice = patrol ? null : (
    <Choice
      label="Export as"
      value={format}
      options={[
        { value: 'readable', name: 'Text', detail: 'For organisers and Praetorium' },
        { value: 'ros', name: 'Tabletop Simulator', detail: 'A code for the Yellowscribe mod' },
      ]}
      onChange={(next) => {
        if (next === 'ros') setWantsFile(true)
        setFormat(next)
      }}
    />
  )
  return format === 'ros' ? (
    <TabletopExport
      name={exported.name}
      file={file.data ?? null}
      failed={file.isError}
      onRetry={() => void file.refetch()}
      omitted={omitted}
      formatChoice={formatChoice}
    />
  ) : (
    <TextExport exported={exported} omitted={omitted} formatChoice={formatChoice} />
  )
}

function Omitted({ count }: { count: number }) {
  return count ? (
    <Problem>
      {count} unresolved {count === 1 ? 'unit, detachment or option is' : 'units, detachments or options are'} left out. Resolve them in the
      builder before submitting this roster.
    </Problem>
  ) : null
}

function TextExport({ exported, omitted, formatChoice }: { exported: Exported; omitted: number; formatChoice: ReactNode }) {
  const { copy: copyText, copied, problem } = useCopyText()
  const copy = async () => {
    if (await copyText(exported.text, { failure: 'Copy failed. Select the text to copy it.', operation: 'roster_export_copy' }))
      posthog.capture('roster_export_copied', { format: 'readable' })
  }
  const download = () => {
    downloadFile(`${safeFileName(exported.name, 'roster')}-readable.txt`, exported.text, 'text/plain;charset=utf-8')
    posthog.capture('roster_export_downloaded', { format: 'readable' })
  }
  return (
    <>
      <DialogBody className="grid gap-3">
        {formatChoice}
        <Omitted count={omitted} />
        <h3 id="roster-export-text" className="eyebrow">
          Roster text
        </h3>
        <pre
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll a long list where it scrolls on its own.
          tabIndex={0}
          aria-labelledby="roster-export-text"
          className="rounded-lg border border-edge bg-sunken px-4 py-3 font-mono text-2xs leading-relaxed wrap-anywhere whitespace-pre-wrap text-bone/90 select-text sm:max-h-[min(28rem,55dvh)] sm:overflow-y-auto"
        >
          {exported.text}
        </pre>
        {problem ? <Problem>{problem}</Problem> : null}
        <p className="text-xs text-dim">
          Includes each model's loadout, unit-wide gear, attachments, allies, enhancements, upgrades, allegiances, Warlord, custom unit
          names and setup, and a line naming each unit's customisation. It names no rules version, so it imports onto the current rules.
          Unit notes, preparation, rule waivers, optional rules other than a borrowed Force Disposition, list problems, and where units
          start unless this roster shows it to others, are left out, and an import reads a customised unit as printed.
        </p>
      </DialogBody>
      <DialogFooter>
        {nativeBridgeVersion() === undefined ? (
          <Button variant="outline" onClick={download}>
            <Download />
            Download text
          </Button>
        ) : null}
        <Button onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy text'}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Each ability the file describes, an Abilities profile's or a rule's, with the unit it belongs to. */
function describedAbilities(file: Document) {
  return [...file.querySelectorAll('force > selections > selection')].flatMap((unit) =>
    [
      ...unit.querySelectorAll('profile[typeName="Abilities"] > characteristics > characteristic[name="Description"], rule > description'),
    ].map((description) => {
      const ability = description.closest('profile, rule')!
      return {
        description,
        owner: unit.getAttribute('entryId') ?? '',
        name: ability.getAttribute('name') ?? '',
        id: ability.getAttribute('id') ?? undefined,
        text: description.textContent ?? '',
      }
    }),
  )
}

type Described = ReturnType<typeof describedAbilities>[number]

/**
 * The record of each description in the file, only where the answer names them in the file's order under the same units;
 * null for an answer from before records, as an offline download keeps.
 */
export function recordsOf(abilities: readonly Described[], records: readonly RosterFileDescription[] | undefined) {
  if (!records || records.length !== abilities.length) return null
  const matches = (ability: Described, ref: RosterFileDescription) =>
    ability.owner === ref.owner && ability.id === ref.id && ability.name === ref.name
  return abilities.every((ability, at) => matches(ability, records[at]!)) ? records : null
}

/** What the file's descriptions are read from, each answer as asked for. */
export type RosterFileSources = {
  /** The roster's own book, which an answer naming no records reads every description in. */
  catalogueId: string
  /** The VS Data units and abilities of a book's rules version, as `unitsInBook` reads them, or null where unanswered. */
  unitsOf: (book: string) => VsDataUnits | null
  /** The current rules version's, for an ability a rules version plays that its own release does not publish. */
  current: VsDataUnits | null | undefined
  /** The current weapon and core ability summaries, by `kind:id`. */
  core: Readonly<Record<string, RuleSummary>> | undefined
}

/**
 * Its unit's frozen record, then the alias where the unit holds it or VS Data shares it, then the unit's own record of
 * that rule, and never another unit's, as two units can repeat a profile.
 */
function ownedAlias(units: VsDataUnits, owner: string, id: string) {
  const frozen = units.aliases[`${owner}/${id}`]
  if (frozen !== undefined) return units.abilities[frozen]
  const unit = units.units[owner]
  if (!unit) return undefined
  const alias = units.aliases[id] ?? id
  if (alias.startsWith(`${unit.id}.`) || (unit.shared ?? []).includes(alias)) return units.abilities[alias]
  return units.abilities[`${unit.id}.${alias.slice(alias.lastIndexOf('.') + 1)}`]
}

/**
 * Tries the unit's own book before core and weapon abilities, so a release's own wording stands; where that book is
 * unanswered, only exact records count, and without records it reads as a datasheet does.
 */
export function describedSummaries(
  abilities: readonly Described[],
  records: readonly RosterFileDescription[] | null,
  sources: RosterFileSources,
): (RuleSummary | null)[] {
  const coreNamed = (name: string) =>
    abilityKeysNamed(name)
      .map((key) => sources.core?.[key])
      .find(Boolean) ?? null
  return abilities.map((ability, at) => {
    const ref = records?.[at]
    if (!ref)
      return (
        datasheetAbilitySummary(sources.unitsOf(sources.catalogueId), ability.owner, ability.id, ability.name) ?? coreNamed(ability.name)
      )
    const units = sources.unitsOf(ref.catalogueId)
    const own = ref.vsDataId ? (units?.abilities[ref.vsDataId] ?? sources.current?.abilities[ref.vsDataId]) : undefined
    const owned = units
      ? (ownedAlias(units, ref.owner, ref.id) ?? datasheetAbilitySummary(units, ref.owner, undefined, ref.name))
      : undefined
    return own ?? owned ?? (ref.record ? sources.core?.[ref.record] : undefined) ?? coreNamed(ref.name)
  })
}

/** Swaps each description for its summary's plain text, or `—`, led by the condition its record names, as "Only on 1 of 3 models." */
export function summariseRosterFile(
  file: Document,
  descriptions: readonly RosterFileDescription[] | undefined,
  sources: RosterFileSources,
) {
  const abilities = describedAbilities(file)
  const records = recordsOf(abilities, descriptions)
  const summaries = describedSummaries(abilities, records, sources)
  for (const [at, ability] of abilities.entries()) {
    const summary = summaries[at]
    const condition = records?.[at]?.condition
    const text = [condition && `Only ${condition}.`, summary && summaryPlainText(summary)].filter(Boolean).join(' ')
    ability.description.textContent = text || '—'
  }
  return summaries.filter(Boolean).length
}

const unique = <T,>(values: readonly T[]) => [...new Set(values)]

/** A short screen has the answer to a press below the fold of the dialog. */
const reveal = (answer: HTMLElement | null) => answer?.scrollIntoView({ block: 'nearest' })

/** The file arrives with tokens for each ability's text, so it never carries a source's own wording. */
function TabletopExport({
  name,
  file,
  failed,
  onRetry,
  omitted,
  formatChoice,
}: {
  name: string
  file: Exported | null
  failed: boolean
  onRetry: () => void
  omitted: number
  formatChoice: ReactNode
}) {
  const parsed = useMemo(() => (file ? new DOMParser().parseFromString(file.text, 'application/xml') : null), [file])
  const abilities = useMemo(() => (parsed ? describedAbilities(parsed) : []), [parsed])
  const catalogueId = parsed?.querySelector('force')?.getAttribute('catalogueId') ?? ''
  const descriptions: readonly RosterFileDescription[] | undefined = file?.descriptions
  const records = useMemo(() => recordsOf(abilities, descriptions), [abilities, descriptions])
  // Each unit's records are read in its own book's rules version, as an allied unit's are in its own book.
  const catalogues = unique([...(catalogueId ? [catalogueId] : []), ...(records ?? []).map((ref) => ref.catalogueId)])
  const editions = unique(catalogues.map(catalogueEditionId))
  const answers = useQueries({ queries: editions.map((edition) => ruleUnitsQuery(edition)) })
  const unitsOf = (book: string) => {
    const data = book ? answers[editions.indexOf(catalogueEditionId(book))]?.data : undefined
    return data ? unitsInBook(data, book) : null
  }
  // A rules version plays a VS Data ability its own release does not publish as the current release does.
  const unpublished = (records ?? []).some(
    (ref) =>
      ref.vsDataId !== undefined && catalogueEditionId(ref.catalogueId) !== null && !unitsOf(ref.catalogueId)?.abilities[ref.vsDataId],
  )
  const current = useQuery({ ...ruleUnitsQuery(null), enabled: unpublished && !answers.some((answer) => answer.isPending) })
  const core = useQuery(ruleAbilitySummariesQuery())
  const ready = Boolean(parsed) && !answers.some((answer) => answer.isPending) && !(unpublished && current.isPending) && !core.isPending
  const { copy, copied, problem } = useCopyText()
  const [code, setCode] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const browser = nativeBridgeVersion() === undefined
  /** The file with its summaries in place of the tokens, and how many of its abilities have one. */
  const completed = () => {
    const described = parsed!.cloneNode(true) as Document
    const summarised = summariseRosterFile(described, descriptions, {
      catalogueId,
      unitsOf,
      current: current.data,
      core: core.data,
    })
    return { text: new XMLSerializer().serializeToString(described), counts: { summarised, described: abilities.length } }
  }
  const download = () => {
    const { text, counts } = completed()
    downloadFile(`${safeFileName(name, 'roster')}.ros`, text, 'application/xml;charset=utf-8')
    posthog.capture('roster_export_downloaded', { format: 'ros', ...counts })
  }
  /** Asks for a new code each time, as Yellowscribe forgets one after about ten minutes. */
  const askForCode = async () => {
    setAsking(true)
    setCode(null)
    try {
      const { text, counts } = completed()
      const answer = await tabletopCode({ data: { file: text } })
      setCode(answer.code)
      posthog.capture('roster_tabletop_code_requested', { outcome: 'created', ...counts })
      return answer.code
    } catch {
      posthog.capture('roster_tabletop_code_requested', { outcome: 'failed' })
      throw new CopyRefusal(
        browser
          ? 'Yellowscribe gave no code. Try again, or download the roster file and upload it at yellowscribe.link.'
          : 'Yellowscribe gave no code. Try again later.',
      )
    } finally {
      setAsking(false)
    }
  }
  const copyCode = async () => {
    if (await copy(askForCode(), { failure: 'Copy failed. Select the code to copy it.', operation: 'roster_tabletop_code_copy' }))
      posthog.capture('roster_tabletop_code_copied')
  }
  return (
    <>
      <DialogBody className="grid gap-3 text-sm">
        {formatChoice}
        <Omitted count={omitted} />
        {file?.leftOutOfFile?.length ? (
          <p className="text-dim">Not in this file yet, as it can't hold them: {file.leftOutOfFile.join(', ')}.</p>
        ) : null}
        <h3 id="roster-export-steps" className="eyebrow">
          Load it in Tabletop Simulator
        </h3>
        <ol aria-labelledby="roster-export-steps">
          <Step number={1} title="Copy your code">
            {code ? (
              <span
                ref={reveal}
                className="mt-1 flex flex-wrap items-center justify-between gap-x-3 rounded-lg border border-edge bg-sunken px-4 py-3"
              >
                <span translate="no" className="ph-no-capture font-mono text-2xl text-bone select-text">
                  {code}
                </span>
                <span className="text-xs">Works for about 10 minutes</span>
              </span>
            ) : (
              <span>Yellowscribe turns this roster into a code.</span>
            )}
          </Step>
          <Step number={2} title="Paste it in Tabletop Simulator" last>
            Into the{' '}
            <a href={YELLOWSCRIBE_MOD} target="_blank" rel="noreferrer" className="text-info underline">
              Yellowscribe v2 mod
            </a>
            , then pick a model for each of yours.
          </Step>
        </ol>
        {failed ? (
          <div className="flex flex-wrap items-center gap-3">
            <Problem className="min-w-0 flex-1">The roster file could not be prepared.</Problem>
            <Button size="sm" variant="outline" onClick={onRetry}>
              Retry
            </Button>
          </div>
        ) : null}
        {problem ? (
          <div ref={reveal}>
            <Problem>{problem}</Problem>
          </div>
        ) : null}
        <p className="text-xs text-dim">
          Copying a code sends this roster to{' '}
          <a href={YELLOWSCRIBE} target="_blank" rel="noreferrer" className="text-info underline">
            Yellowscribe
          </a>
          , a free site run by volunteers. Unit notes and preparation are left out.
        </p>
      </DialogBody>
      <DialogFooter>
        {browser ? (
          <Button variant="outline" disabled={!ready} onClick={download}>
            <Download />
            Download roster file
          </Button>
        ) : null}
        <Button disabled={!ready || asking} onClick={() => void copyCode()}>
          {asking || (!ready && !failed) ? <LoaderCircle className="animate-spin" /> : copied ? <Check /> : <Copy />}
          {asking ? 'Getting code…' : !ready && !failed ? 'Preparing file…' : copied ? 'Copied' : 'Copy code'}
        </Button>
      </DialogFooter>
    </>
  )
}

function Step({ number, title, last = false, children }: { number: number; title: string; last?: boolean; children: ReactNode }) {
  return (
    <li className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-3 pb-4 last:pb-0">
      {last ? null : <span aria-hidden className="absolute top-9 bottom-1 left-[1.125rem] w-0.5 -translate-x-1/2 bg-runner" />}
      <span aria-hidden className="step-number flex h-8 items-center justify-center text-3xl">
        {number}
      </span>
      <span className="min-w-0">
        <span className="flex min-h-8 items-center font-bold text-bone">{title}</span>
        <span className="block text-dim">{children}</span>
      </span>
    </li>
  )
}
