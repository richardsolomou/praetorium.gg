import { describe, expect, it } from 'vitest'
import type { Attachment, AttachmentLimits } from './attach'
import { joinableUnits } from './attachmentOptions'
import { attachmentRows } from './attachmentRows'

const leader = (targets: string[]): Attachment => ({ kind: 'leader', targets })
const support = (targets: string[]): Attachment => ({ kind: 'support', targets })

const pick = (key: number, attachedTo?: number) => ({ key, attachedTo })
const unit = (name: string, attachment: Attachment | null = null, attachmentLimits?: AttachmentLimits) => ({
  name,
  attachment,
  attachmentLimits,
})

describe('joinableUnits', () => {
  const squad = ['Intercessor Squad']
  const roomy = { leader: 2, support: 1, categories: {} }

  it('offers only the units a leader names, however they are cased or spaced', () => {
    const units = [unit('Captain', leader([' intercessor squad '])), unit('Intercessor Squad'), unit('Terminator Squad')]
    expect(joinableUnits([pick(0), pick(1), pick(2)], units, 0)).toEqual([{ key: 1, name: 'Intercessor Squad' }])
  })

  it.each([
    ['keeps a second leader away from a unit that is already led', leader(squad), [leader(squad)], undefined, false],
    ['offers a second leader when the bodyguard allows two', leader(squad), [leader(squad)], roomy, true],
    ['stops offering leaders when the bodyguard limit is reached', leader(squad), [leader(squad), leader(squad)], roomy, false],
    ['still offers support to a unit that is already led', support(squad), [leader(squad)], undefined, true],
    ['keeps a second support away from a unit that is already supported', support(squad), [support(squad)], undefined, false],
    ['offers nothing for a unit that cannot attach at all', null, [], undefined, false],
  ])('%s', (_title, joiner, attached, limits, offered) => {
    const picks = [pick(0), pick(1), ...attached.map((_, index) => pick(index + 2, 1))]
    const units = [
      unit('Captain', joiner),
      unit('Intercessor Squad', null, limits),
      ...attached.map((attachment) => unit('Lieutenant', attachment)),
    ]
    expect(joinableUnits(picks, units, 0)).toEqual(offered ? [{ key: 1, name: 'Intercessor Squad' }] : [])
  })

  it('offers nothing to a unit that has already joined one', () => {
    expect(joinableUnits([pick(0, 1), pick(1)], [unit('Captain', leader(squad)), unit('Intercessor Squad')], 0)).toEqual([])
  })

  it('offers nothing while the price has not caught up with the picks', () => {
    expect(joinableUnits([pick(0)], [], 0)).toEqual([])
  })
})

describe('attachmentRows', () => {
  it.each([
    ['one attachment', leader, 'Leading', 'Leader'],
    ['a supporting unit, as support', support, 'Supporting', 'Support'],
  ])('states both sides of %s', (_title, attach, joining, hosting) => {
    const picks = [pick(0, 1), pick(1)]
    const units = [unit('Captain', attach(['Intercessor Squad'])), unit('Intercessor Squad')]

    expect(attachmentRows(picks, units, 0)).toEqual([{ label: joining, name: 'Intercessor Squad', action: 'Remove', detach: 0 }])
    expect(attachmentRows(picks, units, 1)).toEqual([{ label: hosting, name: 'Captain', action: 'Detach', detach: 0 }])
  })

  it('lists every unit standing with the host', () => {
    const picks = [pick(0, 2), pick(1, 2), pick(2)]
    const units = [
      unit('Captain', leader(['Intercessor Squad'])),
      unit('Servitors', support(['Intercessor Squad'])),
      unit('Intercessor Squad'),
    ]

    expect(attachmentRows(picks, units, 2)).toEqual([
      { label: 'Leader', name: 'Captain', action: 'Detach', detach: 0 },
      { label: 'Support', name: 'Servitors', action: 'Detach', detach: 1 },
    ])
  })

  it('says nothing about a pick attached to a unit the price has not returned', () => {
    expect(attachmentRows([pick(0, 9)], [unit('Captain', leader([]))], 0)).toEqual([])
  })
})
