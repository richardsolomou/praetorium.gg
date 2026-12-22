// Public ECR and Docker Hub refuse anonymous pulls once GitHub's shared runner addresses use up their quota, so CI pulls
// pinned images from GHCR copies, which the workflow token reads and writes. Each digest is copied once, unchanged, and
// files keep the source references, so Dependabot still bumps them.
//
//   node scripts/mirrorImages.ts services                  sets the `images` output: the local stack's images, as copies
//   node scripts/mirrorImages.ts dockerfile <from> <to>    writes <from> to <to> with each pinned base image as its copy
//
// IMAGE_MIRROR names the GHCR prefix, and Docker must be signed in to it. An image the mirror can't serve keeps its source
// reference, so a GHCR failure leaves the pull as it was. Runs with Node's own type stripping, before dependencies install.
import { execFile } from 'node:child_process'
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { baseImages, imageDigest, mirroredImage } from './lib/imageMirror.ts'
import { serviceImages } from './lib/localServices.ts'

const execute = promisify(execFile)
const mirror = process.env.IMAGE_MIRROR
if (!mirror) throw new Error('IMAGE_MIRROR must name the GHCR prefix, such as ghcr.io/owner/repository-mirror')

const present = (reference: string) =>
  execute('docker', ['buildx', 'imagetools', 'inspect', '--raw', reference]).then(
    () => true,
    () => false,
  )

/** The reference to pull for `source`: its GHCR copy, copied now if missing, or `source` itself if that fails. */
async function served(source: string) {
  const copy = mirroredImage(source, mirror!)
  if (await present(copy)) return copy
  // A tag per digest keeps every copy a pinned reference still names, and imagetools copies a lone source byte for byte.
  const tag = `${copy.replace(/@.*/, '')}:${imageDigest(source).replace(':', '-')}`
  for (const wait of [0, 15_000, 60_000]) {
    await delay(wait)
    try {
      await execute('docker', ['buildx', 'imagetools', 'create', '--tag', tag, source], { maxBuffer: 16_000_000 })
      if (await present(copy)) {
        console.error(`Copied ${source} to ${tag}`)
        return copy
      }
    } catch (error) {
      console.error(`Copying ${source} to ${tag} failed: ${(error as { stderr?: string }).stderr?.trim() || String(error)}`)
    }
  }
  console.error(`::warning::GHCR has no copy of ${source}, so it is pulled from its source`)
  return source
}

const [command, ...paths] = process.argv.slice(2)
if (command === 'services') {
  const entries = await Promise.all(Object.entries(serviceImages).map(async ([name, source]) => [name, await served(source)]))
  const images = JSON.stringify(Object.fromEntries(entries))
  console.error(`Service images: ${images}`)
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `images=${images}\n`)
  else console.log(images)
} else if (command === 'dockerfile' && paths.length === 2) {
  const [from, to] = paths as [string, string]
  let dockerfile = await readFile(from, 'utf8')
  for (const image of baseImages(dockerfile)) {
    if (!/@sha256:[0-9a-f]{64}$/.test(image)) {
      console.error(`::warning::${from} names ${image} without a digest, so it is pulled from its source`)
      continue
    }
    const pulled = await served(image)
    console.error(`${image} -> ${pulled}`)
    dockerfile = dockerfile.replaceAll(image, pulled)
  }
  await writeFile(to, dockerfile)
} else {
  throw new Error('Usage: node scripts/mirrorImages.ts services | dockerfile <from> <to>')
}
