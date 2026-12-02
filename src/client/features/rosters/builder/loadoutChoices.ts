import { sameWargear, wargearKey } from '../../../../core/wargearNames'
import { type LoadoutChoice, loadoutFixedCount, type LoadoutModel, type LoadoutOption, modelCount, type SpreadUpdate } from './loadoutModel'

/**
 * A VS Data card read as its choices, the way a player reads them: each model's weapons that nothing replaces, then every
 * choice in a box headed by what it allows, holding the weapons the model starts with beside the options that can take
 * their place. Options that stand in for one weapon share that weapon's box, so one offered in two places, as a
 * Lieutenant's Power Fist for his fists or his bolter, has a row in each; one that replaces several weapons at once gets
 * a box of its own that names them.
 */

/**
 * How a row is answered: `whole` the squad at once, `pick` one answer of a group with room for one, `toggle` each of a
 * single model's pieces on or off, `step` a count of the bodies or mounts holding it.
 */
export type CountedMode = 'whole' | 'pick' | 'toggle' | 'step'

export type CountedRow = { option: LoadoutOption; mode: CountedMode }

/**
 * A cap the rows under it share, said before the first press and counted as presses land, unless it is `bare`: no cap at
 * all. `label` is the place or role its rows fill, said before the text, which is empty where the label is all it says.
 */
export type CapLine = { text: string; taken: number; of: number; bare?: true; label?: string }

/** An option group, and the cap its rows share where they count. */
export type ChoiceGroup = { choice: LoadoutChoice; rows: CountedRow[]; line: CapLine | null }

/**
 * A weapon the model starts with, and how many could hold it, or the weapons a group only ever replaces together, as a
 * Boltgun and Close combat weapon, read as one. `answers` are the groups that replace it, which pressing it puts down
 * where a press can: on a lone model, or a whole squad's swap.
 */
export type Standing = { name: string; pieces?: string[]; count: number; of: number | null; answers: ChoiceGroup[] }

/**
 * One choice: the line saying what it allows, the weapons it starts with, and its options. `replacedBy` names the
 * answers elsewhere that have taken its starting weapons away, as a Lieutenant's sets do his bolter's.
 */
export type ChoiceBox = { key: string; line: CapLine; standing: Standing[]; groups: ChoiceGroup[]; replacedBy: string[] }

export type CardEntry =
  /** A weapon no choice replaces. */
  | { kind: 'carried'; name: string; count: number }
  /** A weapon only answers that replace several at once can replace, which has no box of its own. */
  | { kind: 'standing'; standing: Standing }
  | { kind: 'box'; box: ChoiceBox }

const sum = (counts: readonly number[]) => counts.reduce((total, n) => total + n, 0)
const counted = ({ name, count }: { name: string; count: number }) => (count > 1 ? `${count}× ${name}` : name)
export const listed = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** Whether a card can be drawn this way: every option on it is a VS Data option, and no model on it is itself an option. */
export const drawsCounted = (model: LoadoutModel, choices: readonly LoadoutChoice[]) =>
  model.rows.length > 0 &&
  model.members.every((member) => !member.choiceKey) &&
  model.rows.every((row) => choices.some((choice) => choice.key === row.choiceKey && choice.ownSlot && !choice.kind))

/** The squad's weapon a whole-squad answer replaces on every body that took no substitute. */
const wholeOf = (choice: LoadoutChoice, option: LoadoutOption) => Boolean(choice.uniform || option.wholeSquad)

function modeOf(choice: LoadoutChoice, option: LoadoutOption, bodies: number): CountedMode {
  if (wholeOf(choice, option)) return 'whole'
  if (choice.room <= 1) return 'pick'
  if (bodies === 1 && choice.options.every((candidate) => candidate.max <= 1)) return 'toggle'
  return 'step'
}

