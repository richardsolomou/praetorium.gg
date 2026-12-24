import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Swords } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AdminBattle, AdminDecision } from '../../../admin'
import { hintKey, type LeaderboardHint } from '../../../core/leaderboardCheck'
import { deleteBattleAsAdmin, rankBattleAsAdmin, reviewBattleAsAdmin } from '../../functions'
import { battleStage } from '../../battleStage'
import { useDateFormatting } from '../../dates'
import { refreshAdminQueries } from '../../queries'
import { countLabel } from '../../text'
import { SettingRow } from '../../components/SettingRow'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Problem } from '../../components/Problem'

const NO_HINTS: LeaderboardHint[] = []

/** One battle as administration sees it: who sat where, how far it got and what the leaderboard check says of it, with what can be done to it. */
export function AdminBattleRow({ battle, hints = NO_HINTS }: { battle: AdminBattle; hints?: LeaderboardHint[] }) {
  const queryClient = useQueryClient()
  const dates = useDateFormatting()
  const [confirming, setConfirming] = useState<'delete' | 'keep-off'>()
  const done = async () => {
    setConfirming(undefined)
    await refreshAdminQueries(queryClient)
  }
  const remove = useMutation({ mutationFn: () => deleteBattleAsAdmin({ data: { battle: battle.token } }), onSuccess: done })
  const rank = useMutation({
    mutationFn: (counts: boolean) => rankBattleAsAdmin({ data: { battle: battle.token, counts } }),
    onSuccess: done,
  })
  const review = useMutation({
    mutationFn: (reasons: string[]) => reviewBattleAsAdmin({ data: { battle: battle.token, reasons } }),
    onSuccess: done,
  })
  const stage = battleStage(battle.status)
  const sides = [...new Set(battle.players.map((player) => player.side))].map((side) =>
    battle.players
      .filter((player) => player.side === side)
      .map((player) => player.name)
      .join(' & '),
  )
  const title = sides.join(' vs ')
  return (
    <>
      <SettingRow
        icon={<Swords className={`size-4 ${stage.tint}`} aria-hidden />}
        title={
          <Link to="/battles/$token" params={{ token: battle.token }} className="hover:text-info">
            {title}
          </Link>
        }
        detail={
          <>
            {hints.map((hint) => (
              <span key={hintKey(hint)} className="block text-bone">
                {hintText(hint, battle)}
              </span>
            ))}
            <span className="block">
              {[
                battle.status === 'playing' ? `${stage.name} · round ${battle.round}` : stage.name,
                `started ${dates.date(battle.createdAt)}`,
                `last move ${dates.date(battle.lastActivity)}`,
              ].join(' · ')}
            </span>
            {battle.byHand ? (
              <span className="block">
                {battle.byHand === 'afterwards' ? 'Its score was entered afterwards' : 'Scored by hand'}, so it doesn’t count on the
                leaderboard
              </span>
            ) : null}
            {battle.judgedFine ? (
              <span className="block">
                {decisionText('Marked as looking fine', battle.judgedFine, dates.date)}
                {hints.length ? ', before a new reason' : ''}
              </span>
            ) : null}
            {battle.keptOff ? <span className="block">{keptOffText(battle.keptOff, dates.date)}</span> : null}
          </>
        }
        action={
          <span className="flex flex-wrap justify-end gap-1 max-sm:w-full max-sm:justify-start max-sm:pl-12">
            {battle.keptOff ? (
              <Button
                variant="outline"
                size="sm"
                disabled={rank.isPending}
                aria-label={`Put ${title} back on the leaderboard`}
                onClick={() => rank.mutate(true)}
              >
                {rank.isPending ? 'Putting back…' : 'Put back'}
              </Button>
            ) : battle.status === 'finished' ? (
              <Button
                variant="outline"
                size="sm"
                aria-label={`Keep ${title} off the leaderboard`}
                onClick={() => setConfirming('keep-off')}
              >
                Keep off
              </Button>
            ) : null}
            {hints.length ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={review.isPending}
                aria-label={`${title} looks fine`}
                onClick={() => review.mutate(hints.map(hintKey))}
              >
                {review.isPending ? 'Saving…' : 'Looks fine'}
              </Button>
            ) : battle.judgedFine ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={review.isPending}
                aria-label={`Check ${title} again`}
                onClick={() => review.mutate([])}
              >
                {review.isPending ? 'Saving…' : 'Check again'}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" className="text-dim hover:text-destructive" onClick={() => setConfirming('delete')}>
              Delete
            </Button>
          </span>
        }
      />
      {rank.error && !confirming ? <Problem error={rank.error} /> : null}
      {review.error ? <Problem error={review.error} /> : null}
      {confirming === 'delete' ? (
        <ConfirmDialog
          title="Delete battle?"
          description={`${title} goes for every player in it, with its score and everything that happened. This cannot be undone.`}
          cancel="Keep battle"
          confirm="Delete battle"
          pendingLabel="Deleting…"
          destructive
          pending={remove.isPending}
          error={remove.error}
          onClose={() => setConfirming(undefined)}
          onConfirm={() => remove.mutate()}
        />
      ) : null}
      {confirming === 'keep-off' ? (
        <ConfirmDialog
          title="Keep this battle off the leaderboard?"
          description={`${title} stops counting, and the ratings are worked out again without it. It stays in its players’ history, and its page says it doesn’t count, without a reason or your name. You can put it back.`}
          cancel="Leave it on"
          confirm="Keep off leaderboard"
          pendingLabel="Saving…"
          pending={rank.isPending}
          error={rank.error}
          onClose={() => {
            rank.reset()
            setConfirming(undefined)
          }}
          onConfirm={() => rank.mutate(false)}
        />
      ) : null}
    </>
  )
}

const decisionText = (what: string, { by, at }: AdminDecision, date: (at: number) => string) =>
  `${what} by ${by ?? 'a former administrator'} on ${date(at)}`

/** Who keeps something off the leaderboard and since when. */
export const keptOffText = (keptOff: AdminDecision, date: (at: number) => string) => decisionText('Kept off the leaderboard', keptOff, date)

function hintText(hint: LeaderboardHint, battle: AdminBattle) {
  const name = (id: string) => battle.players.find((player) => player.id === id)?.name ?? 'A former player'
  switch (hint.kind) {
    case 'hand-scored':
      return `One side had ${hint.points} points entered by hand before the mission cards were dealt.`
    case 'short-game':
      return hint.minutes ? `The whole game was over in ${countLabel(hint.minutes, 'minute')}.` : 'The whole game was over within a minute.'
    case 'one-sided':
      return `${name(hint.winnerId)} won all ${hint.battles} of their games against ${name(hint.loserId)}.`
    case 'quick-climb':
      return `${name(hint.playerId)} reached ${hint.rating} within ${countLabel(hint.days, 'day')} of joining, playing only ${countLabel(hint.opponents, 'other person', 'other people')}.`
  }
}
