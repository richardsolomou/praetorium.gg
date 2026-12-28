/**
 * `public/logo.svg` drawn in the page, so a link with the `group` class can turn the stands around still terrain.
 * Change both together. The colours are fixed because a battle repaints the side colours.
 */
export function LogoMark() {
  return (
    <svg viewBox="0 0 64 64" className="size-7 shrink-0" aria-hidden>
      <g className="origin-center transition-transform duration-500 ease-out motion-safe:group-hover:rotate-90">
        <path fill="#f57a7a" d="M11.79 8.75A30.8 30.8 0 0 1 52.21 8.75L47.09 14.64A23 23 0 0 0 16.91 14.64Z" />
        <path
          fill="#e7ece9"
          d="M8.75 52.21A30.8 30.8 0 0 1 8.75 11.79L14.64 16.91A23 23 0 0 0 14.64 47.09ZM55.25 11.79A30.8 30.8 0 0 1 62.42 27.18L54.72 28.40A23 23 0 0 0 49.36 16.91ZM62.72 29.85A30.8 30.8 0 0 1 62.23 37.88L54.58 36.39A23 23 0 0 0 54.94 30.40ZM61.61 40.49A30.8 30.8 0 0 1 59.68 45.50L52.67 42.08A23 23 0 0 0 54.11 38.34ZM58.40 47.86A30.8 30.8 0 0 1 56.60 50.54L50.37 45.84A23 23 0 0 0 51.71 43.85Z"
        />
        <path fill="#5fc8ea" d="M52.21 55.25A30.8 30.8 0 0 1 11.79 55.25L16.91 49.36A23 23 0 0 0 47.09 49.36Z" />
      </g>
      <path
        fill="#9bd0a9"
        d="M14.6 22.8h8.2v-8.2H28V28H14.6ZM36 14.6h5.2v8.2h8.2V28H36ZM36 36h13.4v5.2h-8.2v8.2H36ZM14.6 36H28v13.4h-5.2v-8.2h-8.2Z"
      />
      <circle cx="32" cy="32" r="4.4" fill="#e7ece9" />
    </svg>
  )
}
