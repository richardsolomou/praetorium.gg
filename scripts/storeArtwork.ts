import { mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'
import { isEntryPoint } from './lib/entryPoint'

/** A phone's middle and width, in shares of the artwork, and its tilt in degrees. */
type Phone = { shot: string; x: number; y: number; width: number; tilt: number }
type Artwork = { width: number; height: number; mark: number; phones: Phone[] }

/**
 * The stores crop these to fit a screen, so the name stays inside each one's safe area: the middle 1646×661 of the header and the
 * middle 2168×1030 of the search results. `mark` is the logo's share of the width.
 */
const ARTWORK: Record<string, Artwork> = {
  header: {
    width: 3840,
    height: 1646,
    mark: 0.057,
    phones: [
      { shot: '01-battle', x: 0.055, y: 0.36, width: 0.15, tilt: -8 },
      { shot: '03-matchups', x: 0.945, y: 0.36, width: 0.15, tilt: 8 },
      { shot: '02-deployment', x: 0.2, y: 0.62, width: 0.155, tilt: 4 },
      { shot: '06-threats', x: 0.8, y: 0.62, width: 0.155, tilt: -4 },
    ],
  },
  'search-results': {
    width: 3840,
    height: 2560,
    mark: 0.073,
    phones: [
      { shot: '04-roster', x: 0.385, y: 0.03, width: 0.165, tilt: -3 },
      { shot: '05-simulator', x: 0.615, y: 0.03, width: 0.165, tilt: 3 },
      { shot: '02-deployment', x: 0.105, y: 0.5, width: 0.165, tilt: -6 },
      { shot: '06-threats', x: 0.895, y: 0.5, width: 0.165, tilt: 6 },
      { shot: '01-battle', x: 0.385, y: 0.97, width: 0.165, tilt: 3 },
      { shot: '03-matchups', x: 0.615, y: 0.97, width: 0.165, tilt: -3 },
    ],
  },
  'feature-graphic': {
    width: 1024,
    height: 500,
    mark: 0.066,
    phones: [
      { shot: '01-battle', x: 0.05, y: 0.32, width: 0.15, tilt: -8 },
      { shot: '03-matchups', x: 0.95, y: 0.32, width: 0.15, tilt: 8 },
      { shot: '02-deployment', x: 0.185, y: 0.72, width: 0.155, tilt: 4 },
      { shot: '06-threats', x: 0.815, y: 0.72, width: 0.155, tilt: -4 },
    ],
  },
}

const embedded = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString('base64')}`

function artworkPage({ width, height, mark, phones }: Artwork, shots: string) {
  const size = (share: number) => `${Math.round(share * width)}px`
  const frames = phones.map(
    ({ shot, x, y, width: phone, tilt }) =>
      `<img src="${embedded(path.join(shots, `${shot}.png`), 'image/png')}" style="left:${x * 100}%;top:${y * 100}%;width:${size(phone)};` +
      `border-radius:${size(phone * 0.13)};border:${size(0.0012)} solid #3a454c;transform:translate(-50%,-50%) rotate(${tilt}deg)">`,
  )
  return `<!doctype html><style>
    @font-face { font-family: Name; src: url(${embedded('node_modules/@fontsource/barlow/files/barlow-latin-700-normal.woff2', 'font/woff2')}) }
    @font-face { font-family: Line; src: url(${embedded('node_modules/@fontsource/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-600-normal.woff2', 'font/woff2')}) }
    body { margin: 0; width: ${width}px; height: ${height}px; position: relative; overflow: hidden; background: #0f1113 }
    img { position: absolute; filter: brightness(.88); box-shadow: 0 ${size(0.006)} ${size(0.02)} #000 }
    main { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: #e7ece9 }
    h1 { margin: 0; display: flex; align-items: center; gap: ${size(mark * 0.4)}; font: ${size(mark * 0.72)} Name; letter-spacing: .05em }
    h1 svg { width: ${size(mark)}; height: ${size(mark)} }
    p { margin: ${size(mark * 0.25)} 0 0; font: ${size(mark * 0.4)} Line; color: #a6b0ae }
    b { font-weight: inherit; color: #9fd3a9 }
  </style>${frames.join('')}<main><h1>${readFileSync('public/logo.svg', 'utf8')}PRAETORIUM</h1><p>Build your army. <b>Track every game.</b></p></main>`
}

if (isEntryPoint(import.meta.url)) {
  const { values } = parseArgs({ options: { shots: { type: 'string' }, out: { type: 'string' } } })
  if (!values.shots || !values.out) throw new Error('Usage: tsx scripts/storeArtwork.ts --shots <phone screenshots> --out <directory>')
  mkdirSync(values.out, { recursive: true })
  const browser = await chromium.launch()
  try {
    for (const [name, artwork] of Object.entries(ARTWORK)) {
      const { width, height } = artwork
      const page = await browser.newPage({ viewport: { width, height } })
      await page.setContent(artworkPage(artwork, values.shots))
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const file = path.join(values.out, `${name}-${width}x${height}.png`)
      await page.screenshot({ path: file })
      console.log(file)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}
