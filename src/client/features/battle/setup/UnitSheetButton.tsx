import { BookOpen } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { UnitState } from '../../../../core/battle'
import type { BattleView } from '../../../../core/battleView'
import { ControlTooltip } from '../../../components/ControlTooltip'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../../components/Dialog'
import type { Army } from '../../../sides'
import { ArmyLoadout } from '../ArmyLoadout'
import { PatrolLoadout } from '../PatrolLoadout'
import { useUnitSheets } from '../unitSheets'

/** Opens the datasheet of a unit, with a tab for each character who joined it, or nothing where the list has none to read. */
export function UnitSheetButton({ view, army, members }: { view: BattleView; army: Army; members: readonly UnitState[] }) {
  const [open, setOpen] = useState(false)
  const { patrol, patrolSheet, readable } = useUnitSheets(army)
  const units = members.filter(readable)
  const [first] = units
  if (!first) return null
  const sheet = (unit: UnitState) => {
    const patrolUnit = patrolSheet(unit)
    return patrolUnit ? (
      <PatrolLoadout catalogueId={army.roster!.built!.catalogueId} sheet={patrolUnit} patrol={patrol} unit={unit} />
    ) : (
      <ArmyLoadout army={army} unit={unit} battle={view} token={view.token} />
    )
  }
  return (
    <>
      <ControlTooltip label="Datasheet">
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-faint hover:text-bone"
          aria-label={`${first.name} datasheet`}
          onClick={() => setOpen(true)}
        >
          <BookOpen aria-hidden />
        </Button>
      </ControlTooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-unit-sheet size="md">
          <DialogHeader>
            <DialogTitle>{first.name}</DialogTitle>
          </DialogHeader>
          <DialogBody className="p-0">
            {units.length > 1 ? (
              <Tabs defaultValue={first.key} className="flex-col gap-0">
                <TabsList
                  aria-label="Datasheets"
                  className="m-3 h-10! w-[calc(100%-1.5rem)] justify-start overflow-x-auto sm:w-fit sm:max-w-[calc(100%-1.5rem)]"
                >
                  {units.map((unit) => (
                    <TabsTrigger key={unit.key} value={unit.key} className="flex-auto px-3">
                      {unit.name}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {units.map((unit) => (
                  <TabsContent key={unit.key} value={unit.key}>
                    {sheet(unit)}
                  </TabsContent>
                ))}
              </Tabs>
            ) : (
              sheet(first)
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}
