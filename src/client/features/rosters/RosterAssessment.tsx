import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { requestRosterAssessment } from '../../functions'
import { rosterAssessmentQuery } from '../../queries/rosters'
import { assessmentRequest, type AssessmentTarget, type RosterReview } from '../../../contracts/rosterAssessment'
import { errorMessage } from '../../queryClient'
import { Problem } from '../../components/Problem'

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
  const generate = useMutation({
    mutationFn: async () => requestRosterAssessment({ data: await assessmentRequest(source) }),
    onSuccess: (result) => {
      client.setQueryData(query.queryKey, result)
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
  useEffect(() => {
    if (!shouldStart || attempted.current) return
    attempted.current = true
    mutate()
  }, [mutate, shouldStart])

  return (
    <>
      <section aria-label="Roster assessment" className="grid gap-3">
        {stale ? <p className="text-xs text-dim">This assessment is from an earlier version of the list.</p> : null}
        <output className="sr-only">{generate.isSuccess && data?.current ? 'Assessment ready.' : null}</output>
        {current.isError ? <Problem>{errorMessage(current.error)}</Problem> : null}
        {generate.isError && !data?.waitingForSave ? <Problem>{errorMessage(generate.error)}</Problem> : null}
        {!ready || data?.waitingForSave ? (
          <output className="text-sm text-dim">
            Waiting for this roster version to finish saving. If it was edited elsewhere, reopen the roster to load the latest version.
          </output>
        ) : null}
        {disabled ? <p className="text-sm text-dim">Built-in AI assessment is turned off on this server.</p> : null}
        {data === null && ready ? (
          <p className="text-sm text-dim">
            {source.source === 'public'
              ? 'The server can’t assess this roster yet. Check that the roster has synced and its sharing is set to Public.'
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
          ) : needsAssessment && (generate.isError || generate.isSuccess) ? (
            <Button size="sm" variant="outline" onClick={() => mutate()}>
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
      {children(data?.review ?? null, syncing || shouldStart || generate.isPending)}
    </>
  )
}