/** The caps a box's options share: each option's own, if all alike, and the one over them all, if any. */
function sharedCaps(choice: LoadoutChoice, ids: readonly string[], stepped: boolean) {
  const caps = (choice.caps ?? []).filter((cap) => cap.choices.some((id) => ids.includes(id)))
  const singles = caps.filter((cap) => cap.choices.length === 1)
  const all = caps.filter((cap) => ids.every((id) => cap.choices.includes(id))).toSorted((one, other) => one.max - other.max)[0]
  const each =
    ids.length > 1 && stepped && ids.every((id) => singles.some((cap) => cap.choices[0] === id && cap.each === singles[0]!.each))
      ? singles[0]!.each
      : null
  return { singles, all, each, per: caps.find((cap) => cap.perModels)?.perModels, many: ids.length > 1 }
}

/** Shared caps said once, as how many of each and how many in all. */
function capWords({ all, each, per, many }: ReturnType<typeof sharedCaps>): string | null {
  const parts = [...(each !== null ? [`${each} of each`] : []), ...(all ? [many ? `${all.each} in all` : `up to ${all.each}`] : [])]
  return parts.length ? `${parts.join(', ')}${per ? ` per ${per} models` : ''}` : null
}

function capLine(choice: LoadoutChoice, rows: readonly CountedRow[], bodies: number, holds: boolean): CapLine | null {
  const scored = rows.filter((row) => row.mode === 'step' || row.mode === 'toggle')
  if (!scored.length) return null
  const ids = scored.map((row) => row.option.id)
  const shared = sharedCaps(
    choice,
    ids,
    scored.every((row) => row.mode === 'step'),
  )
  const { singles, all, per } = shared
  const singleRoom = ids.every((id) => singles.some((cap) => cap.choices[0] === id))
    ? sum(singles.filter((cap) => ids.includes(cap.choices[0]!)).map((cap) => cap.max))
    : Infinity
  const of = Math.min(choice.room, all?.max ?? Infinity, singleRoom)
  const scale = per ? ` per ${per} models` : ''
  const taken = sum(scored.map((row) => row.option.count))
  const gone = choice.replaces ?? []
  if (gone.length) {
    const words = capWords(shared)
    const limits = words ? ` · ${words}` : ''
    // Beside the weapon it replaces, the box is one choice per model, which needs a meter only where not every model can swap.
    return holds
      ? { text: `One of these each${limits}`, taken, of, ...(of >= bodies ? { bare: true as const } : {}) }
      : { text: `In place of ${listed(gone.map(counted))}${limits}`, taken, of }
  }
  const everyBody = bodies > 1 && choice.room === bodies
  const text = all
    ? `Up to ${all.each}${ids.length > 1 ? ' of these' : ''}${scale}`
    : everyBody
      ? `${choice.optional ? 'Up to one' : 'One'}${ids.length > 1 ? ' of these' : ''} each`
      : `Up to ${of}${ids.length > 1 ? ' of these' : ''}`
  return { text, taken, of }
}

/** A line saying what a box allows, with no meter. */
export const bare = (text: string): CapLine => ({ text, taken: 0, of: 0, bare: true })

/**
 * A box with its choices' places said: beside its own line where every choice in it fills the same one. Otherwise each
 * labelled choice's line heads its own rows, after every unlabelled choice, so a label never reads as covering rows of
 * another choice: the rows under a label run only to the next label.
 */
function labelled(box: ChoiceBox): ChoiceBox {
  const labels = box.groups.map(({ choice }) => choice.slotLabel)
  const [first] = labels
  if (first && labels.every((label) => label === first)) return { ...box, line: { ...box.line, label: first } }
  if (!labels.some(Boolean)) return box
  const placed = box.groups.filter(({ choice }) => choice.slotLabel)
  return {
    ...box,
    groups: [
      ...box.groups.filter((group) => !placed.includes(group)),
      ...placed.map((group) => ({ ...group, line: { ...(group.line ?? bare('')), label: group.choice.slotLabel! } })),
    ],
  }
}

/**
 * The lines a group in a box says over its rows: `head` above them all, naming its place, and `cap` above the rows it
 * counts. One line says both, unless rows it does not count, as a whole-squad swap, come between them.
 */
