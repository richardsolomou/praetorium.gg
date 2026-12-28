import { Link } from '@tanstack/react-router'
import {
  Archive,
  ArchiveRestore,
  Download,
  Copy,
  EllipsisVertical,
  HandHelping,
  ListChecks,
  Lock,
  LockOpen,
  Share2,
  Swords,
  Tags,
  Trash2,
} from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { VisibilityTag } from './VisibilityTag'
import { TRACKER_HINT, useFirstBattle } from '../battles/firstBattle'
import type { RosterActions, SavedRoster } from './rosterLibrary'
import type { AccountReason } from './AccountPrompt'
import {
  MadeFromMemberSummary,
  type RosterProblem,
  RosterSummary,
  type RosterSummaryFaction,
  type RosterUpdates,
  ROSTER_CARD,
  ROSTER_CARD_PX,
  rosterCardStyle,
  rosterTitle,
} from './RosterSummary'
import { MenuSection } from '../../components/Menu'
import { createRowMenus, type RowMenuParts } from '../../components/RowMenus'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { MadeFromLine, type MadeFromView } from './MadeFrom'

/**
 * A list on its own is a card. A made-from group draws its lists as one card: the list the others were made from heads it,
 * and each list made from it is a slimmer row beneath.
 */
export type RosterRowLayout = 'card' | 'head' | 'member'

type RosterRowSelection = { checked: boolean; disabled: boolean; onCheckedChange: (checked: boolean) => void }

type RosterActionRow = Omit<ComponentProps<typeof RosterActionItems>, 'Item' | 'Separator'>

export const rosterMenus = createRowMenus<RosterActionRow>(
  ({ row, Item, Separator }) => <RosterActionItems Item={Item} Separator={Separator} {...row} />,
  'w-max',
)

