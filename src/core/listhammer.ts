/** A Listhammer link, which opens a list on Listhammer and carries none of its text. */
export const isListhammerLink = (input: string) => /^(?:https?:\/\/)?(?:[\w-]+\.)?listhammer\.info(?:[/?#]\S*)?$/i.test(input.trim())
