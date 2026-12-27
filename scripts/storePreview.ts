import { execFile } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { isEntryPoint } from './lib/entryPoint'
import { storeDevice } from './lib/store/device'
import { openAsPreviewPlayer, STORE_SCENES } from './lib/store/shots'

/** The sizes App Store Connect takes for a portrait preview. */
const SIZES = { iphone: [886, 1920], ipad: [1200, 1600] } as const
/** Six scenes of this length stay inside the 15 to 30 seconds a preview may last. */
const SCENE_SECONDS = 4.5

if (isEntryPoint(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { device: { type: 'string' }, out: { type: 'string' }, size: { type: 'string' } },
  })
  const size = SIZES[values.size as keyof typeof SIZES]
  if (!values.device || !values.out || !size)
    throw new Error(
      'Usage: tsx scripts/storePreview.ts --device "<agent-device command>" --out <video.mp4> --size iphone|ipad [scene to record again…]',
    )
  const clips = `${values.out}.scenes`
  mkdirSync(clips, { recursive: true })
  const device = storeDevice(values.device)
  await openAsPreviewPlayer(device)
  const files: string[] = []
  for (const { name, open, play } of STORE_SCENES) {
    const file = path.resolve(clips, `${name}.mp4`)
    files.push(file)
    if (positionals.length && !positionals.includes(name)) continue
    await open(device)
    await device.record(file, () => play(device))
    console.log(file)
  }
  const [width, height] = size
  const scenes = files.map(
    (_, index) =>
      // Finding the next control leaves the screen still for seconds, so stills shrink and each scene opens and ends on a held frame.
      `[${index}:v]fps=30,mpdecimate=max=15,setpts=N/30/TB,fps=30,scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,` +
      `tpad=start_mode=clone:start_duration=0.7:stop_mode=clone:stop_duration=${SCENE_SECONDS},trim=duration=${SCENE_SECONDS},setpts=PTS-STARTPTS[v${index}]`,
  )
  const joined = `${files.map((_, index) => `[v${index}]`).join('')}concat=n=${files.length}[video]`
  await promisify(execFile)('ffmpeg', [
    ...['-v', 'error', '-y', ...files.flatMap((file) => ['-i', file])],
    // The App Store turns away a preview with no sound track, so this one is silent.
    ...['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'],
    ...['-filter_complex', [...scenes, joined].join(';'), '-map', '[video]', '-map', `${files.length}:a`, '-shortest'],
    ...[
      '-c:v',
      'libx264',
      '-profile:v',
      'high',
      '-level',
      '4.0',
      '-pix_fmt',
      'yuv420p',
      '-b:v',
      '11M',
      '-maxrate',
      '12M',
      '-bufsize',
      '12M',
    ],
    ...['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', values.out],
  ])
  console.log(values.out)
}
