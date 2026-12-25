import { advanceOnboarding } from '../onboarding/onboarding'
import { GuideHelp } from '../onboarding/GuideHelp'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { Check, Copy, FileUp, LoaderCircle, TriangleAlert } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, type Ref, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { findImportableRosters, importRoster, recordDiscoveryCopy, saveRoster } from '../../functions'
import { factionQuery, invalidateSavedRosters, playerDefaultsQuery } from '../../queries'
import { decodeImportLinkText, isRosterExchangeCode } from '../../../core/rosterExchange'
import { isNewRecruitLink, newRecruitShareId } from '../../../core/newRecruit'
import { isWarscribeLink } from '../../../core/warscribe'
import { isPatrolList } from '../../../core/combatPatrol'
import { isListhammerLink } from '../../../core/listhammer'
import { LISTFORGE_SIMPLE_LOADOUT_NOTICE } from '../../../core/listForge'
import { structuredRosterFile, type StructuredRosterFile } from '../../../core/structuredRosterFile'
import { importedReportedPoints, importPointsMismatch, importRosterFormat, UNSUPPORTED_ARMY_TEXT } from '../../../shared/rosterFiles'
import { listSizeLabel, ROSTER_NAME_MAX_LENGTH } from '../../../core/battle'
import { openFeedback } from '../feedback/support'
import { Problem } from '../../components/Problem'
import { Choice } from '../../components/Choice'
import { toast } from 'sonner'
import { countLabel } from '../../text'
import { RosterAppImport } from './RosterAppImport'
import { hasLocalChanges, localEngine } from '../../offline/localRuntime'
import { prepareImported } from './prepareImported'
import { reportImportFailure } from './importReport'

import { importedSetup, isMatchedImport, type MatchedImport } from './importedSetup'

const CODE_HASH = 'code='
const LIST_HASH = 'd='
const PASTE_EXAMPLES = [
  'Roster text (1,000 points)',
  'New Recruit (newrecruit.eu/…)',
  'ListForge (share.listforge.club/…)',
  'Exchange code (PR2.…)',
].join('\n')
/** The sites whose import links are credited by name; any other sender is unnamed, since a link can claim to be from anyone. */
const LINK_SITES = new Map([
  ['listhammer', 'Listhammer'],
  ['40kstats', '40k Stats'],
  ['miniheadquarters', 'Mini Headquarters'],
])

type Submission = { file: string; link?: { name: string | null; site: string | null; winningId?: string } }

/** Counts a structured roster file without its contents, so demand for reading one is measured before it is built. */
function refuseRosterFile(format: StructuredRosterFile, input: 'text' | 'file') {
  posthog.capture('roster_import_failed', { reason: 'structured_file', input, format })
  return new Error(
    `That looks like a .${format} roster file, which Praetorium cannot read yet. In the app that made it, export the list as text, then paste the text here.`,
  )
}

/** Each name the import refused, on its own line, so the player reads why rather than only what. */
export const explain = (unknown: readonly { name: string; reason: string }[]) =>
  unknown.map(({ name, reason }) => `Could not match ${name}: ${reason}.`).join('\n')

