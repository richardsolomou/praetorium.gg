import { useQuery } from '@tanstack/react-query'
import { Pencil, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { buttonClass } from '../../../components/buttonClass'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { fitsBattleSize, pointsBudgetOf } from '../../../../core/battle'
import { type BattleView } from '../../../../core/battleView'
import { errorMessage } from '../../../queryClient'
import { playerRostersQuery, rostersLentToMeQuery, savedRosterSummariesQuery, type QueryData } from '../../../queries'
import type { Side } from '../../../sides'
import { rosterWaivers, WaiverConfirmDialog } from '../../../components/FormatWaivers'
import type { RosterAttachment } from '../useCommand'
import { RosterChooser } from './RosterChooser'
import { useHistoryDialog } from '../../../useHistoryDialog'

type SavedRoster = QueryData<typeof savedRosterSummariesQuery>[number]
type Props = {
  view: BattleView
  sides: Side[]
  attachRoster: (command: RosterAttachment) => Promise<boolean>
  onChangeSize: () => void
  pending: boolean
  problem: string | null
}

/** Choosing the list for an army, opened from its card or its row on the checklist by `useHistoryDialog('choose-roster')`. */
export function ArmyChooser({ view, sides, attachRoster, onChangeSize, pending, problem }: Props) {
  /** The army the chooser is picking for, your own or one the table plays, by player id. */
  const [choosingId, , closeChooser] = useHistoryDialog('choose-roster')
  const choosing = sides.flatMap((side) => side.armies).find((army) => army.playerId === choosingId) ?? null
  /**
   * A chosen list that is not playing all of its format, held back for a confirmation.
   *
   * Attaching one is the moment it stops being the owner's own business: from here the
   * opponent is facing it, so the player who brings it says so on purpose.
   */
  const [confirming, setConfirming] = useState<SavedRoster | null>(null)
  /** A chosen list the library already prices over its limit, held back instead of sent for the server to refuse. */
  const [overLimit, setOverLimit] = useState<SavedRoster | null>(null)
  // Both answer the chooser, so Back past its history entry dismisses them with it.
  if (choosing === null && (confirming || overLimit)) {
    setConfirming(null)
    setOverLimit(null)
  }
  const rosterQuery = useQuery(savedRosterSummariesQuery())
  const saved = (rosterQuery.data ?? []).filter((roster) => !roster.archived)
  const lentQuery = useQuery(rostersLentToMeQuery())
  const team = view.settings.teamBattle
  // A size the rosters set is no filter, since any list may change it.
  const chooserLimit = view.settings.sizeFromRosters ? null : view.settings.limit
  const fits = (roster: { limit: number; waivedRules?: readonly string[] | null }) =>
    fitsBattleSize({ ...view.settings, limit: chooserLimit }, roster)
  const eligible = saved.filter(fits)
  const lent = (lentQuery.data ?? []).filter(({ summary }) => fits(summary))
  // A referee may field the player's own public lists for them, which the server checks again.
  const player = view.refereeing && choosing && !choosing.automated ? choosing.playerId : null
  const published = useQuery({ ...playerRostersQuery(player ?? ''), enabled: player !== null })
  const playerLists = player
    ? (published.data?.rosters ?? []).filter(fits).map((summary) => ({
        summary,
        points: published.data?.totals.find((total) => total.id === summary.id)?.points ?? null,
        problem: null,
      }))
    : []
  /** The list on its way in, which its own row says while the service prices it. */
  const [bringing, setBringing] = useState<string | null>(null)
  const attach = async (savedRoster: SavedRoster) => {
    if (!choosing) return
    setBringing(savedRoster.id)
    const attached = await attachRoster({ kind: 'attach-saved-roster', rosterId: savedRoster.id, playerId: choosing.playerId })
    setBringing(null)
    if (attached) closeChooser()
  }
  // The confirmation closes as it is answered, so a refused attach reports itself in
  // the chooser behind it rather than under a dialog that has nowhere to say it.
  const confirm = (chosen: SavedRoster) => {
    setConfirming(null)
    void attach(chosen)
  }
  return (
    <>
      <RosterChooser
        open={choosing !== null}
        onOpenChange={(open) => !open && closeChooser()}
        forArmy={choosing}
        rosters={eligible}
        lent={lent}
        playerLists={playerLists}
        savedCount={saved.length}
        requiredLimit={chooserLimit}
        orSmaller={team}
        selectedId={choosing?.rosterId ?? null}
        loading={rosterQuery.isPending}
        pending={pending}
        busyId={bringing}
        onChoose={(savedRoster, rosterProblem) => {
          if (rosterProblem === 'over-limit') setOverLimit(savedRoster)
          else if (rosterWaivers(savedRoster).length) setConfirming(savedRoster)
          else void attach(savedRoster)
        }}
        onChangeSize={onChangeSize}
        error={rosterQuery.error ? errorMessage(rosterQuery.error) : problem}
      />
      <WaiverConfirmDialog
        roster={confirming}
        noun="list"
        consequence="this army may be illegal. Everyone at this table sees what it waives."
        confirmLabel="Bring it anyway"
        pending={pending}
        onCancel={() => setConfirming(null)}
        onConfirm={confirm}
      />
      <AlertDialog open={overLimit !== null} onOpenChange={(open) => !open && setOverLimit(null)}>
        <AlertDialogContent className="border-destructive/50 sm:max-w-lg [&>*]:min-w-0">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <TriangleAlert className="size-5 shrink-0" aria-hidden />
              This list is over its points limit
            </AlertDialogTitle>
            <AlertDialogDescription>
              {overLimit ? `${overLimit.name || 'It'} costs more than its ${pointsBudgetOf(overLimit)}-point limit.` : null} Fix it before
              bringing it to a battle.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="sm:flex-wrap">
            {overLimit ? (
              <Link
                to="/rosters/$id"
                params={{ id: overLimit.id }}
                data-slot="button"
                className={buttonClass({ variant: 'outline', className: 'sm:mr-auto' })}
              >
                <Pencil /> Edit roster
              </Link>
            ) : null}
            <AlertDialogCancel>Choose another</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
