import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { Problem } from '../../components/Problem'
import { ProgressBar } from '../../components/ProgressBar'
import { factionIndexQuery } from '../../queries'
import { errorMessage } from '../../queryClient'
import { rosterTitle } from '../rosters/RosterSummary'
import { NOTHING_LISTED, RosterPicker } from '../simulator/RosterPicker'
import { useSimulatorRosters } from '../simulator/rosterOwners'
import { loadRosterSource } from '../simulator/rosterSearch'
import { rosterSourceFromKey } from '../../../contracts/simulatorState'
import { closeGuess, DRILL_ROUNDS, type DrillAnswer, type DrillQuestion } from './drill'
import { drillQuestions } from './drillQuestions'
import { type DrillAgain, DrillResults } from './DrillResults'
import { DrillRound } from './DrillRound'

type Drill = { id: string; next: (signal: AbortSignal) => Promise<DrillQuestion> }

/** Estimating what one roster's attacks do to units from recent tournament lists, one attack at a time. */
export function PracticePage({ roster: rosterKey }: { roster?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate({ from: '/simulator/practice' })
  const { saved } = useSimulatorRosters()
  const factions = useQuery(factionIndexQuery())
  const [found, setFound] = useState<{ id: string; label: string; catalogueId?: string } | null>(null)
  const [drill, setDrill] = useState<Drill | null>(null)
  const yours = (saved.data ?? [])
    .filter((roster) => !roster.archived)
    .map((roster) => ({
      id: roster.id,
      label: rosterTitle(
        roster,
        factions.data?.factions.find((faction) => faction.id === roster.catalogueId),
      ),
      catalogueId: roster.catalogueId,
    }))
  const start = useMutation({
    mutationFn: async (key: string) => {
      const roster = await loadRosterSource(queryClient, rosterSourceFromKey(key))
      if (!roster) throw new Error('This roster is no longer available.')
      return drillQuestions(queryClient, roster, key)
    },
    onSuccess: (next) => {
      posthog.capture('practice_drill_started', { rounds: DRILL_ROUNDS })
      setDrill({ id: crypto.randomUUID(), next })
    },
  })
  const choose = (key: string) => void navigate({ search: { roster: key }, replace: true, resetScroll: false })

  return (
    <main className="w-full">
      <PageHeader
        title="Practice drills"
        introduction
        description="Estimate what your roster’s attacks do to units from recent tournament lists, then see the simulator’s figure."
      />
      <PageContent className="max-w-2xl">
        {drill ? (
          <DrillRun
            key={drill.id}
            drill={drill}
            again={{ start: () => rosterKey && start.mutate(rosterKey), pending: start.isPending, error: start.error }}
            onLeave={() => {
              start.reset()
              setDrill(null)
            }}
          />
        ) : (
          <div className="space-y-4">
            <div>
              <p className="mb-1 text-xs text-dim">Your roster</p>
              <RosterPicker
                ariaLabel="Your roster"
                searchPlaceholder="Search rosters…"
                value={rosterKey ?? ''}
                loading={saved.isLoading}
                groups={[
                  { label: 'Your rosters', options: yours },
                  { label: 'Opened rosters', options: found && !yours.some(({ id }) => id === found.id) ? [found] : [] },
                ]}
                searchListed={yours.length ? new Set(yours.map(({ id }) => id)) : NOTHING_LISTED}
                onFound={setFound}
                onValueChange={choose}
              />
            </div>
            <p className="text-sm text-dim">
              {DRILL_ROUNDS} attacks, shooting and melee. A guess counts as close within 1 wound of the average, or within a fifth of it
              when the attack does more than 5.
            </p>
            {start.isError ? <Problem>{errorMessage(start.error)}</Problem> : null}
            <Button
              className="h-11 w-full sm:h-9 sm:w-auto"
              disabled={!rosterKey || start.isPending}
              onClick={() => start.mutate(rosterKey!)}
            >
              {start.isPending ? 'Opening roster…' : 'Start'}
            </Button>
          </div>
        )}
      </PageContent>
    </main>
  )
}

function DrillRun({ drill, again, onLeave }: { drill: Drill; again: DrillAgain; onLeave: () => void }) {
  const [answers, setAnswers] = useState<DrillAnswer[]>([])
  const [round, setRound] = useState(0)
  const questionQuery = (at: number) =>
    queryOptions({
      queryKey: ['practice-question', drill.id, at],
      queryFn: ({ signal }) => drill.next(signal),
      staleTime: Infinity,
      retry: false,
    })
  const asked = useQuery({ ...questionQuery(round), enabled: round < DRILL_ROUNDS })
  // The next attack is worked out while this one is being guessed, so pressing Next attack rarely waits.
  useQuery({ ...questionQuery(round + 1), enabled: asked.isSuccess && round + 1 < DRILL_ROUNDS })
  const close = answers.filter(({ guess, question: { result } }) => closeGuess(guess, result.meanDamage)).length
  if (round === DRILL_ROUNDS) return <DrillResults answers={answers} close={close} again={again} onLeave={onLeave} />
  const question = asked.data
  return (
    <div className="space-y-4">
      <ProgressBar
        label="Attacks answered"
        value={answers.length}
        max={DRILL_ROUNDS}
        status={`Attack ${round + 1} of ${DRILL_ROUNDS}${answers.length ? ` · ${close} close` : ''}`}
      />
      {question ? (
        <DrillRound
          key={round}
          question={question}
          guess={answers[round]?.guess}
          last={round + 1 === DRILL_ROUNDS}
          onGuess={(guess) => setAnswers((current) => [...current, { question, guess }])}
          onNext={() => {
            if (round + 1 === DRILL_ROUNDS) posthog.capture('practice_drill_finished', { rounds: DRILL_ROUNDS, close })
            setRound(round + 1)
            window.scrollTo({ top: 0 })
          }}
        />
      ) : asked.isError ? (
        <Problem>
          {errorMessage(asked.error)}{' '}
          <Button size="sm" variant="outline" onClick={() => void asked.refetch()}>
            Try again
          </Button>
        </Problem>
      ) : (
        <PageState loading headingLevel={2} title="Finding an attack" explanation="Choosing a unit from a recent tournament list." />
      )}
    </div>
  )
}