export function groupLines({ line, rows }: ChoiceGroup): { head: CapLine | null; cap: CapLine | null } {
  if (!line?.label) return { head: null, cap: line }
  const parted = Boolean(line.text && rows.some((row) => row.mode !== 'step' && row.mode !== 'toggle'))
  return parted ? { head: { ...bare(''), label: line.label }, cap: { ...line, label: undefined } } : { head: line, cap: null }
}

/** How many copies of `name` one answer replaces where `gone` names it alone, as a counted set, or within a named set. */
function copiesIn(gone: { name: string; count: number }, name: string) {
  const set = gone.name.match(/^(\d+)×?\s+(.+)$/)
  if (sameWargear(gone.name, name)) return gone.count
  if (set && sameWargear(set[2]!, name)) return gone.count * Number(set[1])
  return gone.name.split(' and ').some((part) => sameWargear(part, name)) ? gone.count : 0
}

/**
 * Each choice with what it replaces named as the model's card lists it: a counted set, as a Termite's "2 Combi-bolter",
 * or a named set, as a Dreadnought's "Armoured Feet and Ballistus Missile Launcher", read as the pieces the card holds.
 * Only where the set is every copy of its pieces the models started with, so a piece also held on its own stays where it
 * was; and decided once for the card, so every choice replacing the same set reads it alike.
 */
function asListed(model: LoadoutModel, choices: readonly LoadoutChoice[]) {
  const onCard = (name: string) => model.fixed.find((piece) => sameWargear(piece.name, name))
  const bodies = modelCount(model, choices)
  // What the models started with: what they hold now and what every answer taken replaced.
  const started = (name: string) =>
    loadoutFixedCount(model, onCard(name)!, choices) +
    choices.reduce(
      (total, choice) =>
        total +
        choice.options.reduce((taken, option) => taken + option.count, 0) *
          (choice.replaces ?? []).reduce((copies, gone) => copies + copiesIn(gone, name), 0),
      0,
    )
  const whole = (name: string, each: number) => Boolean(onCard(name)) && started(name) === bodies * each
  return (choice: LoadoutChoice): LoadoutChoice => {
    if (!choice.replaces?.length || choice.replaces.every((gone) => onCard(gone.name))) return choice
    return {
      ...choice,
      replaces: choice.replaces.flatMap((gone) => {
        const set = gone.name.match(/^(\d+)×?\s+(.+)$/)
        const parts = gone.name.split(' and ')
        if (onCard(gone.name)) return [gone]
        const each = set ? gone.count * Number(set[1]) : gone.count
        if (set && whole(set[2]!, each)) return [{ ...gone, name: set[2]!, count: each }]
        // The set's points go with its first piece, so the set costs what it did.
        if (parts.length > 1 && parts.every((name) => whole(name, gone.count)))
          return parts.map((name, at) => ({ ...gone, name, points: at ? 0 : gone.points }))
        return [gone]
      }),
    }
  }
}

