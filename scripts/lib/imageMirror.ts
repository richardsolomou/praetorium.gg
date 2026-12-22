// scripts/mirrorImages.ts runs before CI installs dependencies, so this imports nothing outside Node.
const DIGEST = /@(sha256:[0-9a-f]{64})$/

export function imageDigest(reference: string) {
  const digest = DIGEST.exec(reference)?.[1]
  if (!digest) throw new Error(`${reference} is not pinned to a digest`)
  return digest
}

/** The mirror's copy of a pinned image: its repository's last path segment under the mirror, at the same digest. */
export function mirroredImage(reference: string, mirror: string) {
  const name = reference.replace(DIGEST, '').split('/').at(-1)!.split(':')[0]
  return `${mirror}/${name}@${imageDigest(reference)}`
}

/**
 * Where to copy a pinned image from, in order. Public ECR's copies of Docker Hub images answer a multi-platform copy with
 * 429s, so Google's Docker Hub mirror goes first; a digest names the same bytes in any registry that has it.
 */
export function copySources(reference: string) {
  const ecr = /^public\.ecr\.aws\/(?:docker\/)?(.+)$/.exec(reference)?.[1]
  return ecr ? [`mirror.gcr.io/${ecr}`, reference] : [reference]
}

/** Every image a Dockerfile's FROM lines name, leaving out earlier stages. */
export function baseImages(dockerfile: string) {
  const stages = new Set<string>()
  const images = new Set<string>()
  for (const [, image = '', stage] of dockerfile.matchAll(/^FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)) {
    if (!stages.has(image.toLowerCase())) images.add(image)
    if (stage) stages.add(stage.toLowerCase())
  }
  return [...images]
}

/**
 * The images to pull, with any that `overrides` (CI's JSON `SERVICE_IMAGES`) replaces by name. A replacement must name the
 * same digest, so a mirror changes where an image comes from and never what it is.
 */
export function servedImages<T extends Record<string, string>>(images: T, overrides: string | undefined): T {
  if (!overrides) return images
  const replacements: Record<string, unknown> = JSON.parse(overrides)
  return Object.fromEntries(
    Object.entries(images).map(([name, reference]) => {
      const replacement = replacements[name]
      if (replacement === undefined) return [name, reference]
      if (typeof replacement !== 'string' || !DIGEST.test(replacement) || imageDigest(replacement) !== imageDigest(reference)) {
        throw new Error(`SERVICE_IMAGES.${name} must name ${reference}'s digest`)
      }
      return [name, replacement]
    }),
  ) as T
}
