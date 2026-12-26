/** Side 0 is the player who opened the battle, and stays on the left on every device. */
const SIDE_TINTS = [
  {
    text: 'text-side-a',
    score: 'text-blend [--text-blend:var(--side-a-blend)]',
    edge: 'edge-blend [--edge-blend:var(--side-a-blend)]',
    rail: 'bg-side-a bg-(image:--side-a-blend)',
    line: '[--line-colour:var(--color-side-a)] [--line-blend:var(--side-a-blend)]',
    glow: 'ring-side-a/40',
    fill: 'bg-side-a-fill text-side-a-ink hover:bg-side-a-fill/80 disabled:bg-raised disabled:text-faint disabled:opacity-100',
    border: 'border-side-a/70',
    mark: 'border-side-a bg-side-a/15 text-side-a',
    hint: 'hover:border-side-a hover:text-side-a',
  },
  {
    text: 'text-side-b',
    score: 'text-blend [--text-blend:var(--side-b-blend)]',
    edge: 'edge-blend [--edge-blend:var(--side-b-blend)]',
    rail: 'bg-side-b bg-(image:--side-b-blend)',
    line: '[--line-colour:var(--color-side-b)] [--line-blend:var(--side-b-blend)]',
    glow: 'ring-side-b/40',
    fill: 'bg-side-b-fill text-side-b-ink hover:bg-side-b-fill/80 disabled:bg-raised disabled:text-faint disabled:opacity-100',
    border: 'border-side-b/70',
    mark: 'border-side-b bg-side-b/15 text-side-b',
    hint: 'hover:border-side-b hover:text-side-b',
  },
] as const

export const tint = (index: number) => SIDE_TINTS[index] ?? SIDE_TINTS[0]

export const CARD = 'part px-2.5 py-2'
export const CARD_NAME = 'text-sm leading-tight font-semibold text-bone'
export const CARD_NAME_LINK = 'underline decoration-runner-hi decoration-dotted decoration-2 underline-offset-4 hover:decoration-parchment'
