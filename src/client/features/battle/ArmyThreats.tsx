import { useQuery } from '@tanstack/react-query'
import { Crosshair } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { combatantDatasheetsQuery } from '../../queries'
import type { Army, Side } from '../../sides'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { onTheTable } from '../../../core/battle'
import { armyThreats, survivingUnits, threatReach } from './threats'
import { formationLabel } from './setup/chrome'
import { tint } from './battleTints'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'

/** The opponent's surviving units by how far they reach, so a player need not open each datasheet in turn. */
/** `token` is the stored battle whose frozen army the threats read, absent for the sample battle. */
export function ArmyThreats({ army, side, token }: { army: Army; side: Side; token: string | undefined }) {
  const [open, setOpen] = useState(false)
  const built = army.roster?.built
  const { rows, request } = survivingUnits(army.units, built?.picks)
  const query = combatantDatasheetsQuery({
    catalogueId: built?.catalogueId ?? '',
    detachmentIds: built?.detachmentIds ?? [],
    ...request,
    fielded: true,
    fieldedAt: army.roster?.fieldedAt,
    ...(token && army.rosterSeq ? { battle: { token, playerId: army.playerId, rosterSeq: army.rosterSeq } } : {}),
  })
  const reads = request.pickIndices.length > 0
  const { data, error, isPending } = useQuery({ ...query, enabled: open && reads })
  if (!rows.length) return null
  const threats = armyThreats(rows, data)
  const loading = reads && isPending

  return (
    <>
      <Button
        variant="secondary"
        size="xs"
        onClick={() => {
          setOpen(true)
          posthog.capture('battle_threats_opened')
        }}
        aria-label={`Threats from ${army.playerName}'s army`}
      >
        <Crosshair aria-hidden /> Threats
      </Button>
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
              {army.playerName}'s surviving units, sorted by Move plus their longest ranged weapon. Range includes what a rule that always
              applies adds, such as a leader's. Advance, charges, terrain and abilities used during play are not counted, and a unit in
              strategic reserves or a transport has no total until it is on the battlefield.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {error instanceof RetiredRulesVersion ? (
              <p className="mb-2 text-xs text-faint">
                The datasheets for the rules version this army was played under are no longer available.
              </p>
            ) : error ? (
              <Problem className="mb-2 text-xs">The datasheets could not be loaded. Try again shortly.</Problem>
            ) : null}
            {/* On a phone the table runs to the dialog's edges, its first and last columns' text on the dialog's padding. */}
            <div className="phone-bleed">
              <table className="w-full border-collapse border-y border-edge text-sm">
                <thead>
                  <tr className="border-b border-edge text-left text-xs text-dim">
                    <th scope="col" className="bleed-px-2 py-1.5 font-normal">
                      Unit
                    </th>
                    <th scope="col" className="w-14 px-2 py-1.5 text-right font-normal">
                      Move
                    </th>
                    <th scope="col" className="w-14 px-2 py-1.5 text-right font-normal">
                      Range
                    </th>
                    <th scope="col" className="w-14 bleed-px-2 py-1.5 text-right font-medium text-bone">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {threats.map((threat) => (
                    <tr key={threat.key} data-threat={threat.name} className="border-b border-edge last:border-0 hover:bg-raised">
                      <th scope="row" className="bleed-px-2 py-2 text-left font-normal">
                        <span className="mr-1.5">{threat.name}</span>
                        {/* Off the table it reaches nothing until it arrives, so it shows where it is in place of a total. */}
                        {onTheTable(threat) ? null : (
                          <span className={`${OUTLINE_TAG} border-edge text-dim`}>{formationLabel(threat.formation)}</span>
                        )}
                      </th>
                      <Inches value={threat.move} loading={loading} />
                      <Inches value={threat.range} loading={loading} />
                      <Inches value={threatReach(threat)} loading={loading} strong />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </DialogBody>
        </BattleDialogContent>
      </BattlePromptDialog>
    </>
  )
}

function Inches({ value, loading, strong = false }: { value: number | null; loading: boolean; strong?: boolean }) {
  return (
    <td className={`readout px-2 py-2 text-right last:bleed-px-2 ${strong ? 'font-medium text-bone' : 'text-dim'}`}>
      {value === null ? (loading ? '…' : '–') : `${value}"`}
    </td>
  )
}
