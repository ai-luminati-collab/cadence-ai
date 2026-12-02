/** The blank: an empty outline, waiting to be filled. */
export function BlankTile({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden="true" focusable="false">
      <rect x="8" y="8" width="184" height="184" rx="46" fill="none" stroke="#1B1B1F" strokeWidth="9" />
    </svg>
  )
}
