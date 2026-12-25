// Free of dependencies, so `scripts/vsDataPin.ts` runs on plain Node in CI, without an install.

export type ReleasePin = { release: string; asset: string; revision: string }

export type ReleaseArchive = ReleasePin & { repository: string }

/** One release, and one for each earlier rules version under the same project. */
export type ReleasePins = ReleaseArchive & { earlier?: readonly ReleasePin[] }

/** Its own release first. */
export function releasesOf({ repository, release, asset, revision, earlier = [] }: ReleasePins): ReleaseArchive[] {
  return [
    { repository, release, asset, revision },
    ...earlier.map((pin) => ({ repository, release: pin.release, asset: pin.asset, revision: pin.revision })),
  ]
}
