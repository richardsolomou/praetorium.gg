import type { Attachment, HostRole } from './attach'

type KeyedPick = { key: number; attachedTo?: number }
type AttachableUnit = { name: string; attachment: Attachment | null; joinRole?: HostRole }

export type AttachmentRow = { label: string; name: string; action: string; detach: number }

/** Frozen battle rosters keep a joined unit's kind only in these words, so they are data as well as copy. */
export const ATTACHMENT_LABELS = {
  leader: { joining: 'Leading', hosting: 'Leader' },
  support: { joining: 'Supporting', hosting: 'Support' },
} as const satisfies Record<Attachment['kind'], { joining: string; hosting: string }>

export const joiningKind = (label: string): Attachment['kind'] | undefined =>
  label === ATTACHMENT_LABELS.leader.joining ? 'leader' : label === ATTACHMENT_LABELS.support.joining ? 'support' : undefined

/** The place it takes in its host, else its own role; a unit joined as part of another reads as its Support. */
export const attachmentLabels = (unit: { attachment?: Attachment | null; joinRole?: HostRole }) =>
  ATTACHMENT_LABELS[(unit.joinRole ?? unit.attachment?.kind) === 'leader' ? 'leader' : 'support']

export function attachmentRows(
  picks: readonly KeyedPick[],
  units: readonly (AttachableUnit | undefined)[],
  index: number,
): AttachmentRow[] {
  const pick = picks[index]
  const unit = units[index]
  if (!pick || !unit) return []

  const rows: AttachmentRow[] = []
  if (pick.attachedTo !== undefined) {
    const host = units[picks.findIndex((candidate) => candidate.key === pick.attachedTo)]
    if (host) {
      rows.push({
        label: attachmentLabels(unit).joining,
        name: host.name,
        action: 'Remove',
        detach: index,
      })
    }
  }

  for (const [at, candidate] of picks.entries()) {
    const attached = units[at]
    if (candidate.attachedTo !== pick.key || !attached) continue
    rows.push({
      label: attachmentLabels(attached).hosting,
      name: attached.name,
      action: 'Detach',
      detach: at,
    })
  }
  return rows
}
