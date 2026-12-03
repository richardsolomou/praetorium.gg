import { useQuery } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import type { RosterConversionRecord } from '../../../core/rosterConversions'
import { rosterConversionQuery } from '../../queries'
import { countLabel } from '../../text'

const NAMED = 5

type Conversion = RosterConversionRecord & { convertedAt: number }
/** A run of the line, and the pick whose card it selects. */
type Part = { text: string; pick?: number }

/** A unit's name as its owner: a plural name such as Custodian Wardens takes the apostrophe alone. */
const possessive = (name: string) => (name.endsWith('s') ? `${name}’` : `${name}’s`)

/** The line speaks for the list as the move left it, so a save since then retires it. */
export const conversionShown = (conversion: Pick<Conversion, 'convertedAt'>, savedAt: number | undefined) =>
  savedAt === undefined || savedAt <= conversion.convertedAt

/**
 * Where a pick the record names is now. The record counts picks as the move left them, which is the list as it opened, so
 * each is the session key its pick was given then and follows it through edits; once a list is taken in whole
 * (`takenIn`), keys number another list and nothing is found.
 */
export function conversionPick(picks: readonly { key: number }[], key: number, takenIn: number) {
  if (takenIn) return undefined
  const at = picks.findIndex((pick) => pick.key === key)
  return at < 0 ? undefined : at
}

/**
 * The list as this session opened it, which is what the record speaks for: its save date decides whether the line shows,
 * so an autosave later in the session keeps it and reopening after one ends it, and its picks' entry IDs tell a name the
 * record holds from the ID its writer stored where the retired rules could not name a datasheet.
 */
export function useOpenedList(updatedAt: number | undefined, picks: readonly { entryId: string }[]) {
  const [opened] = useState(() => ({ savedAt: updatedAt, entryIds: picks.map((pick) => pick.entryId) }))
  return opened
}

/** What the line reads from the list as it is now. */
export type LineContext = {
  rulesVersion: string
  /** The name of the unit at a recorded pick, while the list still holds it. */
  unitName: (pick: number) => string | undefined
  /** A force disposition's name, where the list's faction still has it. */
  dispositionName: (id: string) => string | undefined
  /** The name the list's price gives a saved datasheet it can no longer build. */
  retiredName: (entryId: string) => string | undefined
  /** The entry ID of each pick as the list opened, which the record's picks count. */
  entryIds: readonly (string | undefined)[]
  /** The force disposition the list plays now and the ones it may choose, as its header reads them; undefined until priced. */
  playing?: { disposition: string | null; choices: readonly string[] }
}

/**
 * What the move changed: things to choose again, a cleared force disposition, then each kept unit whose points changed.
 * A unit no longer available is named only, as it has no card to open; an Enhancement, wargear or the Warlord opens the
 * card of the unit holding it. Units that kept the loadout they were built with (`carried`) are left out.
 */
export function conversionLine(
  conversion: Conversion,
  { rulesVersion, unitName, dispositionName, retiredName, entryIds, playing }: LineContext,
): Part[] {
  const { units, enhancements, wargear, detachments, warlord } = conversion.repick
  // Never an ID. The writer stores a datasheet's entry ID as its name where the retired rules could not name it, so a name
  // equal to its pick's entry ID (any pick's, for a unit the record names without one) takes the name the list's price
  // gives the datasheet, which may itself echo the ID, else what it was.
  const unit = (name: string, pick?: number) => {
    if (pick === undefined ? !entryIds.includes(name) : entryIds[pick] !== name) return name
    const priced = retiredName(name)
    return priced && priced !== name ? priced : 'a retired unit'
  }
  const disposition = (id: string | null) => (id ? (dispositionName(id) ?? 'a retired force disposition') : 'none')
  const onCard = (pick: number, text: string): Part => (unitName(pick) ? { text, pick } : { text })
  const held = (pick: number, name: string) => {
    const holder = unitName(pick)
    return holder ? { text: `${possessive(holder)} ${name}`, pick } : { text: name }
  }
  const repick: Part[] = [
    ...units.map(({ name }) => ({ text: unit(name) })),
    ...enhancements.map(({ pick, name }) => held(pick, name)),
    ...wargear.map(({ pick, name }) => onCard(pick, `${possessive(unitName(pick) ?? unit(name, pick))} wargear`)),
    // A Detachment the writer could not name holds its own ID as its name.
    ...detachments.map(({ id, name }) => ({ text: name === id ? 'a retired Detachment' : name })),
    ...(warlord ? [onCard(warlord.pick, `Warlord (${unit(warlord.name, warlord.pick)})`)] : []),
  ]
  const points = conversion.points.map(
    ({ pick, name, models, before, after }) => `${unit(name, pick)} ${countLabel(models, 'model')} ${before} → ${after} pts`,
  )
  // One cap across both lists: what to pick again comes first, and the count follows whatever was named last.
  const namedRepick = repick.slice(0, NAMED)
  const namedPoints = points.slice(0, NAMED - namedRepick.length)
  const more = repick.length + points.length - namedRepick.length - namedPoints.length
  const line: Part[] = [{ text: `Moved to ${rulesVersion}.` }]
  if (namedRepick.length) {
    line.push({ text: ' Re-pick: ' })
    namedRepick.forEach((part, at) => line.push(...(at ? [{ text: ', ' }] : []), part))
    line.push({ text: more > 0 && !namedPoints.length ? `, and ${more} more.` : '.' })
  }
  // Only a change the record holds is told, so two stored blanks say nothing whatever either version played by default.
  // What the list plays now is the header's alone: the one it plays, or none chosen from several.
  const { dispositionBefore, dispositionAfter } = conversion
  if (playing && dispositionBefore !== dispositionAfter && playing.disposition !== dispositionBefore) {
    const now = playing.disposition
    const after = now ? disposition(now) : playing.choices.length > 1 ? 'none chosen' : 'none'
    line.push({ text: ` Force disposition: ${disposition(dispositionBefore)} → ${after}.` })
  }
  if (namedPoints.length) line.push({ text: ` ${namedPoints.join('; ')}${more > 0 ? `; and ${more} more` : ''}.` })
  return line.length > 1 ? line : []
}

/** What moving this list from a retired rules version changed, until the list is next saved. */
export function RosterConversionChanges({
  rosterId,
  savedAt,
  onSelectUnit,
  ...context
}: LineContext & {
  rosterId: string
  /** When the list as opened was saved. */
  savedAt: number | undefined
  /** Opens the card of the unit at a recorded pick. */
  onSelectUnit: (pick: number) => void
}) {
  const { data: conversion } = useQuery(rosterConversionQuery(rosterId))
  if (!conversion || !conversionShown(conversion, savedAt)) return null
  const line = conversionLine(conversion, context)
  if (!line.length) return null
  // Each run is keyed by where it starts in the line's text, as separators repeat.
  const starts = line.map((_part, at) => line.slice(0, at).reduce((length, before) => length + before.text.length, 0))
  return (
    <p data-roster-conversion className="mt-1 text-xs text-discarded">
      {line.map((part, at) => (
        <Fragment key={starts[at]}>
          {part.pick === undefined ? (
            part.text
          ) : (
            <button type="button" className="underline hover:text-bone" onClick={() => onSelectUnit(part.pick!)}>
              {part.text}
            </button>
          )}
        </Fragment>
      ))}
    </p>
  )
}
