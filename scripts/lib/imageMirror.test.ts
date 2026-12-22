import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { baseImages, copySources, mirroredImage, servedImages } from './imageMirror'

const digest = `sha256:${'a'.repeat(64)}`

// The deploy copies only digest-pinned base images to GHCR; an unpinned one goes back to public ECR's throttled pulls.
test("pins every Dockerfile.node base image to a digest the deploy's GHCR copy can serve", () => {
  const images = baseImages(readFileSync(new URL('../../Dockerfile.node', import.meta.url), 'utf8'))
  expect(images.length).toBeGreaterThan(0)
  for (const image of images) expect(image).toMatch(/^public\.ecr\.aws\/\S+@sha256:[0-9a-f]{64}$/)
})

test('lets SERVICE_IMAGES change where an image comes from but never which digest it is', () => {
  const images = { postgres: `public.ecr.aws/docker/library/postgres:19.0-alpine@${digest}` }
  expect(servedImages(images, JSON.stringify({ postgres: `ghcr.io/owner/mirror/postgres@${digest}` }))).toEqual({
    postgres: `ghcr.io/owner/mirror/postgres@${digest}`,
  })
  expect(() => servedImages(images, JSON.stringify({ postgres: `ghcr.io/owner/mirror/postgres@sha256:${'b'.repeat(64)}` }))).toThrow()
  expect(() => servedImages(images, JSON.stringify({ postgres: 'ghcr.io/owner/mirror/postgres:latest' }))).toThrow()
})

test("names the GHCR copy by repository and digest, and copies from Google's mirror before public ECR", () => {
  const valkey = `public.ecr.aws/valkey/valkey:9.2.1-alpine@${digest}`
  expect(mirroredImage(valkey, 'ghcr.io/owner/mirror')).toBe(`ghcr.io/owner/mirror/valkey@${digest}`)
  expect(copySources(valkey)).toEqual([`mirror.gcr.io/valkey/valkey:9.2.1-alpine@${digest}`, valkey])
  const node = `public.ecr.aws/docker/library/node:24-bookworm-slim@${digest}`
  expect(copySources(node)).toEqual([`mirror.gcr.io/library/node:24-bookworm-slim@${digest}`, node])
  expect(copySources(`mirror.gcr.io/centrifugo/centrifugo:v6@${digest}`)).toEqual([`mirror.gcr.io/centrifugo/centrifugo:v6@${digest}`])
})
