import { Link } from '@tanstack/react-router'
import { EllipsisVertical, Eye, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Battle } from './battle'
import { BattleCard } from './BattleCard'
import { SectionHeading } from '../../components/SectionHeading'
import { createRowMenus } from '../../components/RowMenus'

/** A battle row's menus: the right-click menu opens or deletes it, and the overflow button only deletes it. */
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
 * One heading's worth of battles, a card each (`BattleCard`).
 *
 * `title` is optional because a shelf that is already the whole of a named tab, or sits
 * under its page's own heading, would only repeat that name over itself; `name` then
 * still identifies the shelf.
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
  /** What the battle was played for, leading its footer, where a page holds battles of more than one kind. */
  label?: (battle: Battle) => string
  /** Each battle as the larger plate a page leads with, with the way back into it. */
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
                      // In the footer's corner, beside what the battle was played at.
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