/** Every weapon nothing replaces and every choice of the card, in the order the model holds its weapons, add-ons last. */
export function choiceCard(model: LoadoutModel, choices: readonly LoadoutChoice[]): CardEntry[] {
  const bodies = modelCount(model, choices)
  const keys = [...new Set(model.rows.map((row) => row.choiceKey))]
  const asCard = asListed(model, choices)
  const groups: ChoiceGroup[] = keys
    .flatMap((key) => choices.filter((choice) => choice.key === key && !choice.kind))
    .map((offered) => {
      const choice = asCard(offered)
      const rows = choice.options.map((option) => ({ option, mode: modeOf(choice, option, bodies) }))
      return { choice, rows, line: null }
    })
  const replacing = (name: string) => groups.filter(({ choice }) => choice.replaces?.some((piece) => sameWargear(piece.name, name)))
  const answered = ({ choice }: ChoiceGroup) => choice.options.some((option) => option.count > 0)
  // A group whose every weapon nothing else replaces is a choice of its own, those weapons its standing answer.
  const sole = (group: ChoiceGroup) =>
    Boolean(group.choice.replaces?.length) && group.choice.replaces!.every((piece) => replacing(piece.name).length === 1)
  const standingOf = (piece: LoadoutModel['fixed'][number]): Standing => {
    const count = loadoutFixedCount(model, piece, choices)
    const answers = replacing(piece.name)
    const away = sum(
      answers.map(({ choice }) => {
        const taken = sum(choice.options.map((option) => option.count))
        return taken * (choice.replaces?.find((gone) => sameWargear(gone.name, piece.name))?.count ?? 0)
      }),
    )
    return { name: piece.name, count, of: count + away > 1 ? count + away : null, answers }
  }
  const boxes = new Map<string, ChoiceBox>()
  const boxOf = (group: ChoiceGroup) => [...boxes.values()].find((box) => box.groups.some(({ choice }) => choice === group.choice))
  const entries: CardEntry[] = []
  const place = (unlabelled: ChoiceBox) => {
    if (boxes.has(unlabelled.key)) return
    const box = labelled(unlabelled)
    boxes.set(box.key, box)
    entries.push({ kind: 'box', box })
  }
  // Answers taken outside a box that took its starting weapons away.
  const takenAway = (pieces: readonly string[], inside: readonly ChoiceGroup[]) =>
    bodies > 1
      ? []
      : groups
          .filter((group) => !inside.includes(group) && answered(group))
          .filter(({ choice }) => choice.replaces?.some((gone) => pieces.some((name) => sameWargear(gone.name, name))))
          .flatMap(({ choice }) => choice.options.filter((option) => option.count > 0).map((option) => option.name))
  const swapLine = (inside: readonly ChoiceGroup[]) =>
    inside.length === 1 && capLine(inside[0]!.choice, inside[0]!.rows, bodies, true)
      ? capLine(inside[0]!.choice, inside[0]!.rows, bodies, true)!
      : bare(inside.some(({ rows }) => rows.some((row) => row.mode === 'step')) ? 'One of these each' : 'One of these')

  for (const piece of model.fixed) {
    const replacers = replacing(piece.name)
    if (!replacers.length) {
      entries.push({ kind: 'carried', name: piece.name, count: loadoutFixedCount(model, piece, choices) })
      continue
    }
    const own = replacers.find(sole)
    if (own) {
      if (!boxOf(own)) {
        const pieces = own.choice.replaces!.map((gone) => gone.name)
        const held = model.fixed.filter((candidate) => pieces.some((name) => sameWargear(candidate.name, name))).map(standingOf)
        const per = (name: string) => own.choice.replaces!.find((gone) => sameWargear(gone.name, name))?.count ?? 1
        // Weapons a group only replaces together are one answer: the model holds them all, or what takes their place.
        const sets = Math.min(...held.map((one) => Math.floor(one.count / per(one.name))))
        const together: Standing =
          held.length === 1
            ? held[0]!
            : {
                name: held.map((one) => one.name).join(' and '),
                pieces: held.map((one) => one.name),
                count: sets,
                of: held[0]!.of,
                answers: [own],
              }
        // What the model holds beyond what the answer takes stays, as a Telemon's second projector beside its guns.
        const kept = held.length > 1 ? held.filter((one) => one.count > sets * per(one.name)) : []
        // A whole squad's swap with a few substitutes is one choice for the squad, then a line counting the few.
        const few = own.rows.some((row) => row.mode === 'whole') && own.rows.some((row) => row.mode === 'step')
        place({
          key: own.choice.key,
          line: few ? bare('One of these') : swapLine([own]),
          standing: [together],
          groups: [few ? { ...own, line: capLine(own.choice, own.rows, bodies, false) } : own],
          replacedBy: takenAway(pieces, [own]),
        })
        for (const one of kept) entries.push({ kind: 'carried', name: one.name, count: one.count - sets * per(one.name) })
      }
    } else {
      // Groups that stand in for this weapon alone share its box; those replacing it with others come after their last weapon.
      const alone = replacers.filter(({ choice }) => choice.replaces!.length === 1)
      if (alone.length)
        place({
          key: `weapon:${piece.name}`,
          line: swapLine(alone),
          standing: [standingOf(piece)],
          groups: alone.map((group) => ({ ...group, line: alone.length > 1 ? capLine(group.choice, group.rows, bodies, true) : null })),
          replacedBy: takenAway([piece.name], alone),
        })
      else entries.push({ kind: 'standing', standing: standingOf(piece) })
    }
    for (const group of replacers) {
      if (boxOf(group) || sole(group) || group.choice.replaces!.length === 1) continue
      const pieces = group.choice.replaces!.map((gone) => gone.name)
      const last = model.fixed.findLastIndex((held) => pieces.some((name) => sameWargear(held.name, name)))
      if (model.fixed[last] !== piece) continue
      place({
        key: group.choice.key,
        line: capLine(group.choice, group.rows, bodies, false) ?? bare(`In place of ${listed(group.choice.replaces!.map(counted))}`),
        standing: [],
        groups: [group],
        replacedBy: [],
      })
    }
  }
  const rest = groups.filter((group) => !boxOf(group))
  const lone = rest.filter(({ choice, rows }) => choice.addsOnly && rows.length === 1 && rows[0]!.mode === 'pick')
  for (const group of rest.filter((candidate) => !lone.includes(candidate))) {
    const { choice, rows } = group
    const picks = rows.every((row) => row.mode === 'pick')
    const line =
      capLine(choice, rows, bodies, false) ??
      bare(
        choice.replaces?.length && !choice.addsOnly
          ? `In place of ${listed(choice.replaces.map(counted))}`
          : picks && choice.optional
            ? 'Up to one of these'
            : 'One of these',
      )
    place({ key: choice.key, line, standing: [], groups: [group], replacedBy: [] })
  }
  // Wargear each taken or not on its own shares one box, as a Land Raider's hunter-killer missile and storm bolter.
  if (lone.length) place({ key: 'optional', line: bare('Optional'), standing: [], groups: lone, replacedBy: [] })
  // What the model always holds comes first, then what it chooses.
  return [...entries.filter((entry) => entry.kind !== 'box'), ...entries.filter((entry) => entry.kind === 'box')]
}

