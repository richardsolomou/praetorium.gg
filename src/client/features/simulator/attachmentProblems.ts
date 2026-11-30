/** Whether an attached member's datasheet could not be loaded, the one attachment problem a calculation cannot work around. */
export function hasUnloadedMember(errors: readonly { message: string; unloaded?: true }[] | undefined) {
  return Boolean(errors?.some((error) => error.unloaded))
}
