import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight, EllipsisVertical, Eye, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { summarySides } from '../../battleSummary'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/Menu'
import { TimeAgo } from '../../components/TimeAgo'
import { myDraftsQuery } from '../../queries'
import { formatList } from '../../text'
import type { Battle } from './battle'

/** What a draft waits for, its own player's army first. A draft leaves this list once every place has an army. */
export function draftNeeds(draft: Battle, viewerId?: string) {
  if (!draft.armies[draft.playerIds.indexOf(viewerId ?? '')]) return 'Needs your army'
  if (new Set(draft.sides).size < 2) return 'Needs an opponent'
  return draft.armies.every(Boolean) ? 'Needs another player' : 'Needs their army'
}

/** Drafts stay out of every battle list, and New battle reuses an untouched one. */
export function useListedDrafts() {
  const { data: drafts } = useQuery(myDraftsQuery())
  return drafts?.filter((draft) => draft.players.length > 1 || draft.armies.some(Boolean)) ?? []
}

export function DraftList({
  drafts,
  viewerId,
  onDelete,
}: {
  drafts: readonly Battle[]
  viewerId?: string
  onDelete: (battle: Battle) => void
}) {
  if (!drafts.length) return null
  return (
    <div className="space-y-2">
      {drafts.map((draft) => (
        <DraftRow key={draft.token} draft={draft} viewerId={viewerId} onDelete={onDelete} />
      ))}
    </div>
  )
}

function DraftRow({ draft, viewerId, onDelete }: { draft: Battle; viewerId?: string; onDelete: (battle: Battle) => void }) {
  const sides = summarySides(draft).map((side) => formatList(side.armies.length ? side.armies : side.players))
  const canDelete = Boolean(viewerId && draft.playerIds[0] === viewerId)
  return (
    <ContextMenu>
      <ContextMenuTrigger render={<div className="group relative part transition-colors hover:border-runner-hi hover:bg-raised" />}>
        <Link
          to="/battles/$token"
          params={{ token: draft.token }}
          data-draft-resume
          className={`flex min-h-14 items-center gap-3 py-2.5 pl-4 ${canDelete ? 'pr-11' : 'pr-4'}`}
        >
          <span className="chip shrink-0 text-dim">Draft</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold">{draftNeeds(draft, viewerId)}</span>
            <span className="block truncate text-xs text-dim">
              {sides.join(' vs ')} · <TimeAgo at={draft.lastActivity} />
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-parchment" aria-hidden />
        </Link>
        {canDelete ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-1/2 right-2 size-7 -translate-y-1/2 opacity-60 group-hover:opacity-100"
                  aria-label={`Actions for your draft: ${sides.join(' vs ')}`}
                />
              }
            >
              <EllipsisVertical />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem opens variant="destructive" onClick={() => onDelete(draft)}>
                <Trash2 /> Delete battle
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem render={<Link to="/battles/$token" params={{ token: draft.token }} />}>
          <Eye /> Open battle
        </ContextMenuItem>
        {canDelete ? (
          <ContextMenuItem opens variant="destructive" onClick={() => onDelete(draft)}>
            <Trash2 /> Delete battle
          </ContextMenuItem>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>
  )
}
