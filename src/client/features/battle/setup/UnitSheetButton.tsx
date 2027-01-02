import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { attachedUnits } from '../../../../core/attachedUnits'
import type { UnitState } from '../../../../core/battle'
import type { BattleView } from '../../../../core/battleView'
import { ControlTooltip } from '../../../components/ControlTooltip'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../../components/Dialog'
import type { Army, Side } from '../../../sides'
import { useDialogOverHistoryDialog } from '../../../useHistoryDialog'
import { ArmyLoadout } from '../ArmyLoadout'
import { PatrolLoadout } from '../PatrolLoadout'
import { useUnitSheets } from '../unitSheets'
import { fadeX } from '../../../scrollEdges'

const sheetId = (army: Army, unit: UnitState) => `${army.playerId}|${unit.key}`

/** Opens a unit's datasheet in the step's `UnitSheetDialog`; nothing where the list has none to read. */
export function UnitSheetButton({ army, unit }: { army: Army; unit: UnitState }) {
  const [, open] = useDialogOverHistoryDialog()
  const { readable } = useUnitSheets(army)
  if (!attachedUnits(army.units, unit.key).some(readable)) return null
  return (
    <ControlTooltip label="Datasheet">
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 text-faint hover:text-bone"
        aria-label={`${unit.name} datasheet`}
        onClick={() => open(sheetId(army, unit))}
      >
        <BookOpen aria-hidden />
      </Button>
    </ControlTooltip>
  )
}

/** Beside the list rather than in a row, which leaves the list as soon as either player ticks its unit off while the list is filtered. */
export function UnitSheetDialog({ view, sides }: { view: BattleView; sides: readonly Side[] }) {
  const [value, , close] = useDialogOverHistoryDialog()
  for (const army of sides.flatMap((side) => side.armies)) {
    const unit = army.units.find((candidate) => sheetId(army, candidate) === value)
    if (unit) return <OpenUnitSheet view={view} army={army} unit={unit} onClose={close} />
  }
  return null
}

/** With a tab for each character who joined the unit. */
function OpenUnitSheet({ view, army, unit, onClose }: { view: BattleView; army: Army; unit: UnitState; onClose: () => void }) {
  const { patrol, patrolSheet, readable } = useUnitSheets(army)
  const units = attachedUnits(army.units, unit.key).filter(readable)
  const [first] = units
  if (!first) return null
  const sheet = (member: UnitState) => {
    const patrolUnit = patrolSheet(member)
    return patrolUnit ? (
      <PatrolLoadout catalogueId={army.roster!.built!.catalogueId} sheet={patrolUnit} patrol={patrol} unit={member} />
    ) : (
      <ArmyLoadout army={army} unit={member} battle={view} token={view.token} />
    )
  }
  return (
    <Dialog history={false} open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent data-unit-sheet size="md">
        <DialogHeader>
          <DialogTitle>{first.name}</DialogTitle>
        </DialogHeader>
        <DialogBody className="p-0">
          {units.length > 1 ? (
            <Tabs defaultValue={first.key} className="flex-col gap-0">
              <TabsList
                ref={fadeX}
                aria-label="Datasheets"
                className="m-3 h-10! w-[calc(100%-1.5rem)] justify-start overflow-x-auto sm:w-fit sm:max-w-[calc(100%-1.5rem)]"
              >
                {units.map((member) => (
                  <TabsTrigger key={member.key} value={member.key} className="flex-auto px-3">
                    {member.name}
                  </TabsTrigger>
                ))}
              </TabsList>
              {units.map((member) => (
                <TabsContent key={member.key} value={member.key}>
                  {sheet(member)}
                </TabsContent>
              ))}
            </Tabs>
          ) : (
            sheet(first)
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
