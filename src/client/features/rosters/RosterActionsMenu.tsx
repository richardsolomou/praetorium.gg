import {
  Archive,
  ArchiveRestore,
  Calculator,
  ChartNoAxesColumn,
  CircleHelp,
  Copy,
  Dices,
  EllipsisVertical,
  FileText,
  GitBranchPlus,
  Hourglass,
  ListOrdered,
  Lock,
  LockOpen,
  MapPinned,
  Pencil,
  Eye,
  Share2,
  Swords,
  Trash2,
} from 'lucide-react'
import { posthog } from 'posthog-js'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { RosterVisibility } from '../../../core/savedRoster'
import type { DiscoverList } from '../../../core/rosterTrending'
import { NewGameDialog } from '../groups/lazyNewGame'
import { openOnboarding } from '../onboarding/onboarding'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MenuSection,
} from '../../components/Menu'
import { SEGMENT } from '../../components/Segments'
import type { AccountReason } from './AccountPrompt'
import { peekGuestDraft } from './guestDraft'
import type { RosterActions } from './useRosterActions'
import { VisibilityTag } from './VisibilityTag'

export function RosterActionsMenu({
  fixed = false,
  editable,
  locked,
  guest,
  signedIn,
  savedId,
  name,
  saving,
  building,
  hasUnits,
  frozen,
  pricing,
  ownsSaved,
  discoverySource,
  archived,
  visibility,
  actions: { take, duplicateRoster, createVariant, lockRoster, archiveRoster },
  saveToggle,
  onAsk,
  onShare,
  onDelete,
  onTestTargets,
  onPlanDeployment,
  onPlanReserves,
  reservesPending = false,
  onPhaseSheet,
  onStats,
  onReadOnlyMode,
}: {
  /** A fixed force, as a Combat Patrol, whose units have no Edit and Read modes. */
  fixed?: boolean
  editable: boolean
  locked: boolean
  guest: boolean
  signedIn: boolean
  savedId: string
  name: string
  saving: boolean
  building: boolean
  hasUnits: boolean
  frozen: boolean
  /** The price is still being worked out, so nothing that reads it can start yet. */
  pricing: boolean
  ownsSaved: boolean
  discoverySource?: DiscoverList['source']
  archived?: boolean
  visibility: RosterVisibility
  actions: RosterActions
  /** Saves someone else's list under Saved, beside the menu of a list the reader cannot edit. */
  saveToggle?: ReactNode
  onAsk: (reason: AccountReason) => void
  onShare: () => void
  onDelete: () => void
  onTestTargets: () => void
  onPlanDeployment: () => void
  /** Absent where the reader can't plan where the list's units start. */
  onPlanReserves?: () => void
  /** What a transport holds is still being read, so its choices can't be judged yet. */
  reservesPending?: boolean
  onPhaseSheet: () => void
  onStats: () => void
  onReadOnlyMode: (next: boolean) => void
}) {
  const [playing, setPlaying] = useState(false)
  const shareItem = (
    <DropdownMenuItem opens onClick={onShare}>
      <Share2 /> Share…
      {ownsSaved || guest ? <VisibilityTag visibility={visibility} /> : null}
    </DropdownMenuItem>
  )
  const exportItems = (
    <>
      <DropdownMenuItem opens disabled={take.isPending || !hasUnits} onClick={() => take.mutate('readable')}>
        <FileText /> Export as text
      </DropdownMenuItem>
      {/* A Combat Patrol has no Tabletop Simulator file. */}
      {fixed ? null : (
        <DropdownMenuItem opens disabled={take.isPending || !hasUnits} onClick={() => take.mutate('ros')}>
          <Dices /> Export to Tabletop Simulator
        </DropdownMenuItem>
      )}
    </>
  )

  const manageItems = ownsSaved ? (
    <>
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
      <DropdownMenuItem opens variant="destructive" onClick={onDelete}>
        <Trash2 /> Delete
      </DropdownMenuItem>
    </>
  ) : null

  const reservesItem = onPlanReserves ? (
    <DropdownMenuItem opens disabled={!hasUnits || reservesPending} onClick={chosen('roster_reserves_opened', onPlanReserves)}>
      <Hourglass /> Plan reserves
    </DropdownMenuItem>
  ) : null
  // All but the reserves read the current data, so a list a battle or hidden-list game froze offers none of them.
  const prepareSection =
    !frozen || reservesItem ? (
      <MenuSection label="Prepare">
        {!frozen ? (
          <>
            <DropdownMenuItem opens disabled={!hasUnits || pricing} onClick={chosen('roster_stats_opened', onStats)}>
              <ChartNoAxesColumn /> List stats
            </DropdownMenuItem>
            <DropdownMenuItem opens disabled={!hasUnits || pricing} onClick={chosen('roster_targets_opened', onTestTargets)}>
              <Calculator /> Test targets
            </DropdownMenuItem>
          </>
        ) : null}
        {/* What starts off the board decides what is left to deploy, as the plan's own tabs have it. */}
        {reservesItem}
        {!frozen ? (
          <DropdownMenuItem opens disabled={!hasUnits || pricing} onClick={chosen('roster_deployment_opened', onPlanDeployment)}>
            <MapPinned /> Plan deployment
          </DropdownMenuItem>
        ) : null}
      </MenuSection>
    ) : null

  const canTrack = ownsSaved || guest
  const playSection =
    !frozen || canTrack ? (
      <MenuSection label="Play">
        {!frozen ? (
          <DropdownMenuItem opens disabled={!hasUnits || pricing} onClick={chosen('roster_phase_sheet_opened', onPhaseSheet)}>
            <ListOrdered /> Phase sheet
          </DropdownMenuItem>
        ) : null}
        {canTrack ? (
          <DropdownMenuItem opens disabled={!hasUnits || saving} onClick={() => (guest ? onAsk('battle') : setPlaying(true))}>
            <Swords /> Track a battle
          </DropdownMenuItem>
        ) : null}
      </MenuSection>
    ) : null

  // The reader's own saved list. A visitor is offered the same, so they find out what signing up adds.
  const own = editable ? Boolean(savedId) && !guest : locked
  const offered = own || (editable && guest)
  const busy = editable && saving
  const lockItem = offered ? (
    <DropdownMenuItem
      opens={!own}
      disabled={own && (lockRoster.isPending || busy)}
      onClick={() => (own ? lockRoster.mutate(!locked) : onAsk('lock'))}
    >
      {locked ? (
        <>
          <LockOpen /> Unlock roster
        </>
      ) : (
        <>
          <Lock /> Lock roster
        </>
      )}
    </DropdownMenuItem>
  ) : null
  const copyItems = offered ? (
    <>
      {/* The Variants menu above the units makes them, which a visitor's list and a Combat Patrol don't have. */}
      {own && !fixed ? null : (
        <DropdownMenuItem
          opens={!own}
          disabled={own && (busy || createVariant.isPending)}
          onClick={() => (own ? createVariant.mutate(savedId) : onAsk('variant'))}
        >
          <GitBranchPlus /> Create variant
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        opens={!own}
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
                  <ToggleGroupItem value="build" className={MODE}>
                    <Pencil aria-hidden />
                    {/* A phone shows the icons alone, so a long roster name keeps its room; the words still name each mode. */}
                    <span className="max-sm:sr-only">Edit</span>
                  </ToggleGroupItem>
                  <ToggleGroupItem value="view" className={MODE}>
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
          {prepareSection}
          {playSection}
          <MenuSection label="Share, export and copy">
            {shareItem}
            {exportItems}
            {copyItems}
          </MenuSection>
          {!fixed || lockItem || manageItems ? <DropdownMenuSeparator /> : null}
          {fixed ? null : (
            <DropdownMenuItem onClick={() => openOnboarding('roster-editor')}>
              <CircleHelp /> Roster guide
            </DropdownMenuItem>
          )}
          {lockItem}
          {manageItems}
        </DropdownMenuContent>
      </DropdownMenu>
      {savedId ? (
        <NewGameDialog
          source={discoverySource ? 'discover-roster' : 'roster'}
          roster={{ id: savedId, name }}
          open={playing}
          onClose={() => setPlaying(false)}
        />
      ) : null}
    </>
  )
}

/** Menu items whose own work sends no event, recorded on the choice so the menu's use can be compared. */
const chosen = (event: string, action: () => void) => () => {
  posthog.capture(event)
  action()
}

const MODE = `${SEGMENT} px-3 max-sm:px-2.5`
