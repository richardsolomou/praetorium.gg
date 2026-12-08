import { type QueryKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ImportSource } from '../../../core/importSources'
import { DialogBody, DialogFooter } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { ProgressBar } from '../../components/ProgressBar'
import { battlesKey, playerProfileKey } from '../../queries/queryKeys'
import { countLabel, formatList } from '../../text'
import { useCopyText } from '../../useCopyText'

type Counts = { imported: number; joined: number; alreadyImported: number; unfinished: number; skipped: number }

/** What a tracker's import answers: a refusal, or its games streaming in with the totals to follow. */
export type TrackerImportStart<Details> =
  | { outcome: 'not-found' | 'unverified' }
  | { outcome: 'imported'; outcomes: readonly Promise<unknown>[]; counts: Promise<Counts>; details: Details }

/** What differs between the trackers games come in from; the rest of an import runs the same for each. */
export type TrackerImportProps<Linked, Details> = {
  source: ImportSource
  picker: ReactNode
  onBusy: (busy: boolean) => void
  onDone: () => void
  /** The account this player already linked on the tracker, if any. */
  account: { key: QueryKey; read: () => Promise<Linked | null>; notice: (linked: Linked) => ReactNode; switchLabel?: string }
  /** What names the account to prove. */
  field: {
    id: string
    label: string
    maxLength: number
    valid: (value: string) => boolean
    type?: 'url'
    placeholder?: string
    hint?: ReactNode
    /** What to say under a value `valid` refuses. */
    invalidMessage?: string
  }
  /** The code the account shows to prove it is this player's, and where on the tracker it goes. */
  proof: { code: (value: string) => Promise<{ code: string }>; steps: ReactNode; notice?: ReactNode }
  refusals: { unverified: ReactNode; notFound: (value: string) => ReactNode }
  progress: { label: string; noun: string; finding: string }
  /** Imports from the account `value` names, or from the linked one when null. */
  start: (value: string | null) => Promise<TrackerImportStart<Details>>
  /** What the finished import adds to its telemetry beyond the counts. */
  telemetry?: (details: Details) => Record<string, boolean | number>
  /** What the result says of this tracker's import after the counts. */
  resultNotes: (details: Details) => ReactNode
}

/**
 * Imports a player's finished games from another tracker. The first import links the tracker's
 * account once its profile shows a code; every later one is a single press.
 */
