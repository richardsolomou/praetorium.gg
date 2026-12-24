import { type ReactNode, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { factionOnlyFormat } from '../../../../core/battle'
import { ClockLimitChoice } from '../../../components/ClockLimitChoice'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../components/Dialog'
import type { Side } from '../../../sides'
import type { BattleCombatSelection } from '../../simulator/BattleCombatDialog'
import { MissionDetailsDialog, type MissionDetails } from '../MissionCards'
import type { RosterAttachment } from '../useCommand'
import { ArmyChooser } from './ArmiesStep'
import { ArmyDetails, LeaveSeat, OpenPlaces, SidePlaces } from './ArmySetup'
import { Battlefield } from './Battlefield'
import { useDispositionNames } from './chrome'
import { DefenderStep } from './DefenderStep'
import { FactionOnlyArmyChooser } from './FactionOnlyArmy'
import { PackChoice, SizeChoice } from './FormatStep'
import { GroupChoice } from './GroupChoice'
import { Missions } from './Missions'
import { OpponentStep, RemovePlayerDialog, type Way } from './OpponentStep'
import { DeployUnits, PrebattleUnits } from './PrebattleUnits'
import { ReservesStep } from './ReservesStep'
import { StartDialog } from './StartBattle'
import type { BattleSetup } from './useBattleSetup'

const WAY: Record<string, Way> = { 'opponent-link': 'link', 'opponent-friend': 'friend', 'opponent-both': 'both' }

/**
 * Everything a press on the checklist or a side's card opens over the battle page. Each is held in the page's history, so
 * the phone's Back closes it and the player lands where they were.
 */
export function SetupDialogs({
  setup,
  attachRoster,
  problem,
  onSimulate,
}: {
  setup: BattleSetup
  onSimulate: (selection: BattleCombatSelection) => void
  attachRoster: (command: RosterAttachment) => Promise<boolean>
  problem: string | null
}) {
  const { view, table, dialog, closeDialog } = setup
  const [reading, setReading] = useState<MissionDetails | null>(null)
  const nameDisposition = useDispositionNames()
  const leaving = dialog?.startsWith('remove-') ? view.players.find((player) => `remove-${player.id}` === dialog) : undefined
  const settling = dialog?.startsWith('army-')
    ? table
        .flatMap((side) => side.armies.map((army) => ({ side, army })))
        .find(({ army }) => `army-${army.playerId}` === dialog && army.roster)
    : undefined
  const names = table.map((side) => nameDisposition(side.disposition)?.name)
  const matchup = setup.patrol ? setup.patrol.name : names.length === 2 && names.every(Boolean) ? names.join(' vs ') : undefined
  const mission = setup.standing.sides.find((side) => side.mission)?.mission ?? table.find((side) => side.mission)?.mission
  return (
    <>
      <ArmyChooser
        view={view}
        sides={table}
        onChangeSize={() => setup.openDialog('size')}
        attachRoster={attachRoster}
        pending={setup.busy}
        problem={problem}
      />
      <FactionOnlyArmyChooser
        // The size a faction-only army takes: null until the battle has one, as one sized by its lists before either list.
        limit={factionOnlyFormat(view)?.limit ?? null}
        attachRoster={attachRoster}
        pending={setup.busy}
        problem={problem}
      />
      {setup.settingUp ? <StartDialog setup={setup} /> : null}
      <RemovePlayerDialog token={view.token} player={leaving ?? null} onClose={closeDialog} onRemoved={setup.refresh} />
      <SetupDialog
        open={dialog === 'opponent' || (dialog ?? '') in WAY}
        title={view.players.length > 1 ? 'Players' : 'Add your opponent'}
        onClose={closeDialog}
      >
        <OpponentStep
          key={dialog}
          view={view}
          open={setup.openCount}
          draft={setup.draft}
          both={setup.fill}
          asked={WAY[dialog ?? ''] ?? null}
          onTracked={closeDialog}
        />
      </SetupDialog>
      <SetupDialog
        open={dialog === 'format'}
        title="Format"
        description="Add an ally for a 2v1 or a 2v2. Every place needs an account, or you play it on this device."
        onClose={closeDialog}
      >
        {[0, 1].map((index) => (
          <PlayerPlaces key={index} setup={setup} side={index} seated={table.find((side) => side.index === index)} />
        ))}
      </SetupDialog>
      <SetupDialog
        open={dialog === 'battlefield'}
        size="lg"
        title="Battlefield"
        description="One layout sets the deployment zones and the terrain for both sides."
        onClose={closeDialog}
      >
        <Battlefield
          view={view}
          send={(command, options) =>
            setup.send?.(command, {
              ...options,
              complete: (appended) => {
                options?.complete?.(appended)
                if (appended) closeDialog()
              },
            })
          }
          pending={setup.busy}
          allowedIds={mission && 'deploymentIds' in mission ? mission.deploymentIds : undefined}
          matchup={matchup}
          optional
        />
        {setup.settingUp && view.deploymentId && !view.battlefieldFixed ? (
          <Button
            variant="outline"
            size="sm"
            className="justify-self-start"
            disabled={setup.busy}
            onClick={() => setup.send?.({ kind: 'set-deployment', patternId: null })}
          >
            Clear battlefield
          </Button>
        ) : null}
      </SetupDialog>
      <SetupDialog
        open={dialog === 'attacker'}
        title="Attacker and defender"
        description="Roll off. The winner chooses the defender, who deploys first."
        onClose={closeDialog}
      >
        <DefenderStep
          sides={table}
          attackerId={view.attackerId}
          disabled={setup.busy}
          // The other device may have made the same choice first, which answers this one too.
          send={(command) => setup.send?.(command, { complete: (appended) => (appended || setup.stands(command)) && closeDialog() })}
        />
      </SetupDialog>
      <SetupDialog
        open={dialog === 'missions'}
        size="md"
        title="Missions"
        description={
          setup.patrol
            ? `Each side plays the ${setup.patrol.name} primary of its own Detachment. ${setup.patrol.name} deals no secondaries.`
            : 'Each side plays the primary listed against its opponent’s Force Disposition.'
        }
        onClose={closeDialog}
      >
        <Missions setup={setup} onRead={setReading} />
      </SetupDialog>
      <SetupDialog open={dialog === 'pack'} title="Mission pack" onClose={closeDialog}>
        <PackChoice setup={setup} onChosen={closeDialog} />
      </SetupDialog>
      <SetupDialog open={dialog === 'size'} title="Battle size" onClose={closeDialog}>
        <SizeChoice setup={setup} onChosen={closeDialog} />
      </SetupDialog>
      <SetupDialog open={dialog === 'clock'} title="Chess clock" onClose={closeDialog}>
        <ClockLimitChoice
          value={view.settings.clockLimitMinutes ?? null}
          none={{ name: 'No limit', detail: 'Times each turn' }}
          disabled={setup.busy}
          onChange={(clockLimitMinutes) => {
            setup.configure({ clockLimitMinutes })
            closeDialog()
          }}
        />
      </SetupDialog>
      <SetupDialog
        open={dialog === 'group'}
        title="Group"
        description="The battle counts on this group’s table once it is finished."
        onClose={closeDialog}
      >
        <GroupChoice view={view} send={(command) => setup.send?.(command)} disabled={setup.busy} />
      </SetupDialog>
      <SetupDialog
        open={Boolean(settling)}
        size="md"
        title={settling?.army.roster?.name ?? ''}
        description={
          settling
            ? `${settling.army.isViewer ? 'Your army' : `${settling.army.playerName}’s army`}, and what the table sets on it.`
            : undefined
        }
        footer={
          settling && setup.mayChoose(settling.army) ? (
            <>
              {setup.settingUp ? (
                <Button
                  variant="ghost"
                  className="text-destructive sm:mr-auto"
                  disabled={setup.busy}
                  aria-label={`Take off the table: ${settling.army.playerName}’s army`}
                  onClick={() => {
                    setup.send?.({ kind: 'detach-roster', playerId: settling.army.playerId })
                    closeDialog()
                  }}
                >
                  <Trash2 /> Take off the table
                </Button>
              ) : null}
              <Button
                variant="outline"
                aria-label={`Change army for ${settling.army.playerName}`}
                onClick={() => setup.chooseRoster(settling.army.playerId)}
              >
                Change army
              </Button>
            </>
          ) : undefined
        }
        onClose={closeDialog}
      >
        {settling ? (
          <ArmyDetails setup={setup} side={settling.side} army={settling.army} onSimulate={onSimulate}>
            {setup.settingUp && settling.army.units.length ? (
              <Deployment setup={setup} side={settling.side} playerId={settling.army.playerId} problem={problem} />
            ) : null}
          </ArmyDetails>
        ) : null}
      </SetupDialog>
      {reading ? <MissionDetailsDialog details={reading} onOpenChange={(shown) => !shown && setReading(null)} /> : null}
    </>
  )
}

function SetupDialog({
  open,
  size = 'sm',
  title,
  description,
  footer,
  onClose,
  children,
}: {
  open: boolean
  size?: 'sm' | 'md' | 'lg'
  title: string
  description?: string
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size={size}>
        <DialogHeader>
          <DialogTitle className="text-2xl">{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <DialogBody>{open ? children : null}</DialogBody>
        {open && footer ? <DialogFooter className="flex-row flex-wrap items-center justify-end">{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  )
}

/** One side's places, for a phone, whose list holds the armies while a wide screen keeps all of it on the side's card. */
function PlayerPlaces({ setup, side, seated }: { setup: BattleSetup; side: number; seated: Side | undefined }) {
  return (
    <section data-format-side={side} className="space-y-3 border-b border-edge pb-4 last:border-b-0">
      {seated?.armies.map((army, at) => (
        <div key={army.playerId} className="flex min-h-11 items-center gap-2 font-semibold text-bone">
          <span className="min-w-0 break-words">{army.isViewer ? 'You' : army.playerName}</span>
          <LeaveSeat setup={setup} side={seated} army={army} last={at === seated.armies.length - 1} />
        </div>
      ))}
      <OpenPlaces setup={setup} side={side} managed />
      <SidePlaces setup={setup} side={side} />
    </section>
  )
}

/** Where a side's units start and what it moves before the first turn: held back, set up in turn, then its Scouts. */
function Deployment({ setup, side, playerId, problem }: { setup: BattleSetup; side: Side; playerId: string; problem: string | null }) {
  /** The unit row whose move the latest refusal answers. */
  const [sentFrom, setSentFrom] = useState<string | null>(null)
  /** The army alone, where allies share the side. */
  const alone = [{ ...side, armies: side.armies.filter((army) => army.playerId === playerId) }]
  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h3 className="text-base font-semibold text-bone">Reserves</h3>
        <ReservesStep
          view={setup.view}
          only={playerId}
          sides={[side]}
          send={(command) => setup.send?.(command)}
          problem={problem}
          sentFrom={sentFrom}
          onSent={setSentFrom}
        />
      </section>
      <section className="space-y-2">
        <h3 className="text-base font-semibold text-bone">Deploy</h3>
        <p className="text-sm text-dim">
          Sides alternate setting up one unit at a time, the defender first. Tick them off as they go down.
        </p>
        <DeployUnits sides={alone} storageKey={`praetorium.placed.${setup.view.token}`} />
      </section>
      <section className="space-y-2">
        <h3 className="text-base font-semibold text-bone">Pre-battle moves</h3>
        <p className="text-sm text-dim">Resolved after the first turn is rolled, starting with whoever takes it.</p>
        <PrebattleUnits sides={alone} />
      </section>
    </div>
  )
}
