import { type ReactNode, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type DeployStep, factionOnlyFormat } from '../../../../core/battle'
import { ClockLimitChoice } from '../../../components/ClockLimitChoice'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../components/Dialog'
import { type Side, sideName } from '../../../sides'
import type { BattleCombatSelection } from '../../simulator/BattleCombatDialog'
import { MissionDetailsDialog, type MissionDetails } from '../MissionCards'
import { SideDot } from '../PlayerName'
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
import { awaitsRollOff, deployStepCount, firstTurnSide, isDeployStep } from './deploySteps'
import { FirstTurnChoice, StartDialog } from './StartBattle'
import { UnitSheetDialog } from './UnitSheetButton'
import type { BattleSetup } from './useBattleSetup'

const WAY: Record<string, Way> = { 'opponent-link': 'link', 'opponent-friend': 'friend', 'opponent-both': 'both' }

/** Each dialog is held in the page's history, so the phone's Back closes it. */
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
          open={setup.open}
          draft={setup.draft}
          both={setup.fill}
          asked={WAY[dialog ?? ''] ?? null}
          onFilled={closeDialog}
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
      <SetupDialog sheet="fit" open={dialog === 'size'} title="Battle size" onClose={closeDialog}>
        <SizeChoice setup={setup} onChosen={closeDialog} />
      </SetupDialog>
      <SetupDialog sheet="fit" open={dialog === 'clock'} title="Chess clock" onClose={closeDialog}>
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
        {settling ? <ArmyDetails setup={setup} side={settling.side} army={settling.army} onSimulate={onSimulate} /> : null}
      </SetupDialog>
      <DeployStepDialog setup={setup} problem={problem} />
      {reading ? <MissionDetailsDialog details={reading} onOpenChange={(shown) => !shown && setReading(null)} /> : null}
    </>
  )
}

function SetupDialog({
  sheet = 'tall',
  open,
  size = 'sm',
  title,
  description,
  footer,
  onClose,
  children,
}: {
  sheet?: 'fit' | 'tall'
  open: boolean
  size?: 'sm' | 'md' | 'lg'
  title: string
  description?: string
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog sheet={sheet} history={false} open={open} onOpenChange={(next) => !next && onClose()}>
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

const STEP_DIALOGS: Record<DeployStep, { title: string; description: string }> = {
  reserves: {
    title: 'Reserves',
    description: 'Hold units back, and say how they arrive. Anything you leave alone starts on the battlefield.',
  },
  deploy: {
    title: 'Deployment',
    description: 'Sides alternate setting up one unit at a time, the defender first. Tick them off as they go down.',
  },
  moves: { title: 'Pre-battle moves', description: 'Roll off for the first turn, then make these moves, starting with whoever takes it.' },
}

function DeployStepDialog({ setup, problem }: { setup: BattleSetup; problem: string | null }) {
  const { view, dialog, table, closeDialog, tick } = setup
  const step = setup.items.find((item) => item.id === dialog && isDeployStep(item.kind))
  const kind = step && isDeployStep(step.kind) ? step.kind : undefined
  const rolled = firstTurnSide(view, table)
  // The moves are made by whoever goes first and then the other side; every other step opens on the reader's own.
  const leads = (side: Side) => (kind === 'moves' && rolled !== undefined ? side.index === rolled : side.isViewer)
  const sides = table
    .filter((side) => side.armies.some((army) => army.units.length))
    .toSorted((left, right) => Number(leads(right)) - Number(leads(left)))
  return (
    <SetupDialog
      open={Boolean(kind)}
      size={sides.length > 1 ? 'lg' : 'md'}
      title={kind ? STEP_DIALOGS[kind].title : ''}
      description={kind && STEP_DIALOGS[kind].description}
      footer={
        kind && !step?.done && !(kind === 'moves' && awaitsRollOff(view, table)) ? (
          <Button
            className="h-11 w-full sm:w-auto"
            onClick={() => {
              tick(kind, true)
              closeDialog()
            }}
          >
            Done
          </Button>
        ) : undefined
      }
      onClose={closeDialog}
    >
      {kind === 'moves' ? <FirstTurn setup={setup} /> : null}
      {kind && !(kind === 'moves' && awaitsRollOff(view, table)) ? (
        <DeployStepBody key={kind} setup={setup} step={kind} sides={sides} problem={problem} />
      ) : null}
    </SetupDialog>
  )
}

/** The roll-off comes before the pre-battle moves, so their step asks for it first, and starting the battle keeps the answer. */
function FirstTurn({ setup }: { setup: BattleSetup }) {
  const { view, table, busy } = setup
  // With a place still open there is nobody to record it for, so only starting the battle asks.
  if (table.length < 2) return null
  return (
    <section className="space-y-2">
      <h3 className="text-base font-semibold text-bone">Who goes first?</h3>
      <FirstTurnChoice setup={setup} chosen={firstTurnSide(view, table) ?? null} disabled={busy} />
    </section>
  )
}

/** What a step's dialog holds, mounted only while it is open, so a refusal or a side read earlier never shows in the next. */
function DeployStepBody({ setup, step, sides, problem }: { setup: BattleSetup; step: DeployStep; sides: Side[]; problem: string | null }) {
  const { view } = setup
  const [sentFrom, setSentFrom] = useState<string | null>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const shown = sides.length > 1 ? (sides.find((side) => side.index === chosen) ?? sides[0])!.index : undefined
  return (
    <>
      {shown === undefined ? null : (
        // The battle page's own side tabs: both armies one above the other would be a long scroll each time the sides alternate.
        <Tabs value={String(shown)} onValueChange={(value) => setChosen(Number(value))} className="battle-focus-tabs md:hidden">
          <TabsList className="grid w-full grid-cols-2">
            {sides.map((side) => (
              <TabsTrigger key={side.index} value={String(side.index)}>
                <SideDot side={side.index} />
                {side.isViewer ? (
                  'Your side'
                ) : sides.some((other) => other.isViewer) ? (
                  'Opponent'
                ) : (
                  <span className="truncate">{sideName(side)}</span>
                )}
                <span className="readout text-xs text-dim">{deployStepCount(step, side)}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {step === 'reserves' ? (
        <ReservesStep
          view={view}
          sides={sides}
          shown={shown}
          busy={setup.busy}
          send={(command) => setup.send?.(command)}
          problem={problem}
          sentFrom={sentFrom}
          onSent={setSentFrom}
        />
      ) : step === 'deploy' ? (
        <DeployUnits sides={sides} shown={shown} onPlace={(unit, down) => setup.tick('deploy', down, unit)} />
      ) : (
        <PrebattleUnits sides={sides} shown={shown} />
      )}
      {step === 'reserves' ? null : <UnitSheetDialog view={view} sides={sides} />}
    </>
  )
}