export function TrackerImport<Linked, Details>({
  source,
  picker,
  onBusy,
  onDone,
  account,
  field,
  proof,
  refusals,
  progress: wording,
  start,
  telemetry,
  resultNotes,
}: TrackerImportProps<Linked, Details>) {
  const [value, setValue] = useState('')
  /** Whether the player left the field or submitted it, so a link half typed is never called wrong. */
  const [touched, setTouched] = useState(false)
  const [switching, setSwitching] = useState(false)
  const queryClient = useQueryClient()
  const linkedAccount = useQuery({ queryKey: account.key, queryFn: () => account.read() })
  const linked = switching ? null : (linkedAccount.data ?? null)
  const valid = field.valid(value)
  const invalid = touched && value.trim().length > 0 && !valid && field.invalidMessage !== undefined
  const describedBy = [invalid ? `${field.id}-error` : null, field.hint ? `${field.id}-hint` : null].filter(Boolean).join(' ') || undefined
  const { copy, copied, problem: copyProblem, reset: resetCopy } = useCopyText()
  const code = useMutation({
    mutationFn: () => proof.code(value.trim()),
    onSuccess: () => posthog.capture('battle_import_code_shown', { source }),
  })
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const run = useMutation({
    onMutate: () => posthog.capture('battle_import_started', { source, linked: Boolean(linked) }),
    onError: () => posthog.capture('battle_import_failed', { source, reason: 'request' }),
    mutationFn: async () => {
      setProgress(null)
      const result = await start(linked ? null : value.trim())
      if (result.outcome !== 'imported') return result
      const total = result.outcomes.length
      let done = 0
      setProgress({ done, total })
      for (const outcome of result.outcomes)
        void outcome.then(
          () => setProgress({ done: ++done, total }),
          () => {},
        )
      return { outcome: result.outcome, details: result.details, counts: await result.counts }
    },
    onSuccess: async (result) => {
      if (result.outcome !== 'imported') return posthog.capture('battle_import_failed', { source, reason: result.outcome })
      const { counts } = result
      posthog.capture('battles_imported', {
        source,
        imported: counts.imported,
        joined: counts.joined,
        already_imported: counts.alreadyImported,
        unfinished: counts.unfinished,
        skipped: counts.skipped,
        ...telemetry?.(result.details),
      })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: account.key }),
        queryClient.invalidateQueries({ queryKey: battlesKey() }),
        queryClient.invalidateQueries({ queryKey: playerProfileKey() }),
      ])
    },
  })
  // A code on its way is bound to this account and tracker, so neither changes until it arrives.
  useEffect(() => onBusy(code.isPending || run.isPending), [code.isPending, run.isPending, onBusy])
  const imported = run.data?.outcome === 'imported' ? run.data : null

  return (
    <>
      {imported ? (
        <ImportResult counts={imported.counts}>{resultNotes(imported.details)}</ImportResult>
      ) : (
        <DialogBody>
          {picker}
          {linkedAccount.isLoadingError ? (
            // Without knowing whether an account is linked, asking to prove one could link a second. A
            // refetch failing later keeps the answer already read, and with it any code on screen.
            <>
              <Problem error={linkedAccount.error} />
              <Button
                variant="outline"
                className="self-start"
                disabled={linkedAccount.isFetching}
                onClick={() => void linkedAccount.refetch()}
              >
                {linkedAccount.isFetching ? 'Retrying…' : 'Retry'}
              </Button>
            </>
          ) : linked ? (
            <>
              {account.notice(linked)}
              {run.error ? <Problem error={run.error} /> : null}
              {account.switchLabel ? (
                <Button
                  variant="link"
                  className="h-auto self-start p-0"
                  disabled={run.isPending}
                  onClick={() => {
                    setSwitching(true)
                    setTouched(false)
                  }}
                >
                  {account.switchLabel}
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <form
                className="space-y-1"
                onSubmit={(event) => {
                  event.preventDefault()
                  setTouched(true)
                  if (valid && !code.isPending && !run.isPending) code.mutate()
                }}
              >
                <Label htmlFor={field.id}>{field.label}</Label>
                <div className="flex gap-2">
                  <Input
                    id={field.id}
                    type={field.type}
                    inputMode={field.type}
                    value={value}
                    maxLength={field.maxLength}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={field.placeholder}
                    className="h-11"
                    aria-invalid={invalid || undefined}
                    aria-describedby={describedBy}
                    // Editing starts the proof afresh, which must never drop an import still running or
                    // leave a code request in flight for the link it replaced.
                    disabled={code.isPending || run.isPending}
                    onBlur={() => setTouched(true)}
                    onChange={(event) => {
                      setValue(event.target.value)
                      if (!event.target.value) setTouched(false)
                      code.reset()
                      run.reset()
                      resetCopy()
                    }}
                  />
                  {code.data ? null : (
                    <Button type="submit" className="h-11" disabled={!valid || code.isPending || run.isPending}>
                      {code.isPending ? 'Checking…' : 'Next'}
                    </Button>
                  )}
                </div>
                {invalid ? (
                  <p id={`${field.id}-error`} className="text-xs text-destructive" role="alert">
                    {field.invalidMessage}
                  </p>
                ) : null}
                {field.hint ? (
                  <p id={`${field.id}-hint`} className="text-xs text-dim">
                    {field.hint}
                  </p>
                ) : null}
              </form>
              {code.error ? <Problem error={code.error} /> : null}
              {code.data ? (
                <div className="space-y-3">
                  <p className="text-sm">{proof.steps}</p>
                  <div className="flex items-center gap-2 rounded-lg border border-edge bg-sunken p-3">
                    <code className="min-w-0 flex-1 truncate font-mono text-base">{code.data.code}</code>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void copy(code.data.code, { failure: 'Copy failed. Select the code instead.', operation: `${source}_code_copy` })
                      }
                    >
                      <Copy /> {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  {copyProblem ? <Problem>{copyProblem}</Problem> : null}
                  <p className="text-xs text-dim">You can remove it once your games are here.</p>
                  {proof.notice ? <p className="text-sm">{proof.notice}</p> : null}
                  {run.data?.outcome === 'unverified' ? (
                    <Problem>{refusals.unverified}</Problem>
                  ) : run.data?.outcome === 'not-found' ? (
                    <Problem>{refusals.notFound(value.trim())}</Problem>
                  ) : run.error ? (
                    <Problem error={run.error} />
                  ) : null}
                </div>
              ) : null}
            </>
          )}
          {run.isPending ? (
            <ProgressBar
              label={wording.label}
              value={progress?.done}
              max={progress?.total}
              status={progress?.total ? `Read ${progress.done} of ${countLabel(progress.total, wording.noun)}…` : wording.finding}
            />
          ) : null}
        </DialogBody>
      )}
      <DialogFooter>
        {imported ? (
          <Button onClick={onDone}>Done</Button>
        ) : (
          <Button
            disabled={(!linked && !code.data) || linkedAccount.isPending || linkedAccount.isLoadingError || run.isPending}
            onClick={() => run.mutate()}
          >
            {run.isPending ? 'Importing…' : 'Import battles'}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

/** What an import added and what it left out, then what the tracker's own import says. */
function ImportResult({ counts, children }: { counts: Counts; children: ReactNode }) {
  const added = counts.imported + counts.joined
  const notes = [
    counts.alreadyImported ? `${countLabel(counts.alreadyImported, 'game')} already here` : null,
    counts.unfinished ? countLabel(counts.unfinished, 'unfinished game') : null,
    counts.skipped ? `${countLabel(counts.skipped, 'game')} that couldn’t be read` : null,
  ].filter((note) => note !== null)
  return (
    <DialogBody>
      <output className="block text-lg font-bold">{added ? `Added ${countLabel(added, 'battle')}.` : 'No new battles to add.'}</output>
      {counts.joined ? (
        <p className="text-sm">
          {countLabel(counts.joined, 'battle')} an opponent had already brought in now {counts.joined === 1 ? 'has' : 'have'} you in your
          seat.
        </p>
      ) : null}
      {notes.length ? <p className="text-sm text-dim">Left out: {formatList(notes)}.</p> : null}
      {children}
    </DialogBody>
  )
}