/**
 * The places of the weapons a model on a card of its own starts with, as its card shows them: a weapon standing in
 * labelled boxes only, with no copy carried outside a box or in a box without a label, is in each of those boxes' places.
 */
export function standingPlaces(model: LoadoutModel, choices: readonly LoadoutChoice[]) {
  const card = choiceCard(model, choices)
  const loose = new Set(
    card
      .flatMap((entry) =>
        entry.kind === 'carried' && entry.count > 0
          ? [entry.name]
          : entry.kind === 'standing' && entry.standing.count > 0
            ? (entry.standing.pieces ?? [entry.standing.name])
            : [],
      )
      .map((name) => wargearKey(name)),
  )
  // `null` marks a weapon that also stands in a box without a label.
  const places = new Map<string, string[] | null>()
  for (const entry of card) {
    if (entry.kind !== 'box') continue
    const labels = entry.box.groups.map(({ choice }) => choice.slotLabel)
    const named = entry.box.line.label ? [entry.box.line.label] : labels.every(Boolean) ? (labels as string[]) : null
    for (const standing of entry.box.standing.filter((one) => one.count > 0))
      for (const name of standing.pieces ?? [standing.name]) {
        const key = wargearKey(name)
        // A box whose answers can replace only some of a stack, as a Malcador's two of seven heavy bolters, is not where
        // the rest are.
        // Only the room each box has left and open: a taken answer holds its place with what it gave, and a box a shared
        // limit has closed offers no option with room.
        const room = entry.box.groups.reduce((total, { choice }) => {
          const open = choice.options.some((option) => option.max > option.count)
          const left = open ? choice.room - choice.options.reduce((taken, option) => taken + option.count, 0) : 0
          return total + Math.max(0, left) * (choice.replaces?.find((gone) => sameWargear(gone.name, name))?.count ?? 0)
        }, 0)
        const now = places.get(key)
        places.set(key, now === null || !named || standing.count > room ? null : [...new Set([...(now ?? []), ...named])])
      }
  }
  return (name: string) => {
    const key = wargearKey(name)
    return loose.has(key) ? [] : (places.get(key) ?? [])
  }
}

