import type { SealedEventAdmission, SealedEventVisibility } from '../../../core/sealedEvent'
import { Choice } from '../../components/Choice'

type Access = { visibility: SealedEventVisibility; admission: SealedEventAdmission }

export function AccessFields({
  value,
  listed,
  disabled,
  onChange,
}: {
  value: Access
  listed: string
  disabled: boolean
  onChange: (change: Partial<Access>) => void
}) {
  return (
    <>
      <Choice
        label="Who can find it"
        value={value.visibility}
        columns={2}
        options={[
          { value: 'public', name: 'Public', detail: listed },
          { value: 'private', name: 'Private link', detail: 'Only people you send it to.' },
        ]}
        disabled={disabled}
        onChange={(visibility) => onChange({ visibility })}
      />
      <Choice
        label="Who gets in"
        value={value.admission}
        columns={2}
        options={[
          { value: 'automatic', name: 'Anyone who joins' },
          { value: 'approval', name: 'You approve' },
        ]}
        disabled={disabled}
        onChange={(admission) => onChange({ admission })}
      />
    </>
  )
}
