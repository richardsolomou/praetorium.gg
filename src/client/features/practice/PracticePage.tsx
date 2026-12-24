import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouter } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { type ReactNode, useEffect, useRef, useState } from 'react'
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
import { closeGuess, DRILL_ROUNDS } from './drill'
import { DrillResults } from './DrillResults'
import { DrillRound } from './DrillRound'
import { type Drill, openDrill } from './openDrill'

const CLOSE_RULE = 'A guess is close within 1 wound of the average, or within a fifth of it when the attack does more than 5.'

/** Estimating what one roster's attacks do to units from recent tournament lists, one attack at a time. */
export function PracticePage({ roster }: { roster?: string }) {
  return <main className="w-full">{roster ? <RosterDrill key={roster} rosterKey={roster} /> : <ChooseRoster />}</main>
}

/** The roster to practise with, where the address names none or one that can't be opened. Choosing one starts the drill. */
function ChooseRoster({ problem }: { problem?: ReactNode }) {
  const navigate = useNavigate({ from: '/simulator/practice' })
  const { saved } = useSimulatorRosters()
  const factions = useQuery(factionIndexQuery())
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
  return (
    <>
      <PageHeader
        title="Practice drills"
        introduction
        description="Estimate what your roster’s attacks do to units from recent tournament lists, then see the simulator’s figure."
      />
      <PageContent className="max-w-2xl space-y-4">
        {problem}
        <div>
          <p className="mb-1 text-xs text-dim">Your roster</p>
          <RosterPicker
            ariaLabel="Your roster"
            searchPlaceholder="Search rosters…"
            value=""
            loading={saved.isLoading}
            groups={[{ label: 'Your rosters', options: yours }]}
            searchListed={yours.length ? new Set(yours.map(({ id }) => id)) : NOTHING_LISTED}
            onValueChange={(key) => void navigate({ search: { roster: key }, replace: Boolean(problem) })}
          />
        </div>
        <p className="text-sm text-dim">
          Choose a roster to start. You get {DRILL_ROUNDS} attacks, shooting and melee. {CLOSE_RULE}
        </p>
      </PageContent>
    </>
  )
}

function RosterDrill({ rosterKey }: { rosterKey: string }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  // One drill for each visit, so Back returns to the attack or the results a link was followed from.
  const [visit] = useState(() => (router.history.location.state as { __TSR_key?: string }).__TSR_key)
  const drillKey = ['practice-drill', rosterKey, visit]
  const opened = useQuery({
    queryKey: drillKey,
    queryFn: () => openDrill(queryClient, rosterKey),
    staleTime: 'static',
    // A dropped connection reads the same as a roster that is gone, so it is asked for twice before the picker shows.
    retry: 1,
  })
  const [restarted, setRestarted] = useState(false)
  const drill = opened.data
  if (!drill && opened.isError)
    return (
      <ChooseRoster
        problem={
          <Problem>
            {errorMessage(opened.error)}{' '}
            <Button size="sm" variant="outline" onClick={() => void opened.refetch()}>
              Try again
            </Button>
          </Problem>
        }
      />
    )
  return (
    <>
      <PageHeader title="Practice drills" description={<span className="block min-h-[1lh] break-words">{drill?.name}</span>} />
      <PageContent className="max-w-2xl">
        {drill?.round === DRILL_ROUNDS ? (
          <DrillResults
            key={drill.id}
            answers={drill.answers}
            again={{
              start: () => {
                setRestarted(true)
                void opened.refetch()
              },
              pending: opened.isFetching,
              error: opened.error,
            }}
          />
        ) : (
          <DrillRun
            key={drill?.id}
            drill={drill}
            restarted={restarted}
            onChange={(change) => queryClient.setQueryData<Drill>(drillKey, (current) => current && { ...current, ...change })}
          />
        )}
      </PageContent>
    </>
  )
}

/** The attacks of a drill in turn, and the wait for its roster and each attack. */
function DrillRun({
  drill,
  restarted,
  onChange,
}: {
  drill: Drill | undefined
  /** Whether this drill follows another, whose button held the focus. */
  restarted: boolean
  onChange: (change: Partial<Pick<Drill, 'answers' | 'round'>>) => void
}) {
  const { answers, round } = drill ?? { answers: [], round: 0 }
  const answer = answers[round]
  const questionQuery = (at: number) => ({
    queryKey: ['practice-question', drill?.id, at],
    queryFn: ({ signal }: { signal: AbortSignal }) => drill!.next(signal),
    staleTime: 'static' as const,
    retry: false,
  })
  const asked = useQuery({ ...questionQuery(round), enabled: Boolean(drill) && !answer })
  const question = answer?.question ?? asked.data
  // The next attack is worked out while this one is being guessed, so pressing Next attack rarely waits.
  useQuery({ ...questionQuery(round + 1), enabled: Boolean(question) && round + 1 < DRILL_ROUNDS })
  const close = answers.filter(({ guess, question: { result } }) => closeGuess(guess, result.meanDamage)).length
  const top = useRef<HTMLDivElement>(null)
  const shown = useRef(round)
  useEffect(() => {
    if (shown.current === round) return
    shown.current = round
    // Past the page's name, so a phone fits the attack above the guess.
    top.current?.scrollIntoView()
  }, [round])
  return (
    <div className="space-y-4">
      <div ref={top} className="relative scroll-mt-header">
        <ProgressBar
          label="Attacks answered"
          value={answers.length}
          max={DRILL_ROUNDS}
          status={`Attack ${round + 1} of ${DRILL_ROUNDS}${answers.length ? ` · ${close} close` : ''}`}
        />
        <Link
          to="/simulator/practice"
          search={{}}
          className="absolute top-0 right-0 text-sm text-info underline after:absolute after:-inset-3"
        >
          Change roster
        </Link>
      </div>
      {question ? (
        <DrillRound
          key={question.id}
          question={question}
          guess={answer?.guess}
          last={round + 1 === DRILL_ROUNDS}
          keepFocus={restarted || round > 0}
          onGuess={(guess) => onChange({ answers: [...answers, { question, guess }] })}
          onNext={() => {
            if (round + 1 === DRILL_ROUNDS) {
              posthog.capture('practice_drill_finished', { rounds: DRILL_ROUNDS, close })
              window.scrollTo({ top: 0 })
            }
            onChange({ round: round + 1 })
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
        <PageState
          loading
          headingLevel={2}
          title={!drill ? 'Opening the roster' : round ? 'Finding the next attack' : 'Finding the first attack'}
          explanation={
            round ? 'Choosing a unit from a recent tournament list.' : `Guess how many wounds each target loses on average. ${CLOSE_RULE}`
          }
        />
      )}
    </div>
  )
}
