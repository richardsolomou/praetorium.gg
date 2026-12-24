import { memo } from 'react'
import { Button } from '@/components/ui/button'
import { ArrowUp } from 'lucide-react'
import { ProfileGrid } from '../../components/DatasheetProfiles'
import { combatGroupProtection, type CombatInput, type CombatTargetGroup } from '../../../core/combat'
import { combatUnitDefences } from '../../../core/combatUnit'
import type { CombatantSnapshot } from '../../../core/combatMatchup'

export const CombatDefences = memo(function CombatDefences({
  unit,
  feelNoPain,
  configured,
  onAllocateEarlier,
}: {
  unit: CombatantSnapshot | null
  feelNoPain?: number | null
  configured?: { target: CombatInput['target']; labels: readonly string[] }
  onAllocateEarlier?: (index: number) => void
}) {
  const printed = configured ?? (unit ? combatUnitDefences(unit) : null)
  const target = printed?.target ?? null
  const fnp = feelNoPain === undefined ? target?.feelNoPain : feelNoPain
  const groups = target?.groups ?? []
  const values = (group: CombatTargetGroup | undefined) => {
    const protection = group && target ? combatGroupProtection(target, group).feelNoPain : null
    const threshold = Math.min(protection ?? 7, fnp ?? 7)
    return [
      { name: 'T', value: group ? String(group.toughness) : '—' },
      { name: 'Sv', value: group ? `${group.save}+` : '—' },
      { name: 'W', value: group ? String(group.wounds) : '—' },
      { name: 'InSv', value: group?.invulnerable ? `${group.invulnerable}+` : '—' },
      { name: 'FNP', value: threshold < 7 ? `${threshold}+` : '—' },
    ]
  }
  if (groups.length < 2)
    return (
      <div className="pb-3 [&_[data-characteristic]]:rounded-none [&_[data-characteristic]]:border-0 [&_[data-characteristic]]:bg-transparent [&_[data-characteristic]]:shadow-none [&_[data-characteristic]>p:last-child]:text-xl [&_[data-characteristic]>p:last-child]:font-semibold [&_[data-slot=profile-grid]]:gap-0 [&_[data-slot=profile-grid]]:divide-x [&_[data-slot=profile-grid]]:divide-edge [&_[data-slot=profile-grid]]:rounded-lg [&_[data-slot=profile-grid]]:border [&_[data-slot=profile-grid]]:border-edge [&_[data-slot=profile-grid]]:bg-sunken">
        <ProfileGrid values={values(groups[0])} columns={5} />
      </div>
    )
  return (
    // On the page the table runs to a phone's edges, its outer columns' text on the gutter.
    <div className="phone-bleed pb-3">
      <table className="w-full table-fixed border-y border-edge text-center">
        <thead>
          <tr className="eyebrow">
            <th className="w-2/5 bleed-px-2 sm:w-1/3 py-1.5 text-left font-normal">{onAllocateEarlier ? 'Order' : 'Models'}</th>
            {values(groups[0]).map((value) => (
              <th key={value.name} className="px-1 py-1.5 font-normal last:bleed-px-1 last:pl-0!">
                {value.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group, index) => {
            const label = printed?.labels[index]
            return (
              <tr key={label ?? index} className="border-t border-edge">
                <td className="bleed-px-2 py-1.5 text-left text-xs text-dim">
                  <div className="flex min-w-0 items-center gap-1">
                    <span className="min-w-0 break-words">
                      {onAllocateEarlier ? `${index + 1}. ` : ''}
                      {/* A kind of model named after its unit says the unit once. */}
                      {label?.replace(/^(.+) · (?=\1)/, '')} ×{group.models}
                    </span>
                    {onAllocateEarlier &&
                    index > 0 &&
                    Boolean(group.character) === Boolean(groups[index - 1]!.character) &&
                    Boolean(group.damage) === Boolean(groups[index - 1]!.damage) ? (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="ml-auto shrink-0"
                        aria-label={`Allocate to ${label} earlier`}
                        onClick={() => onAllocateEarlier(index)}
                      >
                        <ArrowUp aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                </td>
                {values(group).map((value) => (
                  <td key={value.name} className="readout px-1 py-1.5 text-base last:bleed-px-1 last:pl-0!">
                    {value.value}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
})
