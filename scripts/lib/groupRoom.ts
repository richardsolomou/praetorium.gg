type Group = { key: string; room: number; options: readonly { id: string; count: number }[] }

/**
 * The room a group the squad divides has on `unit`: beneath a model the squad fields one of, what that model holds,
 * though the group has room for every such model (a Dominion's special weapon), so one more of an option takes the
 * place of her fill; otherwise the group's own.
 */
export function groupRoom(unit: { choices: readonly Group[] }, group: Group) {
  const held = group.options.reduce((total, { count }) => total + count, 0)
  const alone = unit.choices.some(
    (parent) =>
      parent.room > 1 && parent.options.some((option) => option.count === 1 && group.key.startsWith(`${parent.key}/${option.id}/`)),
  )
  return alone && held > 0 ? Math.min(held, group.room) : group.room
}
