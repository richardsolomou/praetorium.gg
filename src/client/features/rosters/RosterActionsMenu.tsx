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
  Target,
  Trash2,
  Unlink,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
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

/**
 * The roster header's actions: starting a battle, the variant menu, the actions menu,
 * and, for a list the reader may edit, the switch between building and viewing it.
 */
export function RosterActionsMenu({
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

  const displaySection = hasUnits ? (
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

  // A drill reads the roster by its address, so a list nobody has saved has none to practise with.
  const practiceItem =
    !frozen && savedId ? (
      <DropdownMenuItem disabled={!hasUnits} render={<Link to="/simulator/practice" search={{ roster: savedId }} />}>
        <Target /> Practice drills
      </DropdownMenuItem>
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

  // One trigger for both menus, so the guide finds the same control on a list the reader can edit and one they can't.
  const actionsTrigger = (
    <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Roster actions" data-onboarding="roster-actions" />}>
      <EllipsisVertical />
    </DropdownMenuTrigger>
  )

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
        {practiceItem}
        {planItem}
        {readItems}
      </MenuSection>
    ) : null

  return editable ? (
    <>
      {variantMenu}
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
        <TooltipContent side="bottom">Edit changes the list. Read hides editing controls and simplifies cards and loadouts.</TooltipContent>
      </Tooltip>
      <DropdownMenu>
        {actionsTrigger}
        <DropdownMenuContent align="end" className="w-max">
          {playSection}
          <MenuSection label="Edit">
            <DropdownMenuItem onClick={chosen('roster_setup_opened', onSetup)}>
              <Pencil /> Edit roster setup
            </DropdownMenuItem>
            {savedId && !guest ? (
              <DropdownMenuItem disabled={saving || lockRoster.isPending} onClick={() => lockRoster.mutate(true)}>
                <Lock /> Lock roster
              </DropdownMenuItem>
            ) : guest ? (
              <DropdownMenuItem onClick={() => onAsk('lock')}>
                <Lock /> Lock roster
              </DropdownMenuItem>
            ) : null}
          </MenuSection>
          <MenuSection label="Share">
            {shareItem}
            {exportItem}
            {savedId && !guest ? (
              <DropdownMenuItem onClick={onLend}>
                <HandHelping /> Lend to a friend
              </DropdownMenuItem>
            ) : guest ? (
              <DropdownMenuItem onClick={() => onAsk('lend')}>
                <HandHelping /> Lend to a friend
              </DropdownMenuItem>
            ) : null}
          </MenuSection>
          {savedId || guest ? (
            <>
              <MenuSection label="Copy">
                {savedId && !guest ? (
                  <>
                    <DropdownMenuItem disabled={saving || createVariant.isPending} onClick={() => createVariant.mutate(savedId)}>
                      <GitBranchPlus /> Create variant
                    </DropdownMenuItem>
                    {splitItem}
                    <DropdownMenuItem disabled={saving || duplicateRoster.isPending} onClick={() => duplicateRoster.mutate()}>
                      <Copy /> Duplicate
                    </DropdownMenuItem>
                  </>
                ) : (
                  // Offered as an account offers them, so a visitor finds out what signing up adds.
                  <>
                    <DropdownMenuItem onClick={() => onAsk('variant')}>
                      <GitBranchPlus /> Create variant
                    </DropdownMenuItem>
                    {splitItem}
                    <DropdownMenuItem onClick={() => onAsk('another-roster')}>
                      <Copy /> Duplicate
                    </DropdownMenuItem>
                  </>
                )}
              </MenuSection>
            </>
          ) : null}
          {displaySection}
          {manageSection}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  ) : (
    <>
      {locked ? variantMenu : null}
      {saveToggle}
      <DropdownMenu>
        {actionsTrigger}
        <DropdownMenuContent align="end" className="w-max">
          {playSection}
          {locked ? (
            <MenuSection label="Edit">
              <DropdownMenuItem disabled={lockRoster.isPending} onClick={() => lockRoster.mutate(false)}>
                <LockOpen /> Unlock roster
              </DropdownMenuItem>
            </MenuSection>
          ) : null}
          <MenuSection label="Share">
            {shareItem}
            {exportItem}
            {locked ? (
              <DropdownMenuItem onClick={onLend}>
                <HandHelping /> Lend to a friend
              </DropdownMenuItem>
            ) : null}
          </MenuSection>
          <MenuSection label="Copy">
            {locked ? (
              <>
                <DropdownMenuItem disabled={createVariant.isPending} onClick={() => createVariant.mutate(savedId)}>
                  <GitBranchPlus /> Create variant
                </DropdownMenuItem>
                {splitItem}
                <DropdownMenuItem disabled={duplicateRoster.isPending} onClick={() => duplicateRoster.mutate()}>
                  <Copy /> Duplicate
                </DropdownMenuItem>
              </>
            ) : signedIn ? (
              <DropdownMenuItem disabled={duplicateRoster.isPending || !hasUnits} onClick={() => duplicateRoster.mutate()}>
                <Copy /> Duplicate to my rosters
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={duplicateRoster.isPending || !hasUnits}
                onClick={() => (peekGuestDraft() ? onAsk('another-roster') : duplicateRoster.mutate())}
              >
                <Copy /> Duplicate to this device
              </DropdownMenuItem>
            )}
          </MenuSection>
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
