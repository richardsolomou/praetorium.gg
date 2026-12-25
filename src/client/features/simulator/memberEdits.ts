import type { VsPick } from '../../../core/roster'
import { withoutUnit } from '../../../core/attachedUnits'
import type { usePicks } from '../rosters/builder/usePicks'

type Option = { entryId: string; catalogueId: string; vs?: VsPick }

type Props = {
  picks: ReturnType<typeof usePicks>
  pickIndex: number
  /** False for a roster's unit, whose members its roster gives it, and while the unit still loads. */
  editable: boolean
  options: readonly (Option & { kind: string })[] | undefined
  replacements: Readonly<Record<number, readonly Option[] | undefined>> | undefined
}

/** A unit only VS Data defines is fielded by the VS pick its option carries, as no catalogue tree builds it. */
export const optionPick = ({ entryId, catalogueId, vs }: Option) => ({ entryId, catalogueId, ...(vs ? { vs } : {}) })

/** The changes to what is attached to a combatant. */
export const memberEdits = ({ picks, pickIndex, editable, options, replacements }: Props) => ({
  removeMember: (index: number) => {
    if (!editable) return
    picks.setPicks((current) => {
      const removed = current[index]
      if (current.length < 2 || !removed) return current
      // A combatant is one unit, so whatever the removal leaves standing alone joins the unit that remains.
      const remaining = withoutUnit(current, removed.key)
      const host = remaining.find((member) => member.attachedTo === undefined) ?? remaining[0]!
      return remaining.map((member) => (member.attachedTo === undefined && member !== host ? { ...member, attachedTo: host.key } : member))
    })
  },
  addAttachment: (attachmentId: string) => {
    const option = options?.find((candidate) => candidate.entryId === attachmentId)
    const host = picks.picks[pickIndex]
    if (!editable || !option || !host || picks.picks.length >= 8) return
    const key = picks.allocateKey()
    const added = optionPick(option)
    if (option.kind === 'bodyguard') {
      picks.setPicks((current) =>
        current.length === 1 && current[0]?.key === host.key
          ? [
              { ...added, key },
              { ...host, attachedTo: key },
            ]
          : current,
      )
      return
    }
    picks.setPicks((current) =>
      current.length >= 8 || current.some((member) => member.entryId === attachmentId) || !current.some((member) => member.key === host.key)
        ? current
        : [...current, { ...added, attachedTo: host.key, key }],
    )
  },
  replaceAttachment: (index: number, replacementId: string) => {
    const option = replacements?.[index]?.find((candidate) => candidate.entryId === replacementId)
    if (!editable || !option) return
    const member = picks.picks[index]
    if (!member || member.entryId === replacementId) return
    const key = picks.allocateKey()
    picks.setPicks((current) =>
      current.map((candidate) =>
        candidate.key === member.key ? { ...optionPick(option), attachedTo: member.attachedTo, key } : candidate,
      ),
    )
  },
})
