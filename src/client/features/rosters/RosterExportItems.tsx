import { Dices, FileText, LoaderCircle, type LucideIcon } from 'lucide-react'
import type { RowMenuParts } from '../../components/RowMenus'
import type { RosterExportFormat } from './RosterExportDialog'

/** A roster menu's exports. One runs at a time, so another pressed meanwhile does nothing rather than open over it. */
export function RosterExportItems({
  Item,
  patrol,
  disabled,
  busy,
  preparing,
  onExport,
}: {
  Item: RowMenuParts['Item']
  patrol: boolean
  disabled?: boolean
  /** Any export is being prepared, of this roster or another. */
  busy: boolean
  /** The export of this roster being prepared. */
  preparing: RosterExportFormat | undefined
  onExport: (format: RosterExportFormat) => void
}) {
  const item = (format: RosterExportFormat, Icon: LucideIcon, label: string) => (
    <Item
      disabled={disabled}
      aria-busy={preparing === format || undefined}
      onClick={() => {
        if (!busy) onExport(format)
      }}
    >
      {preparing === format ? <LoaderCircle className="animate-spin" /> : <Icon />} {label}
    </Item>
  )
  return (
    <>
      {item('readable', FileText, 'Export as text')}
      {/* A Combat Patrol has no Tabletop Simulator file. */}
      {patrol ? null : item('ros', Dices, 'Export to Tabletop Simulator')}
    </>
  )
}