/** The actions are drawn from one list in both an overflow button and a right-click menu, for phones and desktops. */
export function RosterRow({
  roster,
  layout = 'card',
  madeFrom = null,
  differences,
  differencesLoading,
  faction,
  actions,
  onShare,
  onLend,
  onStartBattle,
  onDelete,
  points,
  label,
  dispositionName,
  factionLoading,
  pointsLoading,
  problem,
  updates,
  onNeedsAccount,
  selection,
  onSelect,
  onEditTags,
  tags,
}: {
  roster: SavedRoster
  layout?: RosterRowLayout
  /** Said under the row, as a link of its own beside the row's. */
  madeFrom?: MadeFromView | null
  /** What a member of a made-from group changed from the list it was made from. */
  differences?: NamedRosterDifferences | null
  differencesLoading?: boolean
  faction?: RosterSummaryFaction
  actions: RosterActions
  onShare: () => void
  onLend: () => void
  onStartBattle: () => void
  onDelete: () => void
  /** Priced with every other list in the library, so a row asks for nothing of its own. */
  points?: number | null
  label?: string
  dispositionName?: string
  factionLoading?: boolean
  pointsLoading?: boolean
  problem?: RosterProblem | null
  updates?: RosterUpdates
  /** A visitor's list on this device, whose account-only actions ask them to sign up instead. */
  onNeedsAccount?: (reason: AccountReason) => void
  selection?: RosterRowSelection
  /** Starts choosing rosters with this one ticked, so a long library needn't be scrolled back to its Select button. */
  onSelect?: () => void
  /** Tags the list in a picker beside the row; absent for a visitor's list on this device. */
  onEditTags?: () => void
  tags?: readonly string[]
}) {
  const title = rosterTitle(roster, faction, label)
  const items: RosterActionRow = {
    roster,
    title,
    actions,
    onShare,
    onLend,
    onStartBattle,
    onDelete,
    onNeedsAccount,
    onEditTags,
    onSelect,
    legal: points != null && !pointsLoading && !problem,
  }

  return (
    <rosterMenus.Row
      row={items}
      render={
        <article
          data-roster={title}
          data-selected={selection?.checked || undefined}
          // A card reaches the gutter inside a `phone-bleed`; a group's rows share the card it draws.
          className={
            layout === 'card'
              ? `relative flex flex-wrap items-center gap-x-1 overflow-hidden ${ROSTER_CARD_PX} py-1.5 ${ROSTER_CARD}`
              : `relative flex flex-wrap items-center gap-x-1 hover:bg-raised data-selected:bg-raised ${layout === 'head' ? `${ROSTER_CARD_PX} py-1.5` : 'px-1 py-0.5'}`
          }
          style={layout === 'card' ? rosterCardStyle(faction) : undefined}
        />
      }
    >
      {/* Holds the box's place at the head of the row, where lists put it; the box itself sits in the overlay below. */}
      {selection ? <span aria-hidden className="ml-1 size-5 shrink-0" /> : null}
      <Link to="/rosters/$id" params={{ id: roster.id }} className="flex min-w-0 flex-1 flex-wrap items-center gap-2 p-1">
        {layout === 'member' ? (
          <MadeFromMemberSummary
            roster={roster}
            faction={faction}
            points={points}
            label={label}
            dispositionName={dispositionName}
            pointsLoading={pointsLoading}
            problem={problem}
            updates={updates}
            differences={differences}
            differencesLoading={differencesLoading}
          />
        ) : (
          <RosterSummary
            roster={roster}
            faction={faction}
            points={points}
            label={label}
            dispositionName={dispositionName}
            factionLoading={factionLoading}
            pointsLoading={pointsLoading}
            problem={problem}
            updates={updates}
            tags={tags}
          />
        )}
      </Link>
      <rosterMenus.Trigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`} className={selection ? 'invisible' : undefined} />
        }
      >
        <EllipsisVertical />
      </rosterMenus.Trigger>
      {/* A line of its own, so the link to the source never sits inside the row's link; it starts where the summary's lines do. */}
      {madeFrom ? (
        <MadeFromLine
          from={madeFrom}
          className={`basis-full pr-1 text-xs text-dim ${layout === 'member' ? 'pb-0.5 pl-1' : 'pb-1 pl-1 sm:pl-13'} ${selection ? 'ml-6' : ''}`}
        />
      ) : null}
      {selection ? (
        // Covers the whole row so a tap selects rather than opens it, and outlines the row once it is chosen.
        <label className="absolute inset-0 flex cursor-pointer items-center pl-[calc(var(--card-px,--spacing(1))+--spacing(1))] has-checked:bg-parchment/10 has-checked:ring-2 has-checked:ring-parchment/70 has-checked:ring-inset has-disabled:cursor-not-allowed">
          <input
            type="checkbox"
            className="size-5 accent-parchment"
            aria-label={`Select ${title}`}
            checked={selection.checked}
            disabled={selection.disabled}
            onChange={(event) => selection.onCheckedChange(event.target.checked)}
          />
        </label>
      ) : null}
    </rosterMenus.Row>
  )
}

function RosterActionItems({
  Item,
  Separator,
  roster,
  title,
  actions,
  onShare,
  onLend,
  onStartBattle,
  onDelete,
  onNeedsAccount,
  onEditTags,
  onSelect,
  legal,
}: {
  Item: RowMenuParts['Item']
  Separator: RowMenuParts['Separator']
  roster: SavedRoster
  title: string
  actions: RosterActions
  onShare: () => void
  onLend: () => void
  onStartBattle: () => void
  onDelete: () => void
  onNeedsAccount?: (reason: AccountReason) => void
  onEditTags?: () => void
  onSelect?: () => void
  legal: boolean
}) {
  const firstBattle = useFirstBattle()
  const asks = Boolean(onNeedsAccount)
  const orAccount = (reason: AccountReason, action: () => void) => (onNeedsAccount ? () => onNeedsAccount(reason) : action)
  return (
    <>
      {onSelect ? (
        <>
          <Item onClick={onSelect}>
            <ListChecks /> Select
          </Item>
          <Separator />
        </>
      ) : null}
      <MenuSection label="Play">
        <Item opens={asks} disabled={!roster.unitCount} onClick={orAccount('battle', onStartBattle)}>
          <Swords /> Start a battle
        </Item>
        {legal && firstBattle ? <p className="max-w-60 px-2 pb-1 pl-8 text-xs text-dim">{TRACKER_HINT}</p> : null}
      </MenuSection>
      <MenuSection label="Edit">
        {onEditTags ? (
          <Item opens onClick={onEditTags}>
            <Tags /> Tags…
          </Item>
        ) : null}
        <Item
          opens={asks}
          disabled={actions.lock.isPending}
          onClick={orAccount('lock', () => actions.lock.mutate({ id: roster.id, locked: !roster.locked }))}
        >
          {roster.locked ? (
            <>
              <LockOpen /> Unlock roster
            </>
          ) : (
            <>
              <Lock /> Lock roster
            </>
          )}
        </Item>
      </MenuSection>
      <MenuSection label="Share">
        <Item opens onClick={onShare}>
          <Share2 /> Share…
          <VisibilityTag visibility={roster.visibility} />
        </Item>
        <Item opens disabled={actions.take.isPending} onClick={() => actions.take.mutate({ roster, title })}>
          <Download /> Export
        </Item>
        <Item opens onClick={orAccount('lend', onLend)}>
          <HandHelping /> Lend to a friend
        </Item>
      </MenuSection>
      <MenuSection label="Copy">
        <Item
          opens={asks}
          disabled={actions.duplicate.isPending}
          onClick={orAccount('another-roster', () => actions.duplicate.mutate(roster))}
        >
          <Copy /> Duplicate
        </Item>
      </MenuSection>
      <Separator />
      <Item
        opens={asks}
        disabled={actions.archive.isPending}
        onClick={orAccount('archive', () => actions.archive.mutate({ id: roster.id, archived: !roster.archived }))}
      >
        {roster.archived ? (
          <>
            <ArchiveRestore /> Unarchive
          </>
        ) : (
          <>
            <Archive /> Archive
          </>
        )}
      </Item>
      <Item opens variant="destructive" disabled={actions.remove.isPending} onClick={onDelete}>
        <Trash2 /> Delete
      </Item>
    </>
  )
}
