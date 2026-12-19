import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { RotateCcw, Swords, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { buttonClass } from '../../components/buttonClass'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { FullPageState, PageLoading } from '../../components/PageState'
import { sampleBattle } from '../../functions'
import { keepInPage } from '../../storedValue'
import type { Command } from '../../../core/battle'
import { SAMPLE_BATTLE_TOKEN, SAMPLE_COMMAND_LIMIT } from '../../../contracts/battles'
import { sideName, sides } from '../../sides'
import { asSentence } from '../../text'
import { PaintedBattle } from './battleColours'
import { Scoreboard } from './Scoreboard'
import { Tracker } from './Tracker'
import { DOUBLE_TAP_MS, type SendCommand } from './useCommand'

type Answer = Awaited<ReturnType<typeof sampleBattle>>

/**
 * What the tracker remembers on this device about the sample battle, such as dismissed reminders and rounds already
 * summed up, stays in this page, so starting over or coming back starts the sample afresh.
 */
const forgetSample = keepInPage((key) => key.endsWith(`.${SAMPLE_BATTLE_TOKEN}`) || key.endsWith(`:${SAMPLE_BATTLE_TOKEN}`))

/**
 * The real tracker on a battle already under way, for anyone to try. The browser keeps the commands played and the
 * service folds them onto the sample's opening each time, storing nothing.
 */
export function BattleSample() {
  const opening = useQuery({
    queryKey: ['sample-battle'],
    queryFn: () => sampleBattle({ data: { commands: [] } }),
    staleTime: Infinity,
    gcTime: 0,
  })
  const [played, setPlayed] = useState<Answer | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [sending, setSending] = useState(0)
  // Held briefly after each answer, as the tracker holds its controls: the next screen puts a control under the same
  // finger, so a double tap would act twice.
  const [settling, setSettling] = useState(false)
  const settled = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(settled.current), [])
  // Each start over is a new tracker, so nothing it held on to carries into the fresh game.
  const [game, setGame] = useState(0)
  useEffect(() => forgetSample, [])
  // One press can send several commands, so they go one at a time, each onto the commands the sample took before it.
  const accepted = useRef<Command[]>([])
  const queue = useRef(Promise.resolve())
  // Moves on when a command fails or the game starts over: commands queued before then were meant for a battle that
  // didn't happen, as the tracker's own queue drops them.
  const basis = useRef(0)
  /** Queues the commands to play next, worked out from those the sample has taken by the time their turn comes. */
  const play = useCallback((commandsAfter: (taken: Command[]) => Command[], complete?: (appended: boolean) => void) => {
    const queuedOn = basis.current
    setSending((count) => count + 1)
    queue.current = queue.current.then(async () => {
      let appended = false
      const next = commandsAfter(accepted.current)
      if (queuedOn !== basis.current) {
        // Dropped with the command that failed ahead of it.
      } else if (next.length > SAMPLE_COMMAND_LIMIT) {
        setProblem('The sample battle can’t go any further. Start over to play it again.')
        basis.current += 1
      } else {
        try {
          const answer = await sampleBattle({ data: { commands: next } })
          if (queuedOn === basis.current) {
            setProblem(answer.refusal && asSentence(answer.refusal))
            setSettling(true)
            window.clearTimeout(settled.current)
            settled.current = window.setTimeout(() => setSettling(false), DOUBLE_TAP_MS)
            if (answer.refusal) basis.current += 1
            else {
              accepted.current = next
              setPlayed(answer)
              appended = true
            }
          }
        } catch {
          if (queuedOn === basis.current) {
            setProblem('The sample battle didn’t answer. Try again.')
            basis.current += 1
          }
        }
      }
      setSending((count) => count - 1)
      complete?.(appended)
    })
  }, [])
  const send: SendCommand = useCallback((command, options) => play((taken) => [...taken, command], options?.complete), [play])
  // A finished battle leaves the tracker, and its undo with it, so the end page takes back the last command itself.
  const undoLast = () => play((taken) => taken.slice(0, -1))
  const startOver = () => {
    forgetSample()
    accepted.current = []
    basis.current += 1
    setPlayed(null)
    setProblem(null)
    setGame((current) => current + 1)
    // Its clock counts from when the opening was read, so it is read again to start from now.
    void opening.refetch()
  }
  const finished = (played ?? opening.data)?.screen.view.status === 'finished'
  // Ending the battle takes away the tracker and the control that had focus, so focus moves to the end page.
  const endPage = useRef<HTMLElement>(null)
  useEffect(() => {
    if (finished) endPage.current?.focus()
  }, [finished])

  const answer = played ?? opening.data
  // Only when there is no game to show: a failed read after Start over leaves the opening already on screen playable.
  if (!answer && opening.isError)
    return (
      <FullPageState
        title="The sample battle isn’t available"
        explanation="It couldn’t be set up just now. Try again in a little while."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" className={buttonClass()} onClick={() => void opening.refetch()} disabled={opening.isFetching}>
              <RotateCcw /> Try again
            </button>
            <Link to="/battles" className={buttonClass({ variant: 'outline' })}>
              Back to battles
            </Link>
          </div>
        }
      />
    )
  if (!answer) return <PageLoading />
  const { screen, report } = answer
  return (
    <PaintedBattle players={screen.view.players}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 max-sm:px-3">
        <span className={`${OUTLINE_TAG} border-info/50 text-info`}>Sample</span>
        <span className="min-w-0 flex-1 text-sm text-dim">A battle already under way. Try anything: nothing here is saved.</span>
        {played ? (
          <button type="button" className={buttonClass({ variant: 'ghost', size: 'sm' })} onClick={startOver}>
            <RotateCcw /> Start over
          </button>
        ) : null}
        <Link to="/battles" className={buttonClass({ variant: 'outline', size: 'sm' })}>
          Done
        </Link>
      </div>
      {screen.view.status === 'finished' ? (
        <section ref={endPage} tabIndex={-1} aria-label="The end of the battle" className="outline-none">
          <div className="w-full px-3 pt-3 sm:px-6">
            <Scoreboard view={screen.view} clock={screen.clock} sides={sides(screen.view, screen.missions)} />
            {/* A phone's scoreboard gives its strip to the result and leaves the totals to side panels the end page doesn't have. */}
            <p className="mt-2 text-center text-sm font-semibold sm:hidden">
              {sides(screen.view, screen.missions)
                .map((side) => `${sideName(side)} ${side.total}`)
                .join(' · ')}
            </p>
            {problem ? (
              <p role="alert" className="mt-2 text-center text-sm text-destructive">
                {problem}
              </p>
            ) : null}
          </div>
          <FullPageState
            icon={Swords}
            title="That’s the end of the battle"
            explanation="Undo the last step to go back into it, start over to play it again, or head to Battles to track one of your own."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className={buttonClass({ variant: 'outline' })} onClick={undoLast} disabled={sending > 0 || settling}>
                  <Undo2 /> Undo the last step
                </button>
                <button type="button" className={buttonClass()} onClick={startOver}>
                  <RotateCcw /> Start over
                </button>
              </div>
            }
          />
        </section>
      ) : (
        <Tracker
          key={game}
          view={screen.view}
          clock={screen.clock}
          missions={screen.missions}
          send={send}
          pending={sending > 0 || settling}
          problem={problem}
          sampleReport={report}
        />
      )}
    </PaintedBattle>
  )
}
