import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { readRosterAssessment, requestRosterAssessment } from '../../../server/functions/rosterAssessment'
import type { AssessmentSource } from '../../../contracts/rosterAssessment'
import { errorMessage } from '../../queryClient'
import { Problem } from '../../components/Problem'

export function RosterAssessment({ source, ready }: { source: AssessmentSource; ready: boolean }) {
  const client = useQueryClient()
  const queryKey = ['roster-assessment', source.source, source.id]
  const current = useQuery({
    queryKey,
    queryFn: async () => {
      const status = await readRosterAssessment({ data: source })
      if (!status || status.current) return status
      const previous = client.getQueryData<typeof status>(queryKey)
      return { ...status, review: previous?.review ?? null }
    },
    enabled: ready,
    staleTime: 0,
    gcTime: 60 * 60_000,
  })
  const generate = useMutation({
    mutationFn: () => requestRosterAssessment({ data: source }),
    onSuccess: (review) => client.setQueryData(queryKey, { review, current: false }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey })
    },
  })
  const data = current.data
  if (!data) return null
  const syncing = !ready || current.isFetching
  const stale = Boolean(data.review && (syncing || !data.current))
  return (
    <section aria-label="Roster assessment" className="grid gap-3 border-b border-edge pb-4">
      <h3 className="text-sm font-semibold text-bone">Roster assessment</h3>
      {stale ? <p className="text-xs text-dim">This assessment is from an earlier version of the list.</p> : null}
      {data.review ? <p className="whitespace-pre-line text-sm text-bone">{data.review}</p> : null}
      {generate.isError ? <Problem>{errorMessage(generate.error)}</Problem> : null}
      <div className="flex flex-wrap items-center gap-3">
        {!data.review || stale ? (
          <Button size="sm" variant="outline" disabled={syncing || generate.isPending} onClick={() => generate.mutate()}>
            {generate.isPending ? 'Assessing…' : data.review ? 'Update assessment' : 'Assess with AI'}
          </Button>
        ) : null}
        <Link to="/docs/$docId" params={{ docId: 'connect-an-assistant' }} className="text-sm text-info underline-offset-4 hover:underline">
          Use your own assistant
        </Link>
      </div>
      {!data.review ? <p className="text-xs text-dim">Cloudflare processes the units, loadouts and rules for this assessment.</p> : null}
    </section>
  )
}
