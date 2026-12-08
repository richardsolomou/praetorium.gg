// Free of dependencies, so `scripts/vsDataPin.ts` runs on plain Node in CI, without an install.

/** A release of a release source's project, by tag and the archive's name and SHA-256. */
export type ReleasePin = { release: string; asset: string; revision: string }

/** One release archive, by everything `fetchReleaseInto` downloads and checks it by. */
export type ReleaseArchive = ReleasePin & { repository: string }

/** A release source's pins: its own release, and one for each earlier rules version under the same project. */
export type ReleasePins = ReleaseArchive & { earlier?: readonly ReleasePin[] }

/** Every release a release source pins: its own, then each earlier one under the same project. */
export function releasesOf({ repository, release, asset, revision, earlier = [] }: ReleasePins): ReleaseArchive[] {
  return [
    { repository, release, asset, revision },
    ...earlier.map((pin) => ({ repository, release: pin.release, asset: pin.asset, revision: pin.revision })),
  ]
}
