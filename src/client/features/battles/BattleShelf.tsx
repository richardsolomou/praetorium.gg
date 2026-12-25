import { Link } from '@tanstack/react-router'
import { EllipsisVertical, Eye, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Battle } from './battle'
import { BattleCard } from './BattleCard'
import { SectionHeading } from '../../components/SectionHeading'
import { createRowMenus } from '../../components/RowMenus'

const battleMenus = createRowMenus<{ battle: Battle; onDelete?: () => void }>(({ row: { battle, onDelete }, menu, Item }) => (
  <>
    {menu === 'context' ? (
      <Item render={<Link to="/battles/$token" params={{ token: battle.token }} />}>
        <Eye /> Open battle
      </Item>
    ) : null}
    {onDelete ? (
      <Item variant="destructive" onClick={onDelete}>
        <Trash2 /> Delete battle
      </Item>
    ) : null}
  </>
))

/**
 * `title` is optional because a shelf under its page's own heading would repeat it; `name` then still
 * identifies the shelf.
 */
export function BattleShelf({
  title,
  name = title,
  battles,
  viewerId,
  onDelete,
  label,
  lead = false,
  limit,
}: {
  title?: string
  name?: string
  battles: readonly Battle[]
  viewerId?: string
  onDelete?: (battle: Battle) => void
  label?: (battle: Battle) => string
  lead?: boolean
  /** How many of the battles to draw, for a page that draws its first cards before the rest; the heading still counts them all. */
  limit?: number
}) {
  if (!battles.length) return null
  return (
    <section data-battle-shelf={name ?? ''}>
      {title ? <SectionHeading title={title} count={battles.length} /> : null}
      <battleMenus.List render={<div className="card-stack" />}>
        {battles.slice(0, limit).map((battle) => {
          const canDelete = Boolean(viewerId && onDelete && battle.playerIds[0] === viewerId)
          const actions = { battle, onDelete: canDelete && onDelete ? () => onDelete(battle) : undefined }
          return (
            <battleMenus.Row
              key={battle.token}
              row={actions}
              render={<BattleCard battle={battle} viewerId={viewerId} label={label?.(battle)} lead={lead} />}
            >
              {canDelete ? (
                <battleMenus.Trigger
                  row={actions}
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="absolute right-[calc(--spacing(1)+var(--card-bleed,0px))] bottom-0.5 z-[3] size-7 opacity-60 group-hover:opacity-100"
                      aria-label={`Actions for ${battle.players.join(' versus ')}`}
                    />
                  }
                >
                  <EllipsisVertical />
                </battleMenus.Trigger>
              ) : undefined}
            </battleMenus.Row>
          )
        })}
      </battleMenus.List>
    </section>
  )
}
