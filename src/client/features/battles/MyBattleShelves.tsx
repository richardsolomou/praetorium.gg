import { useState, type ReactNode } from 'react'
import { SectionHeading } from '../../components/SectionHeading'
import type { Battle } from './battle'
import { BattleShelf } from './BattleShelf'
import { DeleteBattleDialog } from './DeleteBattle'
import { EndPracticeBattleDialog } from './EndPracticeBattle'

/** What a player may do to a battle from its card, and the dialogs that ask first. */
export function useBattleEndings() {
  const [ending, setEnding] = useState<Battle | null>(null)
  const [deleting, setDeleting] = useState<Battle | null>(null)
  return {
    endings: { onEnd: setEnding, onDelete: setDeleting },
    dialogs: (
      <>
        <EndPracticeBattleDialog battle={ending} onClose={() => setEnding(null)} />
        <DeleteBattleDialog battle={deleting} onClose={() => setDeleting(null)} />
      </>
    ),
  }
}

export function TitledShelf({
  title,
  battles,
  viewerId,
  onEnd,
  onDelete,
  limit,
  more,
}: {
  title: string
  battles: readonly Battle[]
  viewerId?: string
  onEnd?: (battle: Battle) => void
  onDelete?: (battle: Battle) => void
  limit?: number
  more?: ReactNode
}) {
  if (!battles.length) return null
  return (
    <div>
      <SectionHeading title={title} count={more ? undefined : battles.length} />
      <div className="phone-bleed">
        <BattleShelf name={title} battles={battles} viewerId={viewerId} onEnd={onEnd} onDelete={onDelete} limit={limit} />
      </div>
      {more ? <div className="mt-3">{more}</div> : null}
    </div>
  )
}
