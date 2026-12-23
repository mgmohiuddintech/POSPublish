/** A deliberate left swipe removes a whole order line; scrolling and short taps do not. */
export function isRemoveSwipe(dx: number, dy: number, rowWidth: number): boolean {
  return rowWidth > 0 && dx <= -rowWidth * 0.4 && Math.abs(dx) > Math.abs(dy) * 1.5;
}