/** The answers pressing `optionId` gives, in order: first putting down any other answer that took one of the same weapons. */
export function stepsFor(group: ChoiceGroup, optionId: string, entries: readonly CardEntry[]): [string, string][] {
  const gone = group.choice.replaces ?? []
  const others = entries.flatMap((entry) =>
    entry.kind === 'box' ? entry.box.groups : entry.kind === 'standing' ? entry.standing.answers : [],
  )
  const clear = [...new Set(others)]
    .filter(({ choice }) => choice !== group.choice && choice.options.some((option) => option.count > 0))
    .filter(({ choice }) => choice.replaces?.some((piece) => gone.some((name) => sameWargear(piece.name, name.name))))
    .map(({ choice }): [string, string] => [choice.key, ''])
  return [...clear, [group.choice.key, optionId]]
}

/** The answers that give a starting weapon back: every answer now taken that replaced it. */
export const putBackSteps = (standing: Standing): [string, string][] =>
  standing.answers
    .filter(({ choice }) => choice.options.some((option) => option.count > 0))
    .map(({ choice }): [string, string] => [choice.key, ''])

/** The counts one more of `option` leaves, where its group has room and nothing else gives way; else none. */
export function oneMore(choice: LoadoutChoice, option: LoadoutOption): SpreadUpdate {
  const substitutes = choice.options.some((candidate) => candidate.wholeSquad)
  const pooled = choice.options.filter((candidate) => !substitutes || !candidate.wholeSquad).map((candidate) => candidate.id)
  return (counts) => {
    const taken = sum(pooled.map((id) => counts[id] ?? 0))
    if ((counts[option.id] ?? 0) >= option.max || taken >= choice.room) return null
    return { ...counts, [option.id]: (counts[option.id] ?? 0) + 1 }
  }
}

export const oneLess =
  (option: LoadoutOption): SpreadUpdate =>
  (counts) =>
    (counts[option.id] ?? 0) > 0 ? { ...counts, [option.id]: (counts[option.id] ?? 0) - 1 } : null

/** The squad putting its whole-squad answer down, back to the weapon it replaced, leaving any substitutes standing. */
export const wholeSquadDown =
  (choice: LoadoutChoice): SpreadUpdate =>
  (counts) => {
    const whole = choice.options.filter((candidate) => wholeOf(choice, candidate) && (counts[candidate.id] ?? 0) > 0)
    return whole.length ? { ...counts, ...Object.fromEntries(whole.map((candidate) => [candidate.id, 0])) } : null
  }

/** The squad taking `option` whole, or putting its whole-squad answer down, which leaves any substitutes standing. */
export const wholeSquad =
  (choice: LoadoutChoice, option: LoadoutOption): SpreadUpdate =>
  (counts) => {
    const whole = choice.options.filter((candidate) => wholeOf(choice, candidate)).map((candidate) => candidate.id)
    const cleared = Object.fromEntries(whole.map((id) => [id, 0]))
    return (counts[option.id] ?? 0) > 0 ? { ...counts, ...cleared } : { ...counts, ...cleared, [option.id]: choice.room }
  }

/** A group of models moving from one weapon to another together, as a squad's two plasma gunners taking meltaguns. */
export const moveTo =
  (from: string, to: string): SpreadUpdate =>
  (counts) =>
    from !== to && (counts[from] ?? 0) > 0 ? { ...counts, [from]: 0, [to]: (counts[to] ?? 0) + counts[from]! } : null

/**
 * One more of an option, leaving the unit to say whether it has room: an option's own maximum counts what the unit holds
 * now, so it reads none left for a specialist that is only moving from one form to the other.
 */
export const oneAdded =
  (optionId: string): SpreadUpdate =>
  (counts) => ({ ...counts, [optionId]: (counts[optionId] ?? 0) + 1 })

/**
 * A specialist: an answer that takes a model of its own, offered as a swap, an add-on or both; `form` is the one taken,
 * and `most` how many the unit has room for.
 */
