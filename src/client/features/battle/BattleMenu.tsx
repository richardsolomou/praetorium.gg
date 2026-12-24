import { useState } from 'react'
import { Bell, EllipsisVertical, Flag, History, Link, Pause, Play, Trash2 } from 'lucide-react'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { isPracticeSeat } from '../../../core/newBattle'
import { DropdownMenuCheckboxItem, DropdownMenuItem, MenuSection } from '../../components/Menu'

type Ending = 'finish-early' | 'concede' | 'delete'

type Props = {
  /** Whether the battle has begun: before that there is no clock to pause and nothing to end. */
  begun: boolean
  canDelete: boolean
  pending: boolean
  actionRemindersEnabled: boolean
  timerPaused: boolean
  players: readonly { id: string; name: string; isViewer: boolean; automated: boolean }[]
  /** Absent when the battle has no mission actions to remind anyone of. */
  onActionRemindersChange?: (enabled: boolean) => void
  /** Absent when no earlier phase can take a missed action. */
  onRecordMissed?: () => void
  /** The battle whose stream overlay link the menu copies, or null for one the service does not hold. */
  token: string | null
  /** Shared by the table, unlike the reminders, so it is a command rather than a preference. */
  onTimerPausedChange: (paused: boolean) => void
  onConcede: (playerId: string) => void
  onFinishEarly: () => void
  onDelete: () => void
}

/**
 * Personal battle preferences and the ways a battle stops.
 *
 * Grouped by what each part is for, so the rare options are findable rather than one
 * undifferentiated list. Endings sit last and take a confirmation, because none of
 * them is undone by pressing the same button again.
 */
export function BattleMenu({
  begun,
  canDelete,
  pending,
  actionRemindersEnabled,
  timerPaused,
  players,
  onActionRemindersChange,
  token,
  onRecordMissed,
  onTimerPausedChange,
  onConcede,
  onFinishEarly,
  onDelete,
}: Props) {
  const [confirming, setConfirming] = useState<Ending | null>(null)
  const [concedingPlayerId, setConcedingPlayerId] = useState<string | null>(null)
  const isPractice = players.some(isPracticeSeat)
  const eligiblePlayers = players.filter((player) => !isPracticeSeat(player))
  const selectedPlayer = eligiblePlayers.find((player) => player.id === concedingPlayerId)
  const playerLabel = (player: Props['players'][number]) => (player.isViewer ? `${player.name} (you)` : player.name)
  const endings = {
    'finish-early': {
      label: 'End practice battle',
      description: 'This ends the battle at the current score. Practice battles never count for records or standings.',
      act: onFinishEarly,
    },
    concede: {
      label: 'Concede battle',
      description: 'The selected player’s side loses and the battle ends for everyone.',
      act: () => selectedPlayer && onConcede(selectedPlayer.id),
    },
    delete: {
      label: 'Delete battle',
      description: 'This permanently deletes the battle, including its scores and history.',
      act: onDelete,
    },
  }
  const ending = confirming ? endings[confirming] : null

  return (
    <>
      <DropdownMenu>
        {/* Named rather than an icon alone: it sits beside Battle details, where the battle's own settings belong. */}
        <DropdownMenuTrigger
          render={
            <Button variant="outline" size="sm" aria-label="Battle options" disabled={pending} data-onboarding="battle-live-options" />
          }
        >
          <EllipsisVertical />
          Battle options
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {onRecordMissed ? (
            <MenuSection label="Battle record">
              <DropdownMenuItem onClick={onRecordMissed}>
                <History /> Record a missed action
              </DropdownMenuItem>
            </MenuSection>
          ) : null}
          {begun ? (
            <MenuSection label="Clock">
              <DropdownMenuItem onClick={() => onTimerPausedChange(!timerPaused)}>
                {timerPaused ? <Play /> : <Pause />}
                {timerPaused ? 'Resume timer' : 'Pause timer'}
              </DropdownMenuItem>
            </MenuSection>
          ) : null}
          {onActionRemindersChange ? (
            <MenuSection label="This device">
              <DropdownMenuCheckboxItem checked={actionRemindersEnabled} onCheckedChange={onActionRemindersChange}>
                <Bell /> Action reminders
              </DropdownMenuCheckboxItem>
            </MenuSection>
          ) : null}
          {token ? (
            <MenuSection label="Share">
              <DropdownMenuItem onClick={() => void copyOverlayLink(token)}>
                <Link /> Copy stream overlay link
              </DropdownMenuItem>
            </MenuSection>
          ) : null}
          {(begun && (isPractice || eligiblePlayers.length)) || canDelete ? (
            <MenuSection label={begun ? 'End battle' : 'Battle'}>
              {begun && isPractice ? (
                <DropdownMenuItem variant="destructive" onClick={() => setConfirming('finish-early')}>
                  <Flag /> {endings['finish-early'].label}
                </DropdownMenuItem>
              ) : null}
              {begun && eligiblePlayers.length ? (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    setConcedingPlayerId(eligiblePlayers.find((player) => player.isViewer)?.id ?? null)
                    setConfirming('concede')
                  }}
                >
                  <Flag /> {endings.concede.label}
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <DropdownMenuItem variant="destructive" onClick={() => setConfirming('delete')}>
                  <Trash2 /> {endings.delete.label}
                </DropdownMenuItem>
              ) : null}
            </MenuSection>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {ending ? (
        <ConfirmDialog
          title={`${ending.label}?`}
          description={ending.description}
          cancel={begun ? 'Keep playing' : 'Keep it'}
          confirm={ending.label}
          destructive
          disabled={pending || (confirming === 'concede' && !selectedPlayer)}
          onClose={() => setConfirming(null)}
          onConfirm={() => {
            ending.act()
            setConfirming(null)
          }}
        >
          {confirming === 'concede' ? (
            <div>
              <Label className="eyebrow" htmlFor="conceding-player">
                Who is conceding?
              </Label>
              <Select value={selectedPlayer?.id ?? null} onValueChange={setConcedingPlayerId}>
                <SelectTrigger id="conceding-player" className="mt-1.5 w-full">
                  <SelectValue>{selectedPlayer ? playerLabel(selectedPlayer) : 'Choose a player'}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {eligiblePlayers.map((player) => (
                    <SelectItem key={player.id} value={player.id} label={playerLabel(player)}>
                      {playerLabel(player)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </>
  )
}

async function copyOverlayLink(token: string) {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/battles/${token}/overlay`)
    toast.success('Stream overlay link copied')
    posthog.capture('battle_overlay_link_copied')
  } catch (error) {
    posthog.captureException(error, { operation: 'copy_overlay_link' })
    toast.error('Copy failed. Try again.')
  }
}
