import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { parseBcpProfileUrl } from '../../../core/bcpBattle'
import { DialogBody, DialogFooter } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { ProgressBar } from '../../components/ProgressBar'
import { bcpAccount, bcpImportCode, importBcpBattles } from '../../functions'
import { battlesKey, bcpAccountKey, playerProfileKey } from '../../queries/queryKeys'
import { countLabel, formatList } from '../../text'
import { useCopyText } from '../../useCopyText'

type Imported = { accountName: string; truncated: boolean } & Awaited<
  Extract<Awaited<ReturnType<typeof importBcpBattles>>, { outcome: 'imported' }>['counts']
>

/**
 * Imports a player's finished 40k tournament games from Best Coast Pairings. The first import
 * links the BCP account once its bio shows a code; every later one is a single press.
 */
export function BcpImport({ picker, onBusy, onDone }: { picker: ReactNode; onBusy: (busy: boolean) => void; onDone: () => void }) {
  const [profileUrl, setProfileUrl] = useState('')
  const queryClient = useQueryClient()
  const account = useQuery({ queryKey: bcpAccountKey(), queryFn: () => bcpAccount() })
  const linked = account.data ?? null
  const valid = parseBcpProfileUrl(profileUrl) !== null
  const { copy, copied, problem: copyProblem, reset: resetCopy } = useCopyText()
  const code = useMutation({
    mutationFn: () => bcpImportCode({ data: { profileUrl: profileUrl.trim() } }),
    onSuccess: () => posthog.capture('battle_import_code_shown', { source: 'bcp' }),
  })
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const run = useMutation({
    onMutate: () => posthog.capture('battle_import_started', { source: 'bcp', linked: Boolean(linked) }),
    onError: () => posthog.capture('battle_import_failed', { source: 'bcp', reason: 'request' }),
    mutationFn: async () => {
      setProgress(null)
      const result = await importBcpBattles({ data: linked ? {} : { profileUrl: profileUrl.trim() } })
      if (result.outcome !== 'imported') return result
      const total = result.outcomes.length
      let done = 0
      setProgress({ done, total })
      for (const outcome of result.outcomes)
        void outcome.then(
          () => setProgress({ done: ++done, total }),
          () => {},
        )
      return { outcome: result.outcome, accountName: result.accountName, truncated: result.truncated, ...(await result.counts) }
    },
    onSuccess: async (result) => {
      if (result.outcome !== 'imported') return posthog.capture('battle_import_failed', { source: 'bcp', reason: result.outcome })
      posthog.capture('battles_imported', {
        source: 'bcp',
        imported: result.imported,
        joined: result.joined,
        already_imported: result.alreadyImported,
        unfinished: result.unfinished,
        skipped: result.skipped,
        truncated: result.truncated,
      })
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: bcpAccountKey() }),
        queryClient.invalidateQueries({ queryKey: battlesKey() }),
        queryClient.invalidateQueries({ queryKey: playerProfileKey() }),
      ])
    },
  })
  useEffect(() => onBusy(run.isPending), [run.isPending, onBusy])
  const restart = () => {
    code.reset()
    run.reset()
    resetCopy()
  }
  const imported = run.data?.outcome === 'imported' ? run.data : null

  return (
    <>
      {imported ? (
        <ImportResult result={imported} />
      ) : (
        <DialogBody>
          {picker}
          {linked ? (
            <>
              <p className="text-sm">
                Your Best Coast Pairings account is <strong>{linked.name}</strong>. Importing again brings in 40k tournament games you
                finished there since.
              </p>
              {run.error ? <Problem error={run.error} /> : null}
            </>
          ) : (
            <>
              <form
                className="space-y-1"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (valid) code.mutate()
                }}
              >
                <Label htmlFor="bcp-profile-url">Best Coast Pairings profile link</Label>
                <div className="flex gap-2">
                  <Input
                    id="bcp-profile-url"
                    type="url"
                    inputMode="url"
                    value={profileUrl}
                    maxLength={300}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder="https://www.bestcoastpairings.com/user/…"
                    className="h-11"
                    onChange={(event) => {
                      setProfileUrl(event.target.value)
                      restart()
                    }}
                  />
                  {code.data ? null : (
                    <Button type="submit" className="h-11" disabled={!valid || code.isPending}>
                      {code.isPending ? 'Checking…' : 'Next'}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-dim">Open your profile on Best Coast Pairings and copy the link from the address bar.</p>
              </form>
              {code.error ? <Problem error={code.error} /> : null}
              {code.data ? (
                <div className="space-y-3">
                  <p className="text-sm">
                    To show the Best Coast Pairings account is yours, add this code to your profile bio there: open your profile, edit it,
                    paste the code into <strong>Bio</strong> and save.
                  </p>
                  <div className="flex items-center gap-2 rounded-lg border border-edge bg-sunken p-3">
                    <code className="min-w-0 flex-1 truncate font-mono text-base">{code.data.code}</code>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void copy(code.data.code, { failure: 'Copy failed. Select the code instead.', operation: 'bcp_code_copy' })
                      }
                    >
                      <Copy /> {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  {copyProblem ? <Problem>{copyProblem}</Problem> : null}
                  <p className="text-xs text-dim">You can remove it once your games are here.</p>
                  <p className="text-sm">
                    Imported games are public, like any battle: they show both factions, the final scores and the date. An opponent who
                    hasn’t linked their account shows as “BCP opponent”.
                  </p>
                  {run.data?.outcome === 'unverified' ? (
                    <Problem>Your Best Coast Pairings bio doesn’t show the code yet. Save it there, then try again.</Problem>
                  ) : run.data?.outcome === 'not-found' ? (
                    <Problem>Best Coast Pairings has no profile at that link.</Problem>
                  ) : run.error ? (
                    <Problem error={run.error} />
                  ) : null}
                </div>
              ) : null}
            </>
          )}
          {run.isPending ? (
            <ProgressBar
              label="Games read"
              value={progress?.done}
              max={progress?.total}
              status={progress?.total ? `Read ${progress.done} of ${countLabel(progress.total, 'game')}…` : 'Finding your games…'}
            />
          ) : null}
        </DialogBody>
      )}
      <DialogFooter>
        {imported ? (
          <Button onClick={onDone}>Done</Button>
        ) : (
          <Button disabled={(!linked && !code.data) || account.isPending || run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? 'Importing…' : 'Import battles'}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}

function ImportResult({ result }: { result: Imported }) {
  const added = result.imported + result.joined
  const notes = [
    result.alreadyImported ? `${countLabel(result.alreadyImported, 'game')} already here` : null,
    result.unfinished ? countLabel(result.unfinished, 'unfinished game') : null,
    result.skipped ? `${countLabel(result.skipped, 'game')} that couldn’t be read` : null,
  ].filter((note) => note !== null)
  return (
    <DialogBody>
      <output className="block text-lg font-bold">{added ? `Added ${countLabel(added, 'battle')}.` : 'No new battles to add.'}</output>
      {result.joined ? (
        <p className="text-sm">
          {countLabel(result.joined, 'battle')} an opponent had already brought in now {result.joined === 1 ? 'has' : 'have'} you in your
          seat.
        </p>
      ) : null}
      {notes.length ? <p className="text-sm text-dim">Left out: {formatList(notes)}.</p> : null}
      {result.truncated ? (
        <p className="text-sm">This import reached its limit for one run, so it brought in your newest events and left older ones out.</p>
      ) : null}
      <p className="text-sm text-dim">
        Your Best Coast Pairings account {result.accountName} is linked, so games anyone brings in with you in them put you in your seat.
        You can remove the code from your bio.
      </p>
    </DialogBody>
  )
}
