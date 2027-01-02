import { Crosshair } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useState } from 'react'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { BarKey } from '../../components/BarKey'
import { Problem } from '../../components/Problem'
import type { Army, Side } from '../../sides'
import { armyAction } from './armyAction'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { onTheTable } from '../../../core/battleUnits'
import { armyThreats, type Threat, threatReach } from './threats'
import { useSurvivingUnits } from './useSurvivingUnits'
import { formationLabel } from './setup/chrome'
import { tint } from './battleTints'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'

/** `token` is the stored battle whose frozen army the threats read, absent for the sample battle. */
export function ArmyThreats({
  army,
  side,
  token,
  asRow,
}: {
  army: Army
  side: Pick<Side, 'index'>
  token: string | undefined
  asRow: boolean
}) {
  const [open, setOpen] = useState(false)
  const { rows, data, error, loading } = useSurvivingUnits(army, token, open)
  if (!rows.length) return null
  const action = armyAction(asRow)

  return (
    <>
      <button
        type="button"
        className={action.className}
        onClick={() => {
          setOpen(true)
          posthog.capture('battle_threats_opened')
        }}
        aria-label={`Threats from ${army.playerName}'s army`}
      >
        {action.face(Crosshair, 'Threats', 'How far its units can reach')}
      </button>
      <BattlePromptDialog
        open={open}
        onOpenChange={setOpen}
        minimizedLabel={`${army.playerName} · Threats`}
        resumeLabel="Return to threats"
      >
        <BattleDialogContent data-army-threats size="md" className={tint(side.index).border}>
          <DialogHeader>
            <DialogTitle>Threats</DialogTitle>
            <DialogDescription>
              How far each of {army.playerName}'s units can move and then shoot, before Advance, charges and terrain.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="gap-6">
            {error instanceof RetiredRulesVersion ? (
              <p className="mb-2 text-xs text-faint">
                The datasheets for the rules version this army was played under are no longer available.
              </p>
            ) : error ? (
              <Problem className="mb-2 text-xs">The datasheets could not be loaded. Try again shortly.</Problem>
            ) : null}
            <ArmyReach rows={rows} data={data} loading={loading} />
          </DialogBody>
        </BattleDialogContent>
      </BattlePromptDialog>
    </>
  )
}

/** Worked out only once the dialog shows it, as it reads every datasheet in the army. */
function ArmyReach({
  rows,
  data,
  loading,
}: {
  rows: Parameters<typeof armyThreats>[0]
  data: Parameters<typeof armyThreats>[1]
  loading: boolean
}) {
  const threats = armyThreats(rows, data)
  const arrived = threats.filter(onTheTable)
  const waiting = threats.filter((threat) => !onTheTable(threat))
  return (
    <>
      {arrived.length ? (
        <section aria-label="On the battlefield" className="space-y-2">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-dim">
            <BarKey mark={<span className="h-1 w-5 bg-bone" />}>Move</BarKey>
            <BarKey mark={<span className="h-1 w-5 bg-info" />}>Longest range</BarKey>
          </p>
          <ThreatRows threats={arrived} loading={loading} />
        </section>
      ) : null}
      {waiting.length ? (
        <section className="space-y-2">
          <div>
            <h3 className="font-display text-lg leading-tight font-bold text-bone">Not on the battlefield</h3>
            <p className="mt-0.5 text-xs text-dim">Their reach depends on where they arrive.</p>
          </div>
          <ThreatRows threats={waiting} loading={loading} />
        </section>
      ) : null}
    </>
  )
}

function ThreatRows({ threats, loading }: { threats: readonly Threat[]; loading: boolean }) {
  const longest = Math.max(1, ...threats.map((threat) => threatReach(threat) ?? 0))
  return (
    <ul className="phone-bleed divide-y divide-edge border-y border-edge">
      {threats.map((threat) => (
        <ThreatRow key={threat.key} threat={threat} longest={longest} loading={loading} />
      ))}
    </ul>
  )
}

/** The bar shares one scale down the list, so its end is how far the unit reaches beside the others. */
function ThreatRow({ threat, longest, loading }: { threat: Threat; longest: number; loading: boolean }) {
  const { name, formation, move, range } = threat
  const reach = threatReach(threat)
  const inches = (value: number | null) => (value === null ? (loading ? '…' : '–') : `${value}"`)
  return (
    <li data-threat={name} className="bleed-px-0 py-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug font-semibold text-bone">{name}</p>
          <p className="readout mt-0.5 text-xs text-dim">
            {`Move ${inches(move)}`} · {range === null && !loading ? 'No ranged weapon' : `Range ${inches(range)}`}
          </p>
        </div>
        {onTheTable(threat) ? (
          <span className="figure shrink-0 text-2xl leading-none text-bone">
            <span className="sr-only">Reach </span>
            {inches(reach)}
          </span>
        ) : (
          <span className={`${OUTLINE_TAG} border-edge text-dim`}>{formationLabel(formation)}</span>
        )}
      </div>
      {onTheTable(threat) ? (
        <span aria-hidden className="mt-2 flex h-1 bg-edge">
          {reach === null ? null : (
            <>
              <span className="bg-bone" style={{ width: `${((move ?? 0) / longest) * 100}%` }} />
              <span className="bg-info" style={{ width: `${((range ?? 0) / longest) * 100}%` }} />
            </>
          )}
        </span>
      ) : null}
    </li>
  )
}
