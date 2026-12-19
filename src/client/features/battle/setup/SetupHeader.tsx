import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { quickStartPractice } from '../../../functions'
import { meQuery } from '../../../queries'
import { errorMessage } from '../../../queryClient'
import { GuideHelp } from '../../onboarding/GuideHelp'
import { refreshTable } from './OpponentStep'

/** The page's title and what it is for this reader, above who is playing whom. */
export function SetupHeader({
  token,
  watching,
  draft,
  quickStart,
  children,
}: {
  token: string
  watching: boolean
  /** Still a draft, which waits for everyone to join with an army. */
  draft: boolean
  /** Offered on the viewer's own new draft, which they can skip setting up with the sample armies (`mayQuickStartPractice`). */
  quickStart?: QuickStart
  /** The face-off and what it says below the title. */
  children: ReactNode
}) {
  const { data: me } = useQuery(meQuery())
  return (
    <header className="relative space-y-5 pb-2">
      <div className="relative space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xl text-balance sm:text-3xl">
            {watching ? 'Battle setup' : 'Set up the battle'}
            {draft ? (
              <span className="rounded-sm border border-edge px-1.5 align-middle font-sans text-xs leading-5 font-normal text-dim">
                Draft
              </span>
            ) : null}
          </h1>
          {watching ? (
            me ? null : (
              <Link
                to="/sign-in"
                search={{ next: `/battles/${token}` }}
                rel="nofollow"
                className="shrink-0 text-xs text-info hover:text-bone"
              >
                Sign in to play
              </Link>
            )
          ) : (
            <GuideHelp task="battle" step="battle-setup-size">
              Battle setup guide
            </GuideHelp>
          )}
        </div>
        <p className="max-w-prose text-sm text-dim sm:text-base">
          {watching
            ? 'The players are still setting up. Their choices show here, and the battle opens on this page once they start.'
            : draft
              ? 'A draft until everyone has joined with an army. Your opponent joins from a link on their phone, and you can set it up before you meet. The rest takes a few minutes at the table.'
              : 'In the order the rules play it. Anyone at the table can answer for either side.'}
        </p>
        {quickStart ? <QuickStartPractice start={quickStart} /> : null}
      </div>
      {children}
    </header>
  )
}

type QuickStart = ReturnType<typeof useQuickStartPractice>

/**
 * Sets the draft up as a practice battle on the sample armies, begun at round 1. Setup counts it as a command in flight,
 * so the cards it records itself once both armies are in wait rather than race the server's own setup of them.
 */
export function useQuickStartPractice(token: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => quickStartPractice({ data: { token } }),
    onSuccess: () => refreshTable(queryClient, token),
    onError: (error) => toast.error(errorMessage(error)),
  })
}

/** One quiet way past setup for someone only looking around. */
function QuickStartPractice({ start }: { start: QuickStart }) {
  return (
    <p className="text-sm text-dim">
      Just looking around?{' '}
      <Button variant="link" className="h-auto p-0 text-info" disabled={start.isPending} onClick={() => start.mutate()}>
        Skip setup with sample armies
      </Button>{' '}
      · a practice battle, kept out of your records
    </p>
  )
}
