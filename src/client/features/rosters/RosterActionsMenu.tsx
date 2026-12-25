import {
  Archive,
  ArchiveRestore,
  Calculator,
  ChartNoAxesColumn,
  Copy,
  Download,
  EllipsisVertical,
  FoldVertical,
  GitBranchPlus,
  Group,
  List,
  ListOrdered,
  HandHelping,
  Lock,
  LockOpen,
  MapPinned,
  Pencil,
  Eye,
  Share2,
  Swords,
  Trash2,
  Unlink,
} from 'lucide-react'
import { posthog } from 'posthog-js'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { RosterVisibility } from '../../../core/savedRoster'
import type { DiscoverList } from '../../../core/rosterTrending'
import { useNewBattle } from '../battles/NewBattle'
import { DropdownMenuCheckboxItem, DropdownMenuItem, MenuSection } from '../../components/Menu'
import type { AccountReason } from './AccountPrompt'
import type { ShelfArrangement } from './builder/shelves'
import { peekGuestDraft } from './guestDraft'
import { keepCompactLoadout, keepRosterArrangement, keepRosterLayout, type RosterLayout } from './rosterArrangement'
import type { RosterActions } from './useRosterActions'
import { VisibilityTag } from './VisibilityTag'

export function RosterActionsMenu({
  fixed = false,
  editable,
  locked,
  guest,
  signedIn,
  savedId,
  saving,
  building,
  hasUnits,
  frozen,
  pricing,
  hasAttachedUnits,
  arrangement,
  layout,
  compactLoadout,
  ownsSaved,
  discoverySource,
  archived,
  visibility,
  variantCount,
  actions: { take, duplicateRoster, splitVariant, createVariant, lockRoster, archiveRoster },
  variantMenu,
  saveToggle,
  onAsk,
  onSetup,
  onShare,
  onLend,
  onDelete,
  onTestTargets,
  onPlanDeployment,
  onPhaseSheet,
  onStats,
  onReadOnlyMode,
}: {
  /** A fixed force, as a Combat Patrol, whose units have no Edit and Read modes or display choices. */
  fixed?: boolean
  editable: boolean
  locked: boolean
  guest: boolean
  signedIn: boolean
  savedId: string
  saving: boolean
  building: boolean
  hasUnits: boolean
  frozen: boolean
  /** The price is still being worked out, so nothing that reads it can start yet. */
  pricing: boolean
  hasAttachedUnits: boolean
  arrangement: ShelfArrangement
  layout: RosterLayout
  compactLoadout: boolean
  ownsSaved: boolean
  discoverySource?: DiscoverList['source']
  archived?: boolean
  visibility: RosterVisibility
  variantCount: number
  actions: RosterActions
  variantMenu: ReactNode
  /** Saves someone else's list under Saved, beside the menu of a list the reader cannot edit. */
  saveToggle?: ReactNode
  onAsk: (reason: AccountReason) => void
  onSetup: () => void
  onShare: () => void
  onLend: () => void
  onDelete: () => void
  onTestTargets: () => void
  onPlanDeployment: () => void
  onPhaseSheet: () => void
  onStats: () => void
  onReadOnlyMode: (next: boolean) => void
}) {
  const battle = useNewBattle()
  const splitItem =
    savedId && variantCount > 1 ? (
      <DropdownMenuItem disabled={splitVariant.isPending} onClick={() => splitVariant.mutate(savedId)}>
        <Unlink /> Make its own roster
      </DropdownMenuItem>
    ) : null
  const shareItem = (
    <DropdownMenuItem onClick={onShare}>
      <Share2 /> Share…
      {ownsSaved || guest ? <VisibilityTag visibility={visibility} /> : null}
    </DropdownMenuItem>
  )
  const exportItem = (
    <DropdownMenuItem disabled={take.isPending || !hasUnits} onClick={() => take.mutate()}>
      <Download /> Export
    </DropdownMenuItem>
  )

  const displaySection =
    hasUnits && !fixed ? (
      <MenuSection label="Display">
        <DropdownMenuCheckboxItem
          checked={layout === 'list'}
          closeOnClick
          onCheckedChange={(checked) => {
            const next = checked ? 'list' : 'cards'
            keepRosterLayout(next)
            posthog.capture('roster_layout_changed', { layout: next })
          }}
        >
          <List /> Show as list
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={compactLoadout}
          closeOnClick
          onCheckedChange={(checked) => {
            keepCompactLoadout(checked)
            posthog.capture('roster_loadout_compact_changed', { compact: checked })
          }}
        >
          <FoldVertical /> Compact loadouts
        </DropdownMenuCheckboxItem>
        {hasAttachedUnits ? (
          <DropdownMenuCheckboxItem
            checked={arrangement === 'attached'}
            closeOnClick
            onCheckedChange={(checked) => {
              const next = checked ? 'attached' : 'role'
              keepRosterArrangement(next)
              posthog.capture('roster_arrangement_changed', { arrangement: next })
            }}
          >
            <Group /> Group attached units
          </DropdownMenuCheckboxItem>
        ) : null}
      </MenuSection>
    ) : null

  const manageSection = ownsSaved ? (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={archiveRoster.isPending} onClick={() => archiveRoster.mutate(!archived)}>
        {archived ? (
          <>
            <ArchiveRestore /> Unarchive
          </>
        ) : (
          <>
            <Archive /> Archive
          </>
        )}
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onClick={onDelete}>
        <Trash2 /> Delete
      </DropdownMenuItem>
    </>
  ) : null

  const testTargets = !frozen ? (
    <DropdownMenuItem disabled={!hasUnits || pricing} onClick={chosen('roster_targets_opened', onTestTargets)}>
      <Calculator /> Test targets
    </DropdownMenuItem>
  ) : null
  const planItem = !frozen ? (
    <DropdownMenuItem disabled={!hasUnits || pricing} onClick={chosen('roster_deployment_opened', onPlanDeployment)}>
      <MapPinned /> Plan deployment
    </DropdownMenuItem>
  ) : null
  // Both read the current data, so a list a battle or tournament froze offers neither.
  const readItems = !frozen ? (
    <>
      <DropdownMenuItem disabled={!hasUnits || pricing} onClick={chosen('roster_phase_sheet_opened', onPhaseSheet)}>
        <ListOrdered /> Phase sheet
      </DropdownMenuItem>
      <DropdownMenuItem disabled={!hasUnits || pricing} onClick={chosen('roster_stats_opened', onStats)}>
        <ChartNoAxesColumn /> List stats
      </DropdownMenuItem>
    </>
  ) : null

  const canTrack = ownsSaved || guest
  const playSection =
    testTargets || planItem || canTrack ? (
      <MenuSection label="Play">
        {canTrack ? (
          <DropdownMenuItem
            disabled={!hasUnits || saving || battle.isPending}
            onClick={() => {
              if (guest) onAsk('battle')
              else battle.mutate({ rosterId: savedId, source: discoverySource ? 'discover-roster' : 'roster' })
            }}
          >
            <Swords /> Track a battle
          </DropdownMenuItem>
        ) : null}
        {testTargets}
        {planItem}
        {readItems}
      </MenuSection>
    ) : null

  // The reader's own saved list. A visitor is offered the same, so they find out what signing up adds.
  const own = editable ? Boolean(savedId) && !guest : locked
  const offered = own || (editable && guest)
  const lendItem = offered ? (
    <DropdownMenuItem onClick={own ? onLend : () => onAsk('lend')}>
      <HandHelping /> Lend to a friend
    </DropdownMenuItem>
  ) : null
  const busy = editable && saving
  const copyItems = offered ? (
    <>
      <DropdownMenuItem
        disabled={own && (busy || createVariant.isPending)}
        onClick={() => (own ? createVariant.mutate(savedId) : onAsk('variant'))}
      >
        <GitBranchPlus /> Create variant
      </DropdownMenuItem>
      {splitItem}
      <DropdownMenuItem
        disabled={own && (busy || duplicateRoster.isPending)}
        onClick={() => (own ? duplicateRoster.mutate() : onAsk('another-roster'))}
      >
        <Copy /> Duplicate
      </DropdownMenuItem>
    </>
  ) : editable ? null : (
    <DropdownMenuItem
      disabled={duplicateRoster.isPending || !hasUnits}
      onClick={() => (!signedIn && peekGuestDraft() ? onAsk('another-roster') : duplicateRoster.mutate())}
    >
      <Copy /> {signedIn ? 'Duplicate to my rosters' : 'Duplicate to this device'}
    </DropdownMenuItem>
  )

  return (
    <>
      {editable || locked ? variantMenu : null}
      {!editable ? (
        saveToggle
      ) : fixed ? null : (
        <Tooltip>
          <TooltipTrigger
            render={
              <div>
                <ToggleGroup
                  value={[building ? 'build' : 'view']}
                  onValueChange={(value) => {
                    if (value[0] === 'view' || value[0] === 'build') onReadOnlyMode(value[0] === 'view')
                  }}
                  size="sm"
                  spacing={0}
                  aria-label="Roster mode"
                  className="shadow-[inset_0_0_0_1px_var(--color-edge)]"
                >
                  <ToggleGroupItem value="build" className={SEGMENT}>
                    <Pencil aria-hidden />
                    {/* A phone shows the icons alone, so a long roster name keeps its room; the words still name each mode. */}
                    <span className="max-sm:sr-only">Edit</span>
                  </ToggleGroupItem>
                  <ToggleGroupItem value="view" className={SEGMENT}>
                    <Eye aria-hidden />
                    <span className="max-sm:sr-only">Read</span>
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            }
          />
          <TooltipContent side="bottom">
            Edit changes the list. Read hides editing controls and simplifies cards and loadouts.
          </TooltipContent>
        </Tooltip>
      )}
      <DropdownMenu>
        {/* One trigger for either menu, so the guide finds the same control on a list the reader can edit and one they can't. */}
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="Roster actions" data-onboarding="roster-actions" />}
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max">
          {playSection}
          {editable ? (
            <MenuSection label="Edit">
              <DropdownMenuItem onClick={chosen('roster_setup_opened', onSetup)}>
                <Pencil /> Edit roster setup
              </DropdownMenuItem>
              {offered ? (
                <DropdownMenuItem
                  disabled={own && (saving || lockRoster.isPending)}
                  onClick={() => (own ? lockRoster.mutate(true) : onAsk('lock'))}
                >
                  <Lock /> Lock roster
                </DropdownMenuItem>
              ) : null}
            </MenuSection>
          ) : locked ? (
            <MenuSection label="Edit">
              <DropdownMenuItem disabled={lockRoster.isPending} onClick={() => lockRoster.mutate(false)}>
                <LockOpen /> Unlock roster
              </DropdownMenuItem>
            </MenuSection>
          ) : null}
          <MenuSection label="Share">
            {shareItem}
            {exportItem}
            {lendItem}
          </MenuSection>
          {copyItems ? <MenuSection label="Copy">{copyItems}</MenuSection> : null}
          {displaySection}
          {manageSection}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** Menu items whose own work sends no event, recorded on the choice so the menu's use can be compared. */
const chosen = (event: string, action: () => void) => () => {
  posthog.capture(event)
  action()
}

/** An Edit or Read segment: the current one raised and underlined in green. */
const SEGMENT =
  'rounded-none px-3 font-semibold max-sm:px-2.5 text-dim hover:bg-transparent hover:text-bone aria-pressed:bg-raised aria-pressed:text-bone aria-pressed:shadow-[inset_0_-2px_0_var(--color-parchment)]'