export type Special = {
  option: LoadoutOption
  swap?: ChoiceGroup
  addOn?: ChoiceGroup
  form: 'swap' | 'addOn' | null
  most: number
  /** Whether a limit counts it among the swapped weapons. */
  counted: boolean
  /** The places of the choices offering it, said on its row where the specialists share none. */
  label?: string
}

/**
 * A squad whose weapon swap and add-ons each model answers only one of, as a Tempestus Command Squad, read model by model:
 * those keeping the weapon, groups swapping it for another weapon, and each specialist once, though its option may be
 * offered both as a swap and on top of the weapon. `addOns` are the boxes the specialists stand for.
 */
export type SquadLoadout = {
  key: string
  swap: ChoiceGroup
  weapon: { name: string; count: number }
  weapons: CountedRow[]
  specials: Special[]
  header: CapLine
  /** The place or role the specialists fill, where every choice offering one fills the same. */
  specialsLabel?: string
  addOns: string[]
}

/**
 * What the squad's swaps allow, said over them: their shared caps and, where those caps hold all of them, a meter that
 * counts the specialists a limit names with them.
 */
function swapHeader(weapon: string, choice: LoadoutChoice, weapons: readonly CountedRow[], specials: readonly Special[]): CapLine {
  const shared = sharedCaps(
    choice,
    weapons.map((row) => row.option.id),
    true,
  )
  const among = specials.filter((special) => special.counted)
  const words = capWords(shared)
  const text = `In place of ${weapon}${words ? ` · ${words}${among.length ? `, counting ${listed(among.map(({ option }) => option.name))}` : ''}` : ''}`
  if (!shared.all) return bare(text)
  const taken =
    sum(weapons.filter((row) => shared.all!.choices.includes(row.option.id)).map((row) => row.option.count)) +
    sum(
      among.map(
        ({ option, form, swap, addOn }) =>
          (form === 'swap' ? swap : form === 'addOn' ? addOn : undefined)?.rows.find((row) => row.option.id === option.id)?.option.count ??
          0,
      ),
    )
  return { text, taken, of: shared.all.max }
}

