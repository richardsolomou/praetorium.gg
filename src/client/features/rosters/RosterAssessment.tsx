import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { LoaderCircle } from 'lucide-react'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { requestRosterAssessment } from '../../functions'
import { rosterAssessmentQuery } from '../../queries/rosters'
import {
  ROSTER_TOO_LARGE,
  assessmentRequest,
  rosterAssessmentContents,
  type AssessmentTarget,
  type RosterReview,
} from '../../../contracts/rosterAssessment'
import { errorMessage } from '../../queryClient'
import { isFetchNetworkFailure } from '../../networkErrors'
import { Problem } from '../../components/Problem'

const SAVING = 'Waiting for this roster version to finish saving. If it was edited elsewhere, reopen the roster to load the latest version.'

export function RosterAssessment({
  source,
  ready,
  children,
}: {
  source: AssessmentTarget
  ready: boolean
  children: (review: RosterReview | null, waiting: boolean) => ReactNode
}) {
  const client = useQueryClient()
  const query = rosterAssessmentQuery(source, client, ready)
  const current = useQuery(query)
  const roster = source.source === 'public' ? source.roster : null
  // The assessed facts each request was made for, so a refusal of one version never holds back the next.
  const version = useMemo(() => (roster ? rosterAssessmentContents(roster) : source.id), [roster, source.id])
  const generate = useMutation({
    mutationFn: async (_version: string) => requestRosterAssessment({ data: await assessmentRequest(source) }),
    onSuccess: (result) => {
      client.setQueryData(query.queryKey, result)
      posthog.capture('roster_assessment_finished', { source: source.source, outcome: result.current ? 'ready' : 'outdated' })
    },
    onError: () => {
      posthog.capture('roster_assessment_finished', { source: source.source, outcome: 'failed' })
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: query.queryKey })
    },
  })
  const data = current.data
  const disabled = Boolean(data && 'disabled' in data && data.disabled)
  const syncing = !ready || current.isFetching
  const stale = Boolean(data?.review && (!ready || !data.current || current.isError))
  const { mutate, isIdle } = generate
  const attempted = useRef(false)
  const needsAssessment = Boolean(
    data && !disabled && !data.current && !data.waitingForSave && !data.quotaSpent && !syncing && !current.isError,
  )
  const shouldStart = needsAssessment && isIdle
  // A request from an earlier opening of the dialog can land first, so current grades end the wait.
  const grading = shouldStart || (generate.isPending && !data?.current)
  // The same roster version is always too large, so asking again can't help until the roster changes.
  const retryable = generate.error?.message !== ROSTER_TOO_LARGE || generate.variables !== version
  useEffect(() => {
    if (!shouldStart || attempted.current) return
    attempted.current = true
    mutate(version)
  }, [mutate, shouldStart, version])

  return (
    <>
      <section aria-label="Roster assessment" className="grid gap-3">
        {grading ? (
          <AssessmentStatus
            detail={
              data?.review
                ? 'The AI usually takes under a minute. Until it finishes, the grades below are from an earlier version of the list.'
                : 'The AI usually takes under a minute. Your grades will appear here when it finishes.'
            }
          >
            {data?.review ? 'Updating the grades for your latest changes…' : 'Grading this roster…'}
          </AssessmentStatus>
        ) : ready && current.isFetching && !generate.isSuccess ? (
          // Only the check this dialog opened with, or one asked for; not the refresh after its own assessment.
          <AssessmentStatus>Checking for saved grades…</AssessmentStatus>
        ) : stale ? (
          <p className="text-xs text-dim">This assessment is from an earlier version of the list.</p>
        ) : null}
        <output className="sr-only">{generate.isSuccess && data?.current ? 'Assessment ready.' : null}</output>
        {current.isError ? <Problem>{errorMessage(current.error)}</Problem> : null}
        {/* A dropped request can still finish on the server, so current grades answer it; a server's own failure stays shown. */}
        {generate.isError && !(data?.current && isFetchNetworkFailure(generate.error)) && !data?.waitingForSave ? (
          <Problem>{errorMessage(generate.error)}</Problem>
        ) : null}
        {/* Only a save still running on this device gets the spinner; a version saved elsewhere waits for a reopen. */}
        {!ready ? (
          <AssessmentStatus>{SAVING}</AssessmentStatus>
        ) : data?.waitingForSave ? (
          <output className="text-sm text-dim">{SAVING}</output>
        ) : null}
        {disabled ? <p className="text-sm text-dim">Built-in AI assessment is turned off on this server.</p> : null}
        {data === null && ready ? (
          <p className="text-sm text-dim">
            {source.source === 'public'
              ? 'The server can’t assess this roster yet. Check that the roster has synced and its sharing is set to Public or Unlisted.'
              : 'AI assessment is unavailable for this tournament example.'}
          </p>
        ) : null}
        {data?.quotaSpent && !data.current ? (
          <p className="text-sm text-dim">Today’s assessment limit has been reached. You can try again tomorrow.</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          {data?.waitingForSave || current.isError || (data === null && source.source === 'public') ? (
            <Button size="sm" variant="outline" disabled={syncing} onClick={() => void current.refetch()}>
              Check again
            </Button>
          ) : needsAssessment && retryable && (generate.isError || generate.isSuccess) ? (
            <Button size="sm" variant="outline" onClick={() => mutate(version)}>
              {generate.isError ? 'Try again' : 'Update assessment'}
            </Button>
          ) : null}
          <Link
            to="/docs/$docId"
            params={{ docId: 'connect-an-assistant' }}
            className="text-sm text-info underline-offset-4 hover:underline"
          >
            Use your own assistant
          </Link>
        </div>
      </section>
      {children(data?.review ?? null, syncing || grading)}
    </>
  )
}

/** What the dialog is doing while the grades below it are missing or out of date. */
export function AssessmentStatus({ children, detail }: { children: ReactNode; detail?: string }) {
  return (
    <output className="flex items-start gap-2 text-sm">
      <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-info motion-safe:animate-spin" />
      <span className="grid gap-0.5">
        <span className="text-bone">{children}</span>
        {detail ? <span className="text-dim">{detail}</span> : null}
      </span>
    </output>
  )
}
