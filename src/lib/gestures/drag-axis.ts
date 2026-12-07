/** Travel under this in both axes is still a tap, not a drag. */
export const DRAG_SLOP_PX = 10;
// A drag is horizontal only when x clearly beats y, so a slightly slanted scroll stays a scroll
const HORIZONTAL_RATIO = 1.2;

/** The axis a drag locks to, or null while it is still within the slop. */
export function dragAxis(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.abs(dx) < DRAG_SLOP_PX && Math.abs(dy) < DRAG_SLOP_PX) return null;
  return Math.abs(dx) > Math.abs(dy) * HORIZONTAL_RATIO ? 'x' : 'y';
}
