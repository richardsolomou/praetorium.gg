import { Link } from '@tanstack/react-router'
import {
  Archive,
  ArchiveRestore,
  Download,
  Copy,
  EllipsisVertical,
  GitBranchPlus,
  HandHelping,
  ListChecks,
  Lock,
  LockOpen,
  Share2,
  Swords,
  Tags,
  Trash2,
  Unlink,
} from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import type { NamedRosterDifferences } from '../../../core/rosterDifferences'
import { VisibilityTag } from './VisibilityTag'
import { TRACKER_HINT, useFirstBattle } from '../battles/firstBattle'
import type { RosterActions, SavedRoster } from './rosterLibrary'
import type { AccountReason } from './AccountPrompt'
import {
  type RosterProblem,
  RosterSummary,
  type RosterSummaryFaction,
  type RosterUpdates,
  RosterVariantSummary,
  ROSTER_CARD,
  ROSTER_CARD_PX,
  rosterCardStyle,
  rosterTitle,
} from './RosterSummary'
import { MenuSection } from '../../components/Menu'
import { createRowMenus, type RowMenuParts } from '../../components/RowMenus'
import { VARIANT_DRAG_TYPE } from './useVariantDetach'

export type RosterRowLayout = 'card' | 'base' | 'variant'

type RosterRowSelection = { checked: boolean; disabled: boolean; onCheckedChange: (checked: boolean) => void }

/** A list on its own is a card; a base shares its card with its variants, which are the slim rows beneath it. */
export const rosterRowFrame: Record<RosterRowLayout, string> = {
  card: '',
  base: 'hover:bg-raised',
  variant: 'border-t border-edge py-1.5 pl-3 hover:bg-raised',
}

/** The library sets its lists apart as cards, so a grouped row is only its hover; a variant hangs off its base's line. */
const libraryRowFrame: Record<RosterRowLayout, string> = {
  card: 'py-1.5',
  base: 'py-1.5 hover:bg-raised',
  variant: 'py-0.5 hover:bg-raised',
}

type RosterActionRow = Omit<ComponentProps<typeof RosterActionItems>, 'Item' | 'Separator'>

export const rosterMenus = createRowMenus<RosterActionRow>(
  ({ row, Item, Separator }) => <RosterActionItems Item={Item} Separator={Separator} {...row} />,
  'w-max',
)

/** The actions are drawn from one list in both an overflow button and a right-click menu, for phones and desktops. */
export function RosterRow({
  roster,
  layout = 'card',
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
  differences,
  updates,
  showVisibility = true,
  onNeedsAccount,
  selection,
  onSelect,
  onEditTags,
  variantOf,
  variantHeading,
  tags,
}: {
  roster: SavedRoster
  layout?: RosterRowLayout
  /** What a variant changes from its base, arriving with the points. */
  differences?: NamedRosterDifferences | null
  /** A variant names its visibility only when it differs from the base's. */
  showVisibility?: boolean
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
  /** Tags the list, with its variants, in a picker beside the row; absent for a visitor's list on this device. */
  onEditTags?: () => void
  /** The base a variant row belongs to, so dragging it out takes the variant alone. */
  variantOf?: string
  variantHeading?: string
  tags?: readonly string[]
}) {
  const title = rosterTitle(roster, faction, label)
  const items: RosterActionRow = {
    roster,
    title,
    grouped: layout !== 'card',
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
          data-variant={layout === 'variant' || undefined}
          data-selected={selection?.checked || undefined}
          // A card and a base reach the gutter inside a `phone-bleed`, while a variant sits indented under its base.
          className={
            layout === 'card'
              ? `relative flex items-center gap-1 overflow-hidden ${ROSTER_CARD_PX} ${libraryRowFrame[layout]} ${ROSTER_CARD}`
              : `relative flex items-center gap-1 ${layout === 'base' ? ROSTER_CARD_PX : 'px-1'} ${libraryRowFrame[layout]} data-selected:bg-raised`
          }
          style={layout === 'card' ? rosterCardStyle(faction) : undefined}
        />
      }
    >
      {/* Holds the box's place at the head of the row, where lists put it; the box itself sits in the overlay below. */}
      {selection ? <span aria-hidden className="ml-1 size-5 shrink-0" /> : null}
      <Link
        to="/rosters/$id"
        params={{ id: roster.id }}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2 p-1"
        // The link is what a pointer grabs, so a variant's carries it out of its card to stand on its own.
        onDragStart={(event) => {
          if (!variantOf || selection) return
          event.dataTransfer.setData(VARIANT_DRAG_TYPE, JSON.stringify({ id: roster.id, baseId: variantOf }))
          event.dataTransfer.effectAllowed = 'copyMove'
        }}
      >
        {layout === 'variant' ? (
          <RosterVariantSummary
            roster={roster}
            faction={faction}
            points={points}
            label={label}
            dispositionName={dispositionName}
            pointsLoading={pointsLoading}
            problem={problem}
            differences={differences}
            showVisibility={showVisibility}
            updates={updates}
            heading={variantHeading}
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
            differences={differences}
            updates={updates}
            tags={tags}
          />
        )}
      </Link>
      {/* A variant's row is too narrow for it, and keeps it in the menu. */}
      {layout !== 'variant' && !selection && !roster.archived && roster.unitCount ? (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={`Play ${title}`}
          onClick={onNeedsAccount ? () => onNeedsAccount('battle') : onStartBattle}
        >
          <Swords /> Play
        </Button>
      ) : null}
      <rosterMenus.Trigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`} className={selection ? 'invisible' : undefined} />
        }
      >
        <EllipsisVertical />
      </rosterMenus.Trigger>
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
  grouped,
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
  grouped: boolean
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
        <Item opens={asks} disabled={actions.variant.isPending} onClick={orAccount('variant', () => actions.variant.mutate(roster))}>
          <GitBranchPlus /> Create variant
        </Item>
        {grouped ? (
          <Item disabled={actions.split.isPending} onClick={() => actions.split.mutate(roster.id)}>
            <Unlink /> Make its own roster
          </Item>
        ) : null}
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
