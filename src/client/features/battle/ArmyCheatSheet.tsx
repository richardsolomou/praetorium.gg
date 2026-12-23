import { useQuery } from '@tanstack/react-query'
import { ScrollText } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Phase } from '../../../core/battlePhases'
import { cheatSheet } from '../../../core/cheatSheet'
import { DialogBody, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { RetiredRulesVersion } from '../../offline/offlineRefusal'
import { combatantDatasheetsQuery } from '../../queries'
import type { Army, Side } from '../../sides'
import { CheatSheetCards, CheatSheetSkeleton } from '../rosters/CheatSheetCards'
import { BattleDialogContent, BattlePromptDialog } from './BattlePromptDialog'
import { tint } from './battleTints'
import { survivingUnits } from './threats'

/**
 * What an army's surviving units do in each phase, the one the battle is in marked. `phase` is absent once the battle is
 * over, and `token` for the sample battle, which is stored nowhere.
 */
export function ArmyCheatSheet({ army, side, token, phase }: { army: Army; side: Side; token: string | undefined; phase?: Phase }) {
  const [open, setOpen] = useState(false)
  const built = army.roster?.built
  const { rows, request } = useMemo(() => survivingUnits(army.units, built?.picks), [army.units, built?.picks])
  const reads = request.pickIndices.length > 0
  const { data, error } = useQuery({
    // The same read as Threats, so opening one after the other asks once.
    ...combatantDatasheetsQuery({
      catalogueId: built?.catalogueId ?? '',
      detachmentIds: built?.detachmentIds ?? [],
      ...request,
      fielded: true,
      fieldedAt: army.roster?.fieldedAt,
      ...(token && army.rosterSeq ? { battle: { token, playerId: army.playerId, rosterSeq: army.rosterSeq } } : {}),
    }),
    enabled: open && reads,
  })
  const units = useMemo(() => cheatSheet(rows, data), [rows, data])
  // A list frozen before battles kept loadouts has no datasheets to read.
  if (!built || !reads) return null
  return (
    <>
      <Button
        variant="secondary"
        size="xs"
        onClick={() => {
          setOpen(true)
          posthog.capture('battle_cheat_sheet_opened', { own_army: side.isViewer, phase: phase ?? null })
        }}
        aria-label={`Cheat sheet for ${army.playerName}'s army`}
      >
        <ScrollText aria-hidden /> Cheat sheet
      </Button>
      <BattlePromptDialog
        open={open}
        onOpenChange={setOpen}
        minimizedLabel={`${army.playerName} · Cheat sheet`}
        resumeLabel="Return to cheat sheet"
      >
        <BattleDialogContent data-army-cheat-sheet size="lg" className={tint(side.index).border}>
          <DialogHeader>
            <DialogTitle>Cheat sheet</DialogTitle>
            <DialogDescription>What {army.playerName}'s surviving units do in each phase.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            {error instanceof RetiredRulesVersion ? (
              <p className="text-sm text-dim">The datasheets for the rules version this army was played under are no longer available.</p>
            ) : error && !data ? (
              <Problem className="text-sm">The datasheets could not be loaded. Try again shortly.</Problem>
            ) : data ? (
              <CheatSheetCards
                units={units}
                catalogueId={built.catalogueId}
                picks={built.picks ?? []}
                {...(phase ? { now: { phase, ownTurn: side.isActive } } : {})}
              />
            ) : (
              <CheatSheetSkeleton />
            )}
          </DialogBody>
        </BattleDialogContent>
      </BattlePromptDialog>
    </>
  )
}
