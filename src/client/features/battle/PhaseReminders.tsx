import { Shield, Swords } from 'lucide-react'
import { posthog } from 'posthog-js'
import { memo, useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { BattleView } from '../../../core/battleView'
import {
  phaseAbilityKey,
  type PhaseLine,
  phaseReminders,
  phaseUnits,
  reactionsToCome,
  type UnitStanding,
} from '../../../core/phaseReminders'
import { phaseName, roundReminderMoment } from '../../../core/reminders'
import { storedBattleToken } from '../../../contracts/battles'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { RuleText } from '../../components/RuleText'
import { DatasheetUnit, datasheetUnit } from '../../components/UnitFromVsData'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import type { Army, Side } from '../../sides'
import { CARD_NAME_LINK } from './battleTints'
import { PANEL_BAND, PANEL_INSET } from './panelBand'
import { useSurvivingUnits } from './useSurvivingUnits'

const ROW = cn('py-2', PANEL_INSET)
const ICON = { attack: Swords, defence: Shield, penalty: null, ability: null }

type ReminderView = Pick<BattleView, 'status' | 'token' | 'settings' | 'round' | 'phase' | 'activePlayerId' | 'firstPlayerId'> & {
  players: readonly Pick<BattleView['players'][number], 'id' | 'side'>[]
}

export function PhaseReminders({ view, side }: { view: ReminderView; side: Side }) {
  if (view.status !== 'playing') return null
  return side.armies.map((army) => (
    <ArmyReminders
      key={army.playerId}
      view={view}
      isViewer={side.isViewer}
      isActive={side.isActive}
      allied={side.armies.length > 1}
      army={army}
    />
  ))
}

function atRoundEdge({ phase, players, activePlayerId, firstPlayerId }: ReminderView) {
  const sideOf = (id: string | null) => players.find((player) => player.id === id)?.side
  const active = sideOf(activePlayerId)
  const first = sideOf(firstPlayerId)
  return active !== undefined && first !== undefined && roundReminderMoment(phase, active, first) !== null
}

/** Memoized: it reads every unit's abilities, which most commands leave as they were. */
const ArmyReminders = memo(function ArmyReminders({
  view,
  isViewer,
  isActive,
  allied,
  army,
}: Pick<Side, 'isViewer' | 'isActive'> & { view: ReminderView; allied: boolean; army: Army }) {
  const [opened, setOpened] = useState<PhaseLine | null>(null)
  const token = storedBattleToken(view.token)
  const built = army.roster?.built
  // Shares the read Threats makes.
  const { rows, reads, data, error } = useSurvivingUnits(army, token)
  const units = useMemo(() => phaseUnits(rows, data), [rows, data])
  const standing = useMemo(
    () =>
      new Map(
        army.units.map((unit): [string, UnitStanding] => [
          unit.key,
          {
            inReserve: unit.formation === 'deep-strike' || unit.formation === 'strategic-reserves',
            carries: army.units.some((other) => other.embarkedIn === unit.key && !other.destroyed),
            // A squad's damage is its front model's alone, so only a unit of one model says how damaged it is.
            ...(unit.models === 1 && unit.wounds ? { woundsLeft: unit.wounds - unit.damage } : {}),
          },
        ]),
      ),
    [army.units],
  )
  const prompted = useMemo(
    // A manual battle tracks no CP gains, so it brings none up.
    () => new Set(view.settings.manual ? [] : army.units.flatMap((unit) => (unit.cpGains ?? []).map((gain) => gain.ability.trim()))),
    [army.units, view.settings.manual],
  )
  // A list frozen before battles kept loadouts, or on a rules version since retired, has no datasheets to read.
  if (!reads || error instanceof RetiredRulesVersion) return null
  const now = { round: view.round, phase: view.phase, ownTurn: isActive, roundEdge: atRoundEdge(view) }
  const reminders = phaseReminders(units, { ...now, own: isViewer, standing, prompted })
  const reactions = reactionsToCome(units, now)
  const open = (line: PhaseLine) => {
    setOpened(line)
    posthog.capture('battle_phase_reminder_opened', { phase: view.phase, own_army: isViewer })
  }
  const ability = opened?.ability
  const owner = ability ? datasheetUnit(built?.picks?.[ability.pickIndex]?.catalogueId ?? built?.catalogueId ?? '', ability.sheetId) : null
  return (
    <section data-phase-reminders className="min-w-0 space-y-1.5">
      <h3 className={PANEL_BAND}>
        {isViewer ? 'Don’t forget' : 'Watch out for'}
        {allied ? <span className="text-xs font-normal text-dim">{army.playerName}</span> : null}
      </h3>
      {data ? (
        reminders.length ? (
          <ul className="divide-y divide-edge border-b border-edge">
            {reminders.map((unit) => (
              <li
                key={`${unit.name}:${unit.reminders.map(({ line }) => `${phaseAbilityKey(line.ability)}:${line.text}`).join()}`}
                className={ROW}
              >
                <p className="mb-0.5 text-xs text-dim">
                  {unit.name}
                  {unit.count > 1 ? ` ×${unit.count}` : ''}
                </p>
                {unit.reminders.map(({ line, conditions, note }) => (
                  <Line
                    key={`${line.role}:${line.text}:${line.bearer}:${phaseAbilityKey(line.ability)}`}
                    line={line}
                    conditions={conditions}
                    note={note}
                    onOpen={open}
                  />
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('py-1 text-sm text-dim', PANEL_INSET)}>Nothing to note in this phase.</p>
        )
      ) : error ? (
        <Problem className={cn('text-xs', PANEL_INSET)}>The units’ abilities could not be loaded. Try again shortly.</Problem>
      ) : (
        <Skeleton className="h-16 w-full" />
      )}
      {data && reactions.length ? (
        <>
          <h4 className={cn('pt-1 text-xs text-dim', PANEL_INSET)}>{reactionsTitle(isViewer, isActive)}</h4>
          <ul className="divide-y divide-edge border-b border-edge">
            {reactions.map(({ line, conditions, phase, units: holders }) => (
              <li key={`${phase}:${line.text}:${conditions.join()}:${phaseAbilityKey(line.ability)}`} className={ROW}>
                <p className="mb-0.5 flex justify-between gap-3 text-xs text-dim">
                  <span className="min-w-0">{holders.join(', ')}</span>
                  <span className="shrink-0">{phase === 'any' ? 'Any phase' : phaseName(phase)}</span>
                </p>
                <Line line={line} conditions={conditions} onOpen={open} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <Dialog open={Boolean(opened)} onOpenChange={(next) => (next ? null : setOpened(null))}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>{ability?.name}</DialogTitle>
            <DialogDescription>{opened && opened.role !== 'ability' ? opened.text : 'Ability'}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {ability ? (
              <DatasheetUnit.Provider value={owner}>
                <RuleText text="" name={ability.name} abilityId={ability.abilityId} vsDataId={ability.vsDataId} />
              </DatasheetUnit.Provider>
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  )
})

const reactionsTitle = (isViewer: boolean, isActive: boolean) =>
  isActive ? (isViewer ? 'In their turn' : 'In your turn') : 'Later this turn'

function Line({
  line,
  conditions,
  note,
  onOpen,
}: {
  line: PhaseLine
  conditions: readonly string[]
  note?: string
  onOpen: (line: PhaseLine) => void
}) {
  const Icon = ICON[line.role]
  const notes = [line.bearer, note, conditions.join(', or ')].filter(Boolean).join(', ')
  return (
    <button
      type="button"
      className="flex w-full items-start gap-2 py-0.5 text-left text-sm leading-snug pointer-coarse:py-1.5"
      onClick={() => onOpen(line)}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center">
        {Icon ? (
          <Icon aria-hidden className={cn('size-3.5', line.role === 'attack' ? 'text-parchment' : 'text-info')} />
        ) : (
          <span className="size-1.5 rounded-full bg-runner-hi" />
        )}
      </span>
      <span className="min-w-0">
        <span className={cn('font-medium text-bone', CARD_NAME_LINK)}>{line.text}</span>
        {notes ? <span className="text-dim"> {notes}</span> : null}
      </span>
    </button>
  )
}