/** One reading of what the import could not do, so the two halves of it are read the same way. */
function Shortfall({ title, rows }: { title: string; rows: readonly { key: string; name: string; lines: string[] }[] }) {
  if (!rows.length) return null
  return (
    <div className="space-y-1.5">
      <p className="eyebrow text-discarded">{title}</p>
      <ul role="alert" className="min-w-0 space-y-1.5 rounded-lg border border-discarded/40 bg-discarded/5 p-2.5">
        {rows.map((row) => (
          <li key={row.key} className="flex items-start gap-2 text-sm text-discarded">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              <span className="font-semibold">{row.name}</span>
              {row.lines.map((line) => (
                <span key={line} className="block text-xs text-dim">
                  {line}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** `warn` marks a figure that disagrees with Praetorium's own, in amber with a warning sign that screen readers name. */
function ReviewRow({ label, name, warn, children }: { label: string; name: string; warn?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className={`flex min-w-0 items-center gap-1.5 text-sm ${warn ? 'text-discarded' : 'text-dim'}`}>
        {warn ? <TriangleAlert className="size-3.5 shrink-0" aria-label="Differs from the Praetorium total" /> : null}
        {label}
      </dt>
      <dd data-import-figure={name} className={`figure shrink-0 text-sm whitespace-nowrap ${warn ? 'text-discarded' : 'text-bone'}`}>
        {children}
      </dd>
    </div>
  )
}

/**
 * `onImport` keeps the list somewhere other than the account, such as a visitor's device; `blocked` replaces importing
 * for a visitor who already keeps their one list there, including an import a scanned code opened. `ref` lets another control on the page open it.
 */
export function RosterImport({
  onImport,
  blocked,
  ref,
}: {
  onImport?: (imported: MatchedImport, winningId?: string) => void
  blocked?: () => void
  ref?: Ref<{ show: () => void }>
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'paste' | 'battlebase'>('paste')
  /** A list selected from lookup results and opened for review. */
  const [picked, setPicked] = useState<MatchedImport | null>(null)
  const [text, setText] = useState('')
  const [refusal, setRefusal] = useState<Error | null>(null)
  const [findingLists, setFindingLists] = useState(false)
  const batchFormId = useId()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const saveImported = async (imported: MatchedImport, tournamentListId?: string) => {
    const defaults = await queryClient.query({ ...playerDefaultsQuery(), staleTime: 'static' })
    const { id } = await saveRoster({
      data: {
        ...importedSetup(imported, defaults.battleSize),
        picks: imported.units,
        prep: null,
        visibility: defaults.rosterVisibility,
        source: imported.source,
        tournamentListId,
      },
    })
    return id
  }
  const keep = useMutation({
    onError: () => posthog.capture('roster_import_save_failed', { reason: 'request' }),
    mutationFn: ({ imported, winningId }: { imported: MatchedImport; winningId?: string }) => saveImported(imported, winningId),
    onSuccess: async (id, { imported, winningId }) => {
      posthog.capture('roster_import_saved', {
        source: imported.source,
        pick_count: imported.units.length,
        discovery_source: winningId ? 'tournament' : undefined,
      })
      if (winningId) void recordDiscoveryCopy({ data: { source: 'tournament', id: winningId } }).catch(() => undefined)
      if (imported.unknown.length || imported.unplaced.length)
        posthog.capture('roster_import_shortfall_accepted', {
          missing_count: imported.unknown.length,
          unplaced_count: imported.unplaced.length,
        })
      // The service taking the list refreshed every page that shows it. One this device still holds back opens at once, and
      // the pages read it from here; a device that keeps no lists reads them before it opens.
      if (!localEngine()) await invalidateSavedRosters(queryClient)
      else if (await hasLocalChanges(`roster:${id}`)) void invalidateSavedRosters(queryClient)
      setOpen(false)
      setText('')
      await navigate({ to: '/rosters/$id', params: { id }, state: winningId ? { discoverySource: 'tournament' } : {} })
      toast.success('Roster imported', { description: imported.name })
    },
  })
  /** Lists that matched completely, saved one after another so a failure leaves the ones before it saved. */
  const keepAll = useMutation({
    onError: () => posthog.capture('roster_import_save_failed', { reason: 'request', bulk: true }),
    mutationFn: async (imported: readonly MatchedImport[]) => {
      for (const list of imported) await saveImported(list)
      return imported
    },
    onSuccess: async (imported) => {
      posthog.capture('roster_import_saved', { source: imported[0]?.source, bulk: true, rosters: imported.length })
      await invalidateSavedRosters(queryClient)
      setOpen(false)
      toast(`Imported ${countLabel(imported.length, 'roster')}.`)
    },
  })

  const inputOf = (file: string) => (isRosterExchangeCode(file) ? 'exchange-code' : 'text')
  const formatOf = (file: string) => (isRosterExchangeCode(file) ? 'praetorium' : importRosterFormat(file))
  const bring = useMutation({
    onMutate: ({ file }: Submission) => {
      setText(file)
      posthog.capture('roster_import_submitted', { input: inputOf(file) })
    },
    mutationFn: async ({ file, link }: Submission): Promise<MatchedImport> => {
      if (isNewRecruitLink(file)) {
        const found = newRecruitShareId(file)
          ? await findImportableRosters({ data: { source: 'newrecruit', links: [file] } }).catch(() => null)
          : null
        const shared = found?.found ? await found.rosters[0]?.catch(() => undefined) : undefined
        if (shared?.kind === 'read' && isMatchedImport(shared.imported)) return shared.imported
        posthog.capture('roster_import_failed', { reason: 'share_link', input: inputOf(file), format: 'newrecruit' })
        throw new Error(
          'That New Recruit link could not be opened. Copy the share link from the list in New Recruit, or export the list as text and paste the text here.',
        )
      }
      if (isWarscribeLink(file)) {
        posthog.capture('roster_import_failed', { reason: 'share_link', input: inputOf(file), format: 'warscribe' })
        throw new Error("Warscribe links can't be read. In Warscribe, open Share, copy the list as text, and paste that here.")
      }
      if (isListhammerLink(file)) {
        posthog.capture('roster_import_failed', { reason: 'share_link', input: inputOf(file), format: 'listhammer' })
        throw new Error("Listhammer links can't be read. Open the list on Listhammer, copy its text, and paste that here.")
      }
      const structured = structuredRosterFile(file)
      if (structured) throw refuseRosterFile(structured, 'text')
      const imported = await importRoster({ data: { file } }).catch((error: unknown) => {
        posthog.capture('roster_import_failed', { reason: 'request', input: inputOf(file), format: formatOf(file) })
        if (!link) reportImportFailure({ reason: 'request', inputKind: inputOf(file), unknown: [], unplaced: [], input: file })
        throw error
      })
      if (!isMatchedImport(imported)) {
        posthog.capture('roster_import_failed', {
          reason: 'catalogue_unmatched',
          input: inputOf(file),
          format: imported.format ?? 'unrecognized',
        })
        if (!link)
          reportImportFailure({
            reason: 'catalogue_unmatched',
            inputKind: inputOf(file),
            unknown: imported.unknown,
            unplaced: imported.unplaced,
            input: file,
          })
        throw new Error(explain(imported.unknown) || `Could not match ${imported.catalogueName || 'the faction'}`)
      }
      return imported
    },
    onSuccess: (imported, { file, link }) => {
      advanceOnboarding('roster-tools', 'tools-input', 'tools-review')
      if (imported.unknown.length || imported.unplaced.length) {
        posthog.capture('roster_import_review_required', {
          missing_count: imported.unknown.length,
          unplaced_count: imported.unplaced.length,
        })
        // A published list can predate a data update, which says nothing about the importer.
        if (!link)
          reportImportFailure({
            reason: 'review_required',
            inputKind: inputOf(file),
            unknown: imported.unknown,
            unplaced: imported.unplaced,
            olderData: 'olderData' in imported ? imported.olderData : null,
            input: file,
          })
      }
    },
  })

  const link = picked ? undefined : bring.variables?.link
  const review = picked ?? (bring.data && link?.name ? { ...bring.data, name: link.name } : bring.data) ?? null
  const draftCatalogueId = onImport ? review?.catalogueId : undefined
  useEffect(() => {
    if (draftCatalogueId) void queryClient.query(factionQuery(draftCatalogueId)).catch(() => {})
  }, [draftCatalogueId, queryClient])
  const reviewed = onImport || blocked ? null : (picked ?? bring.data ?? null)
  useEffect(() => {
    if (reviewed) void prepareImported(queryClient, reviewed).catch(() => {})
  }, [reviewed, queryClient])
  const fromCode = !picked && bring.variables !== undefined && isRosterExchangeCode(bring.variables.file)
  const patrol = isPatrolList(review)
  const matchedAll = Boolean(review) && !review?.unknown.length && !review?.unplaced.length
  // An exchange code keeps an entry the rules version cannot build, to replace, which is kept but never matched.
  const matchedEntries = review ? review.units.length - ('toReplace' in review ? (review.toReplace ?? 0) : 0) : 0
  // Every entry can match while the prices still disagree with the export's, which is no clean import.
  const pointsDiffer = review ? importPointsMismatch(review) : false
  const reportedPoints = review ? importedReportedPoints(review) : null
  const fillPaste = !review && mode === 'paste'
  const working = bring.isPending || keep.isPending || keepAll.isPending || findingLists
  const failure = refusal ?? bring.error ?? keep.error ?? keepAll.error
  const pastedLinks = text.trim().split(/\s+/)
  const newRecruitBatch =
    pastedLinks.length > 1 && pastedLinks.every(isNewRecruitLink)
      ? [...new Map(pastedLinks.map((url) => [newRecruitShareId(url) ?? url, url])).values()]
      : null

  // A scanned QR code or another site's import link opens this page with the list in the fragment.
  const hash = useLocation({ select: (location) => location.hash })
  const winningId = useLocation({ select: (location) => (location.state as { winningImportId?: string }).winningImportId })
  const { mutate: submit, reset: resetSubmit } = bring
  const consumed = useRef<string | null>(null)
  useEffect(() => {
    const scanned = hash.startsWith(CODE_HASH)
    if ((!scanned && !hash.startsWith(LIST_HASH)) || consumed.current === hash) return
    consumed.current = hash
    void navigate({
      to: '.',
      search: true,
      hash: '',
      state: (state) => ({ ...state, winningImportId: undefined }),
      replace: true,
      resetScroll: false,
    })
    const params = new URLSearchParams(hash)
    const site = LINK_SITES.get(params.get('src') ?? '') ?? null
    posthog.capture('roster_import_started', scanned ? { input: 'exchange-link' } : { input: 'list-link', from: site ?? 'other' })
    resetSubmit()
    setOpen(true)
    if (scanned) {
      submit({ file: hash.slice(CODE_HASH.length) })
      return
    }
    void decodeImportLinkText(params.get('d') ?? '').then((file) => {
      if (!file?.trim()) {
        setRefusal(new Error("That link didn't contain a list Praetorium can read. Copy the list as text and paste it here."))
        return
      }
      setRefusal(null)
      submit({ file, link: { name: params.get('listname')?.trim().slice(0, ROSTER_NAME_MAX_LENGTH) || null, site, winningId } })
    })
  }, [hash, navigate, resetSubmit, submit, winningId])

  const accept = (imported: MatchedImport) => {
    if (blocked) {
      setOpen(false)
      return blocked()
    }
    if (!onImport) return keep.mutate({ imported, winningId: link?.winningId })
    onImport(imported, link?.winningId)
    posthog.capture('guest_roster_imported', {
      source: imported.source,
      discovery_source: link?.winningId ? 'tournament' : undefined,
      pick_count: imported.units.length,
      missing_count: imported.unknown.length,
      unplaced_count: imported.unplaced.length,
    })
    setOpen(false)
  }

  const show = () => {
    if (blocked) return blocked()
    advanceOnboarding('roster-tools', 'tools-import', 'tools-input')
    posthog.capture('roster_import_started', { input: 'text' })
    bring.reset()
    keep.reset()
    keepAll.reset()
    setPicked(null)
    setRefusal(null)
    setOpen(true)
  }
  useImperativeHandle(ref, () => ({ show }))

  return (
    <>
      <Button data-onboarding="roster-import" variant="outline" onClick={show}>
        <FileUp /> Import roster
      </Button>
      <Dialog open={open} onOpenChange={(next) => !working && setOpen(next)}>
        <DialogContent
          size="md"
          fit={matchedAll}
          className={fillPaste ? 'sm:h-[min(30rem,calc(100dvh-4rem))]' : undefined}
          // The whole dialog, so the guide keeps clear of the actions in its footer.
          data-onboarding={review ? 'import-review' : undefined}
          actions={
            <GuideHelp task="roster-tools" step={review ? 'tools-review' : 'tools-input'}>
              Import guide
            </GuideHelp>
          }
        >
          <DialogHeader>
            <DialogTitle className="text-2xl">Import roster</DialogTitle>
            <DialogDescription className={review ? 'sr-only' : undefined}>
              {review
                ? 'Check the roster before importing.'
                : mode === 'paste'
                  ? 'Paste a roster export, share link or exchange code.'
                  : 'Find public rosters by BattleBase username.'}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className={fillPaste ? 'grid-rows-[minmax(0,1fr)] content-stretch' : undefined}>
            {review ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-edge bg-sunken">
                  <div className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0 space-y-1">
                      <h3 className="rubric wrap-anywhere text-balance text-bone">{review.name}</h3>
                      {review.catalogueName || link?.site ? (
                        <p className="text-sm text-dim">
                          {[review.catalogueName?.split(' - ').at(-1), link?.site ? `Sent from ${link.site}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      ) : null}
                      {patrol ? null : (
                        <p className={`text-xs ${matchedAll ? 'text-achieved' : 'text-dim'}`}>
                          {matchedEntries} of {review.sourceUnitCount} matched {matchedEntries === 1 ? 'entry' : 'entries'}
                        </p>
                      )}
                    </div>
                    {matchedAll && !pointsDiffer ? (
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-achieved/30 bg-achieved/10 text-achieved">
                        <Check className="size-5" aria-label="Everything matched" />
                      </span>
                    ) : null}
                  </div>
                  <dl className="divide-y divide-edge border-t border-edge px-4">
                    {patrol ? null : (
                      <ReviewRow label="Praetorium total" name="current">
                        {review.currentPoints === null ? 'Points unavailable' : `${review.currentPoints} points`}
                      </ReviewRow>
                    )}
                    {reportedPoints !== null && reportedPoints !== review.currentPoints ? (
                      <ReviewRow label="Export total" name="reported" warn={pointsDiffer}>
                        {reportedPoints} points
                      </ReviewRow>
                    ) : null}
                    {'limit' in review && (review.limit || patrol) ? (
                      <ReviewRow label="Battle size" name="size">
                        {listSizeLabel({ ...review, limit: review.limit ?? 0 })}
                      </ReviewRow>
                    ) : null}
                  </dl>
                </div>
                {pointsDiffer && 'olderPoints' in review && review.olderPoints ? (
                  <p data-import-older-points className="text-xs text-dim">
                    This list carries the official app's points from data v{review.olderPoints.exported}. Praetorium prices it with{' '}
                    {review.olderPoints.rulesVersion ? `${review.olderPoints.rulesVersion} points` : 'its current points'}, so some units
                    cost differently.
                  </p>
                ) : null}
                {!matchedAll && !picked && !link ? (
                  <p className="text-xs text-dim">
                    Praetorium received this list to help fix the import.{' '}
                    <button
                      type="button"
                      className="text-info underline-offset-4 hover:underline"
                      onClick={() =>
                        openFeedback({
                          from: 'import',
                          kind: 'Problem',
                          about: `A roster import that matched ${matchedEntries} of ${review.sourceUnitCount} entries`,
                          question: 'Anything we should know about this list?',
                        })
                      }
                    >
                      Add a note
                    </button>
                  </p>
                ) : null}
                {fromCode ? <p className="text-xs text-dim">The sender’s preparation and reminders are not included.</p> : null}
                {review.format === 'listforge-simple' ? (
                  <p className="flex items-start gap-1.5 text-sm text-discarded">
                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    <span>{LISTFORGE_SIMPLE_LOADOUT_NOTICE}</span>
                  </p>
                ) : null}
                {'olderData' in review && review.olderData && (review.unknown.length || review.unplaced.length) ? (
                  <p data-import-older-data className="text-xs text-dim">
                    This list was exported from the official app's data v{review.olderData.exported}, and Praetorium reads v
                    {review.olderData.current}. Units and wargear the app has renamed or removed since then won't match; export it again
                    from the app to bring it up to date.
                  </p>
                ) : null}
                <Shortfall
                  title="Will not be imported"
                  rows={review.unknown.map((entry, at) => ({ key: `${at}:${entry.name}`, name: entry.name, lines: [entry.reason] }))}
                />
                <Shortfall
                  title="Choices to check"
                  rows={review.unplaced.map((entry) => ({
                    key: entry.unit,
                    name: entry.unit,
                    lines: entry.choices.map((choice) => `Could not apply ${choice.name}: ${choice.reason}`),
                  }))}
                />
              </div>
            ) : null}
            {/* Kept mounted under a review, so the lists found are still there to go back to. */}
            <div hidden={Boolean(review)} className={fillPaste ? 'flex min-h-0 flex-col gap-3' : 'space-y-3'}>
              <Choice
                label="Import from"
                columns={2}
                value={mode}
                disabled={working}
                options={[
                  { value: 'paste', name: 'Paste' },
                  { value: 'battlebase', name: 'BattleBase', detail: 'Public rosters' },
                ]}
                onChange={(next) => {
                  bring.reset()
                  setRefusal(null)
                  setMode(next)
                }}
              />
              {mode === 'battlebase' ? (
                <RosterAppImport
                  key="battlebase"
                  search={{ app: 'battlebase' }}
                  working={working}
                  onSearching={setFindingLists}
                  onReview={setPicked}
                  onImport={onImport || blocked ? undefined : (lists) => keepAll.mutate(lists)}
                />
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                  <Label htmlFor="roster-text" className="eyebrow">
                    Roster text, share links or exchange code
                  </Label>
                  <Textarea
                    data-onboarding="import-input"
                    id="roster-text"
                    value={text}
                    onChange={(event) => {
                      setRefusal(null)
                      bring.reset()
                      setText(event.target.value)
                    }}
                    // Cancelling dragover for files makes the box a drop target, so a dropped roster file is refused rather than opened.
                    onDragOver={(event) => event.dataTransfer.types.includes('Files') && event.preventDefault()}
                    onDrop={(event) => {
                      const format = structuredRosterFile(event.dataTransfer.files[0]?.name ?? '')
                      if (!format) return
                      event.preventDefault()
                      bring.reset()
                      setRefusal(refuseRosterFile(format, 'file'))
                    }}
                    placeholder={PASTE_EXAMPLES}
                    className="min-h-24 flex-1 field-sizing-fixed resize-none overflow-y-auto px-4 py-3 font-mono text-xs leading-relaxed md:text-2xs pointer-coarse:text-[13px]!"
                    disabled={working}
                    maxLength={200_000}
                  />
                  {newRecruitBatch ? (
                    <RosterAppImport
                      key={text}
                      search={{ app: 'newrecruit', links: newRecruitBatch, formId: batchFormId }}
                      className="max-h-[35dvh] shrink-0 overflow-y-auto"
                      working={working}
                      onSearching={setFindingLists}
                      onReview={setPicked}
                      onImport={onImport || blocked ? undefined : (lists) => keepAll.mutate(lists)}
                    />
                  ) : null}
                </div>
              )}
            </div>

            {failure ? <Problem error={failure} className="whitespace-pre-line" /> : null}
            {String(failure).includes(UNSUPPORTED_ARMY_TEXT) ? (
              <p className="text-xs text-dim">
                Paste the whole export from your list builder.{' '}
                <Link
                  to="/docs/$docId"
                  params={{ docId: 'import-a-list' }}
                  className="text-info underline-offset-4 hover:underline"
                  onClick={() => setOpen(false)}
                >
                  See which exports work
                </Link>
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" disabled={working} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            {review ? (
              <>
                <Button
                  variant="outline"
                  disabled={working}
                  onClick={() => {
                    advanceOnboarding('roster-tools', 'tools-review', 'tools-input')
                    bring.reset()
                    keep.reset()
                    setPicked(null)
                  }}
                >
                  {picked ? 'Back to the lists' : fromCode ? 'Edit code' : 'Edit pasted text'}
                </Button>
                <Button disabled={working} onClick={() => accept(review)}>
                  {keep.isPending ? <LoaderCircle className="animate-spin" /> : matchedAll ? <Copy /> : <TriangleAlert />}
                  {onImport ? 'Open imported draft' : matchedAll ? 'Import roster' : 'Import anyway'}
                </Button>
              </>
            ) : mode === 'paste' && newRecruitBatch ? (
              <Button type="submit" form={batchFormId} disabled={working}>
                Find lists
              </Button>
            ) : mode === 'paste' ? (
              <Button
                disabled={!text.trim() || working}
                onClick={() => {
                  setRefusal(null)
                  bring.mutate({ file: text })
                }}
              >
                {working ? <LoaderCircle className="animate-spin" /> : <Copy />}
                Import pasted roster
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
