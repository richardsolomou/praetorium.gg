import type { ReleaseArea } from '../../../core/releaseNotes'

/** Whole class names, so Tailwind emits the tokens. */
const AREA_HUES: Record<ReleaseArea, string> = {
  rosters: '[--area:var(--color-area-rosters)]',
  simulator: '[--area:var(--color-area-simulator)]',
  battles: '[--area:var(--color-area-battles)]',
  events: '[--area:var(--color-area-events)]',
  reference: '[--area:var(--color-area-reference)]',
  assistant: '[--area:var(--color-area-assistant)]',
  app: '[--area:var(--color-area-app)]',
}

/** Sets `--area` for what it is put on and everything inside it. */
export const areaHue = (area: ReleaseArea | null) => AREA_HUES[area ?? 'app']