/** The squad's swap read model by model, where its card has one; `special` tells a specialist from a plain weapon. */
export function squadLoadout(card: readonly CardEntry[], bodies: number, special: (option: LoadoutOption) => boolean): SquadLoadout | null {
  if (bodies < 2) return null
  const boxes = card.flatMap((entry) => (entry.kind === 'box' ? [entry.box] : []))
  for (const box of boxes) {
    const swap = box.groups[0]
    if (box.standing.length !== 1 || box.groups.length !== 1 || !swap!.rows.every((row) => row.mode === 'step')) continue
    const partners = boxes.filter(
      (other) =>
        other.groups.length === 1 && other.groups[0]!.choice.addsOnly && swap!.choice.oneWith?.includes(other.groups[0]!.choice.key),
    )
    if (!partners.length) continue
    const addOns = partners.map((partner) => partner.groups[0]!)
    const weapons = swap!.rows.filter((row) => !special(row.option))
    const ids = weapons.map((row) => row.option.id)
    // A limit naming a specialist with the swapped weapons counts it among them, as a cyclone among heavy weapons.
    const among = (option: LoadoutOption, group: ChoiceGroup | undefined) =>
      (group?.choice.joint ?? [])
        .filter(({ choices }) => choices.includes(option.id) && ids.some((id) => choices.includes(id)))
        .map(({ max }) => max)
    const offered = [...swap!.rows.filter((row) => special(row.option)), ...addOns.flatMap(({ rows }) => rows)].map((row) => row.option)
    const specials = [...new Map(offered.map((option) => [option.id, option])).values()].map((option): Special => {
      const inSwap = swap!.rows.find((row) => row.option.id === option.id)
      const addOn = addOns.find(({ rows }) => rows.some((row) => row.option.id === option.id))
      const held = addOn?.rows.find((row) => row.option.id === option.id)!.option.count
      const shared = [...among(option, inSwap && swap!), ...among(option, addOn)]
      const form = inSwap && inSwap.option.count > 0 ? 'swap' : held ? 'addOn' : null
      // It says the place of the form it is taken in, or untaken, of the form a press takes: the add-on where it has one.
      const label = (form === 'swap' ? swap! : (addOn ?? swap!)).choice.slotLabel
      return {
        ...(label ? { label } : {}),
        option,
        ...(inSwap ? { swap: swap! } : {}),
        ...(addOn ? { addOn } : {}),
        form,
        // A limit shared with the swaps holds at the unit's size whatever is taken, where an option's own `max` shrinks as
        // the swaps fill it.
        most: shared.length
          ? Math.min((addOn ?? swap!).choice.room, ...shared)
          : Math.max(
              ...[inSwap, addOn?.rows.find((row) => row.option.id === option.id)].flatMap((row) =>
                row ? [Math.max(row.option.max, row.option.count)] : [],
              ),
            ),
        counted: shared.length > 0,
      }
    })
    // A specialist offered both ways is one model whose form is switched, which several of it could not say.
    if (specials.some(({ swap: inSwap, addOn, most }) => inSwap && addOn && most > 1)) return null
    // An add-on's bearer keeps the weapon, so it is counted among the specialists, not those only holding the weapon.
    const bearers = sum(addOns.flatMap(({ rows }) => rows.map((row) => row.option.count)))
    const header = swapHeader(box.standing[0]!.name, swap!.choice, weapons, specials)
    const offering = [...new Set(specials.flatMap((one) => [one.swap, one.addOn].flatMap((group) => group ?? [])))]
    const [specialsLabel] = offering.map(({ choice }) => choice.slotLabel)
    return {
      key: box.key,
      swap: swap!,
      weapon: { name: box.standing[0]!.name, count: box.standing[0]!.count - bearers },
      weapons,
      specials,
      header: box.line.label ? { ...header, label: box.line.label } : header,
      ...(specialsLabel && offering.every(({ choice }) => choice.slotLabel === specialsLabel) ? { specialsLabel } : {}),
      addOns: partners.map((partner) => partner.key),
    }
  }
  return null
}

/** How a row tells itself apart from the same option a card offers elsewhere, by `choiceKey/optionId`. */
export type TwinNote = { form: string; taken: string | null; rules: boolean }

/**
 * Each row of an option the card offers both in place of a weapon and on top of what the model holds, as a Tempestus
 * Scion's Medi-pack: which form it is, what holds it when another form is taken, and whether it says the option's rules.
 * The add-on gives all a swap does and keeps the weapons, so it says them unless a swap is the form taken.
 */
export function twinNotes(card: readonly CardEntry[]): Map<string, TwinNote> {
  const groups = card.flatMap((entry) => (entry.kind === 'box' ? entry.box.groups : []))
  const weapons = (group: ChoiceGroup) => (group.choice.addsOnly ? [] : (group.choice.replaces ?? []).map(counted))
  const notes = new Map<string, TwinNote>()
  for (const group of groups) {
    for (const { option } of group.rows) {
      const offering = groups.filter(({ rows }) => rows.some((row) => row.option.id === option.id))
      const addOn = offering.find(({ choice }) => choice.addsOnly)
      const swaps = offering.filter((other) => weapons(other).length)
      if (!addOn || !swaps.length || (group !== addOn && !swaps.includes(group))) continue
      const kept = listed([...new Set(swaps.flatMap(weapons))])
      const held = offering.find(({ rows }) => rows.some((row) => row.option.id === option.id && row.option.count > 0))
      const elsewhere = held && held !== group && (held === addOn || swaps.includes(held)) ? held : undefined
      notes.set(`${group.choice.key}/${option.id}`, {
        form: group === addOn ? `Keeps ${kept}` : `Without ${listed(weapons(group))}`,
        taken: elsewhere ? `Already taken, ${elsewhere === addOn ? `keeping ${kept}` : `without ${listed(weapons(elsewhere))}`}` : null,
        rules: (held ?? addOn) === group,
      })
    }
  }
  return notes
}
