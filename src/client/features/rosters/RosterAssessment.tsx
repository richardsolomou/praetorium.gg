import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { requestRosterAssessment } from '../../functions'
import { rosterAssessmentQuery } from '../../queries/rosters'
import type { AssessmentSource, RosterReview } from '../../../contracts/rosterAssessment'
import { errorMessage } from '../../queryClient'
import { Problem } from '../../components/Problem'

export function RosterAssessment({
  source,
  ready,
  children,
}: {
  source: AssessmentSource
  ready: boolean
  children: (review: RosterReview | null) => ReactNode
}) {
  const client = useQueryClient()
  const query = rosterAssessmentQuery(source, client, ready)
  const current = useQuery(query)
  const generate = useMutation({
    mutationFn: () => requestRosterAssessment({ data: source }),
    onSuccess: (result) => {
      client.setQueryData(query.queryKey, result)
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: query.queryKey })
    },
  })
  const data = current.data
  if (!data && !generate.isError && !current.isError && !current.isFetching) return children(null)
  const syncing = !ready || current.isFetching
  const stale = Boolean(data?.review && (!ready || !data.current || current.isError))
  return (
    <>
      <section aria-label="Roster assessment" className="grid gap-3 border-b border-edge pb-4">
        <h3 className="text-sm font-semibold text-bone">AI roster assessment</h3>
        {stale ? <p className="text-xs text-dim">This assessment is from an earlier version of the list.</p> : null}
        <output className="sr-only">{generate.isPending ? 'Assessing…' : generate.isSuccess ? 'Assessment ready.' : null}</output>
        {current.isFetching && data === undefined ? <output className="text-sm text-dim">Loading roster assessment…</output> : null}
        {current.isError ? <Problem>{errorMessage(current.error)}</Problem> : null}
        {generate.isError ? <Problem>{errorMessage(generate.error)}</Problem> : null}
        <div className="flex flex-wrap items-center gap-3">
          {data && (!data.current || stale) ? (
            <Button
              size="sm"
              variant="outline"
              disabled={syncing || generate.isPending || data.quotaSpent || current.isError}
              onClick={() => generate.mutate()}
            >
              {generate.isPending ? 'Assessing…' : data.review ? 'Update assessment' : 'Assess with AI'}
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
        {data?.quotaSpent && !data.current ? (
          <p className="text-xs text-dim">Today’s assessments have been used. You can try again tomorrow.</p>
        ) : null}
        <p className="text-xs text-dim">
          Cloudflare processes this roster’s units, loadouts, rules and simulation results when you request an assessment.
        </p>
      </section>
      {children(data?.review ?? null)}
    </>
  )
}
