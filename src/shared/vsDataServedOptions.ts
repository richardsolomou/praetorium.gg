import type { VsDataUnit } from './vsData'

type Per = 'carrier' | { models: number } | null | undefined
type Counts = Readonly<Record<string, number>>
/** A roster option as the release and the construction file both record it, by VS Data id. */
type OptionRecord = {
  id: string
  data: {
    carrier?: string
    per?: Per
    choose: { min: number; max: number }
    choices: readonly string[]
    replaces?: Counts
    caps?: readonly { choices: readonly string[]; max: number; per?: Per }[]
  }
}
/** What a unit's own record says of its options: limits across them and each one's starting choices. */
type UnitOptionData = {
  optionGroups?: readonly { max: number; per?: Per; options: readonly { option: string; choices?: readonly string[] }[] }[]
  defaults?: Readonly<Record<string, Counts>>
}
type Names = { model: (id: string) => string; wargear: (id: string) => string }

const perModels = (per: Per) => (per && per !== 'carrier' ? { perModels: per.models } : {})

/**
 * One unit's options as a served unit holds them (`VsDataUnit.options`), its models and wargear named: the shape the
 * reference page and the canonical catalogue word alike, whether read from a release or from the construction file.
 */
export function servedOptions(records: readonly OptionRecord[], unit: UnitOptionData | undefined, names: Names): VsDataUnit['options'] {
  const counted = (counts: Counts) => Object.entries(counts).map(([id, count]) => [names.wargear(id), count] as [string, number])
  const byId = new Map<string, VsDataUnit['options'][number]>()
  const options = records.map(({ id, data }) => {
    const option: VsDataUnit['options'][number] = {
      ...(data.carrier ? { carrier: names.model(data.carrier) } : {}),
      ...perModels(data.per),
      choose: { min: data.choose.min, max: data.choose.max },
      choices: data.choices.map(names.wargear),
      ...(data.replaces ? { replaces: counted(data.replaces) } : {}),
      ...(data.caps
        ? { caps: data.caps.map((cap) => ({ choices: cap.choices.map(names.wargear), max: cap.max, ...perModels(cap.per) })) }
        : {}),
    }
    byId.set(id, option)
    return option
  })
  // An option whose choices a fuller option of the same models also offers, replacing what it replaces and more, also takes
  // the place of what that option gives every model, as a Voidreaver's blaster takes a shuriken rifle's: a choice its caps
  // hold back is a swap of its own.
  for (const [at, { data }] of records.entries()) {
    const via = records.flatMap(({ data: fuller }) => {
      const replaced = Object.entries(data.replaces ?? {})
      const more = Object.entries(fuller.replaces ?? {})
      const covers =
        fuller !== data &&
        fuller.carrier === data.carrier &&
        replaced.length > 0 &&
        more.length > replaced.length &&
        replaced.every(([id, count]) => fuller.replaces?.[id] === count) &&
        data.choices.every((choice) => fuller.choices.includes(choice))
      if (!covers) return []
      const capped = new Set((fuller.caps ?? []).flatMap((cap) => cap.choices))
      const given = fuller.choices.filter((choice) => !data.choices.includes(choice) && !capped.has(choice))
      return given.length ? [{ choices: given.map(names.wargear), replaces: counted(fuller.replaces!) }] : []
    })
    if (via.length) options[at]!.via = via
  }
  // A limit for every so many of the unit's models on choices across its options, as a Voidreaver squad's one blaster or
  // shredder in five, is each option's cap, marked as shared where it counts the others' choices too.
  for (const group of unit?.optionGroups ?? []) {
    if (!group.per || group.per === 'carrier') continue
    for (const member of group.options) {
      const option = byId.get(member.option)
      if (!option) continue
      option.caps = [
        ...(option.caps ?? []),
        {
          choices: member.choices?.map(names.wargear) ?? option.choices,
          max: group.max,
          perModels: group.per.models,
          ...(group.options.length > 1 ? { shared: true as const } : {}),
        },
      ]
    }
  }
  for (const [id, defaults] of Object.entries(unit?.defaults ?? {})) {
    const option = byId.get(id)
    if (option) option.defaults = counted(defaults)
  }
  return options
}
