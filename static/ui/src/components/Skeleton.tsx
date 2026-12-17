/** Skeleton line widths, as classes (no inline styles under the Forge CSP). */
export type SkeletonWidth = 40 | 55 | 70 | 100;

/**
 * Loading placeholder lines (`@atlaskit/skeleton` pattern): visible in both themes and sized to the
 * content they stand in for (`line` = one text line, `row` = a list row, `step` = a step row,
 * `block` = a message block). Decorative: the caller's `aria-busy` region and status line say it.
 */
export function Skeleton({ lines, shape = 'line' }: { lines: readonly SkeletonWidth[]; shape?: 'line' | 'row' | 'step' | 'block' }) {
  return (
    <div className="skeletons" aria-hidden="true">
      {lines.map((w, i) => <div key={i} className={`skeleton skeleton-${shape} skeleton-w${w}`} />)}
    </div>
  );
}
